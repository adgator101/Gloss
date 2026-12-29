import { UserError } from '@gloss/core/errors';
import * as z from 'zod/mini';
import {
  decryptPractice,
  encryptPractice,
  getVaultBinding,
  lockSyncKey,
  prepareSync,
  rememberSyncKey,
  withVaultLock,
  getWordMaxTimestamp,
  SYNC_SCHEMA_VERSION,
  type DriveSnapshot,
  type SyncKey,
  type SyncResponse,
  type AuthResponse,
  type SyncPayload,
  type ExtensionMessage,
} from '@gloss/core';
import { accessLibrary, embedded } from './library.ts';

const statusSchema = z.union([
  z.strictObject({ configured: z.literal(false) }),
  z.strictObject({
    configured: z.literal(true),
    user: z.nullable(z.strictObject({ id: z.string(), email: z.string() })),
  }),
]);
const remoteSchema = z.strictObject({
  ownerId: z.string(),
  snapshot: z.strictObject({
    version: z.string(),
    format: z.enum(['legacy', 'new', 'encrypted']),
    content: z.optional(z.string()),
  }),
});
export interface Profile {
  id: string;
  email: string;
}
export interface CloudStatus {
  user: Profile | null;
  configured: boolean;
  linked: boolean;
  unlocked: boolean;
  remembered: boolean;
  mismatch: boolean;
  lastSynced?: number;
  auto: boolean;
}

async function api(op: string, data: unknown = {}): Promise<unknown> {
  const body = JSON.stringify(data);
  if (new Blob([body]).size > 4_000_000)
    throw new UserError('This wordbook is too large for hosted sync.');
  const res = await fetch('/api/drive?op=' + op, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(30_000),
  });
  if (
    op === 'status' &&
    (res.status === 404 ||
      res.status === 405 ||
      res.headers.get('Content-Type')?.startsWith('text/html'))
  )
    return { configured: false };
  const value = await res.json();
  if (!res.ok) throw new UserError('Cannot reach Drive sync.');
  return value;
}
async function message<T>(request: ExtensionMessage): Promise<T> {
  const result = await chrome.runtime.sendMessage(request);
  if (!result || result.ok === false) throw new UserError('Could not reach the extension.');
  return result;
}

export async function cloudStatus(): Promise<CloudStatus> {
  const binding = await getVaultBinding();
  let user: Profile | null = null;
  let configured = true;
  let auto = Boolean(binding?.key);
  let lastSynced: number | undefined;
  if (embedded) {
    const { state } = await message<AuthResponse>({ action: 'auth_get_state' });
    user = state.status === 'signed_in' ? state.user : null;
    const stored = await chrome.storage.local.get(['settings', 'glossSyncState']);
    auto = Boolean((stored.settings as { autoSync?: boolean })?.autoSync);
    lastSynced = (stored.glossSyncState as { lastSyncedAt?: number })?.lastSyncedAt;
  } else {
    const state = statusSchema.parse(await api('status'));
    configured = state.configured;
    if (state.configured) user = state.user;
  }
  return {
    user,
    configured,
    auto,
    linked: !!binding,
    remembered: !!binding?.key,
    mismatch: !!binding && !!user && binding.ownerId !== user.id,
    unlocked: !!binding?.key && binding.ownerId === user?.id,
    lastSynced,
  };
}

export async function login() {
  if (embedded) {
    await message<AuthResponse>({ action: 'auth_sign_in', interactive: true });
  } else {
    const { url } = z.strictObject({ url: z.string() }).parse(await api('login'));
    if (new URL(url).origin !== 'https://accounts.google.com')
      throw new UserError('Invalid sign-in address.');
    window.location.assign(url);
  }
}

export async function logout() {
  if (embedded) await message<AuthResponse>({ action: 'auth_sign_out' });
  else {
    await withVaultLock(async () => {
      try {
        await lockSyncKey();
      } finally {
        await api('logout');
      }
    });
  }
}

export async function inspect(ownerId: string): Promise<DriveSnapshot> {
  const result = remoteSchema.parse(
    embedded ? await message({ action: 'sync_inspect' }) : await api('read'),
  );
  if (result.ownerId !== ownerId) throw new UserError('Your account changed. Sign in again.');
  if (result.snapshot.format === 'legacy' && !embedded)
    throw new UserError(
      'Enable Drive encryption in Gloss from the extension first. Your existing file has been left unchanged.',
    );
  return result.snapshot;
}

export async function activate(key: SyncKey, version?: string) {
  await withVaultLock(() => rememberSyncKey(key, version));
}

export function lock() {
  return withVaultLock(lockSyncKey);
}

export async function syncLibrary(ownerId: string) {
  if (embedded) {
    const result = await message<SyncResponse>({ action: 'sync_now' });
    if (!result.ok) throw new UserError('Drive sync failed.');
    return accessLibrary();
  }
  return withVaultLock(async () => {
    const binding = await getVaultBinding();
    if (!binding?.key || binding.ownerId !== ownerId)
      throw new UserError('Unlock encrypted sync to continue.');
    const snapshot = await inspect(ownerId);
    const local = await accessLibrary();
    const payload: SyncPayload = {
      meta: {
        deviceId: 'studio',
        schemaVersion: SYNC_SCHEMA_VERSION,
        strategy: 'lww',
        lastModifiedAt: local.savedWords.reduce(
          (max, word) => Math.max(max, getWordMaxTimestamp(word)),
          local.stats.updatedAt ?? 0,
        ),
      },
      ...(local.practiceVault ? { practice: await decryptPractice(local.practiceVault) } : {}),
      savedWords: local.savedWords,
      stats: local.stats,
    };
    const result = await prepareSync(payload, snapshot, ownerId, binding);
    if (result.mode !== 'encrypted')
      throw new UserError('Only encrypted Drive uploads are supported.');
    if (result.content)
      z.strictObject({ version: z.string() }).parse(
        await api('write', { version: snapshot.version, content: result.content }),
      );
    if (binding.setupVersion) await rememberSyncKey(binding.key);
    const next = {
      ...local,
      ...(result.payload.practice &&
      JSON.stringify(result.payload.practice) !== JSON.stringify(payload.practice)
        ? { practiceVault: await encryptPractice(result.payload.practice) }
        : {}),
      savedWords: result.payload.savedWords,
      stats: result.payload.stats ?? local.stats,
    };
    if (JSON.stringify(next) === JSON.stringify(local)) return local;
    return accessLibrary(next);
  });
}
