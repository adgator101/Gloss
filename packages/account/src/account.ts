import { forgetBrowser, deviceKey, forgetDevice, rememberDevice, restoreDevice } from './device.ts';
import { UserError, referenceHeader } from '@gloss/core/errors';
import { SignedOut, connectionProblem, readReply, responseProblem } from './problems.ts';
import {
  DEFAULT_LEARNING_STATS,
  SYNC_SCHEMA_VERSION,
  importAccountKey,
  openSyncPayload,
  openLibrary,
  prepareLibraryWrite,
  libraryRecordIds,
  type LibraryBaseline,
  type LibraryRecord,
  type LibraryKey,
  type SyncPayload,
  type VaultCredential,
} from '@gloss/core';

export { SignedOut };

declare const __GLOSS_STUDIO_ORIGIN__: string | null;
// Unbundled imports are used by the Node unit tests.
export const studioOrigin =
  typeof __GLOSS_STUDIO_ORIGIN__ === 'undefined' ? null : __GLOSS_STUDIO_ORIGIN__;
export const accounts = studioOrigin !== null;
// Presentation only. The API independently verifies every approval and origin.
export const firefox =
  globalThis.location?.protocol === 'moz-extension:' ||
  /Firefox\//.test(globalThis.navigator?.userAgent ?? '');
export const autoConnect = studioOrigin === 'http://localhost:5173' && !firefox;
export const extensionPage = ['chrome-extension:', 'moz-extension:'].includes(
  globalThis.location?.protocol,
);
export type Profile = {
  id: string;
  email: string;
  browserSession?: { id: string; expiresAt: number };
};
type Grant = { token: string; id: string };

export type Snapshot = {
  ownerId: string;
  version: number;
  data: SyncPayload;
  baseline?: LibraryBaseline;
  linkId?: string;
};
type StoredLibrary = { version: number; envelope: string; records?: LibraryRecord[] };
type State<T = StoredLibrary> = { ownerId: string; library: T | null };
type Access = { key: LibraryKey; grant?: Grant; snapshot?: Snapshot };

let current: Access | undefined;
let webLocked = false;

export function lockWebSession() {
  if (!extensionPage) {
    webLocked = true;
    current = undefined;
  }
}
const SESSION = 'glossAccount';
export const ACCOUNT_CHANGE = 'gloss-account-change';

export function expire() {
  current = undefined;
  globalThis.dispatchEvent?.(new Event(ACCOUNT_CHANGE));
}

const deviceLock = 'gloss-device-authorization';
const sessionFields = [SESSION, 'glossDisplay', 'glossAccountRevision'];
async function sessionGrant(): Promise<Grant | undefined> {
  return (await chrome.storage.session.get(SESSION))[SESSION] as Grant | undefined;
}
async function clearGrant(grant: Grant) {
  await navigator.locks.request(deviceLock, async () => {
    if ((await sessionGrant())?.id !== grant.id) return;
    current = undefined;
    await forgetDevice();
    await chrome.storage.session.remove(sessionFields);
  });
}
async function getGrant(): Promise<Grant | undefined> {
  if (!extensionPage) return;
  const grant =
    (await sessionGrant()) ??
    (await navigator.locks.request(deviceLock, async () => {
      const existing = await sessionGrant();
      if (existing) return existing;
      const token = await restoreDevice();
      if (!token) return;
      await deviceKey(null);
      const restored = { token, id: crypto.randomUUID() };
      await chrome.storage.session.set({ [SESSION]: restored });
      return restored;
    }));
  if (current && current.grant?.id !== grant?.id) {
    expire();
    throw new UserError('The linked account changed. Reopen Gloss.');
  }
  return grant;
}

// A random, non-authorizing link ID scopes page actions without sharing
// the bearer, account ID or unlock key with content scripts.
export async function extensionLinkId() {
  return (await getGrant())?.id;
}

async function verifyLink(linkId?: string) {
  if (extensionPage && (!linkId || linkId !== (await extensionLinkId())))
    throw new UserError('The linked account changed. Look up the word again.');
}

export async function api<T>(
  path: string,
  body?: unknown,
  grant?: Grant,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  if (webLocked && path !== 'auth/logout') throw new SignedOut();
  if (extensionPage && !studioOrigin)
    throw new UserError('This extension is missing its account connection. Reinstall Gloss.');
  const response = await fetch((extensionPage ? studioOrigin : '') + '/v1/' + path, {
    method,
    keepalive: path === 'auth/logout',
    credentials: extensionPage ? 'omit' : 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: {
      ...(grant ? { Authorization: 'Bearer ' + grant.token } : {}),
      ...(method === 'GET' && grant?.token.startsWith('fx.')
        ? { 'X-Gloss-Installation': chrome.runtime.getURL('/').slice(0, -1) }
        : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch((cause: unknown) => {
    throw connectionProblem(cause);
  });
  if (webLocked && path !== 'auth/logout') throw new SignedOut();
  if (response.ok) return readReply<T>(response);
  if (path === 'library' && method === 'PUT' && response.status === 400) {
    // Older servers reject record patches with the same status as an invalid request.
    const health = await api<{
      ok: boolean;
      features?: { encryptedVaultSync?: boolean; libraryRecords?: boolean; libraryPages?: boolean };
    }>('health').catch(() => null);
    if (
      health?.ok &&
      health.features?.encryptedVaultSync &&
      (!health.features.libraryRecords ||
        (body && typeof body === 'object' && 'index' in body && !health.features.libraryPages))
    )
      throw new UserError(
        'The Gloss server needs an update. Try again once it’s updated.',
        'server_update',
        response.headers.get(referenceHeader),
      );
  }
  const problem = responseProblem(response, path);
  if (!extensionPage && problem instanceof SignedOut) await forgetBrowser();
  if (grant && problem instanceof SignedOut) await clearGrant(grant);
  if (current && (problem instanceof SignedOut || response.status === 403)) expire();
  throw problem;
}

async function libraryVersion(grant?: Grant) {
  return api<State<{ version: number }>>('library?view=version', undefined, grant);
}
async function authorize(grant?: Grant): Promise<Access> {
  if (extensionPage) {
    if (!grant) throw new SignedOut('Link Gloss to save words.');
    if (current) return current;
    if (!(await startAccount(grant))) {
      const error = new SignedOut('Update your wordbook on the Gloss website first.');
      error.needsLink = false;
      throw error;
    }
  }
  if (!current) throw new SignedOut();
  return current;
}

export async function identity() {
  const grant = await getGrant();
  if (extensionPage && !grant) throw new SignedOut();
  const { user, browserSession } = await api<{
    user: Profile;
    browserSession?: Profile['browserSession'];
  }>('auth/me', undefined, grant);
  if (current && current.key.header.ownerId !== user.id) {
    expire();
    throw new SignedOut();
  }
  return browserSession ? { ...user, browserSession } : user;
}

type KeyReply = { ownerId: string; version: number } & (
  | { legacy: true }
  | { managedKey: string; secret: string }
);

function emptyWordbook(): SyncPayload {
  return {
    savedWords: [],
    stats: DEFAULT_LEARNING_STATS,
    meta: {
      schemaVersion: SYNC_SCHEMA_VERSION,
      deviceId: 'studio',
      strategy: 'lww',
      lastModifiedAt: Date.now(),
    },
  };
}

async function startAccount(grant?: Grant, owner?: string, retry = true): Promise<boolean> {
  const reply = await api<KeyReply>('library/access', undefined, grant);
  if (owner && reply.ownerId !== owner) throw new SignedOut();
  if ('legacy' in reply) return false;
  const key = await importAccountKey(reply.ownerId, reply.managedKey, reply.secret);
  const access: Access = { key, grant };
  if (!reply.version) {
    try {
      access.snapshot = await commit(
        { ownerId: reply.ownerId, version: 0, data: emptyWordbook(), linkId: grant?.id },
        access,
      );
    } catch (error) {
      // Two clients can complete their first sign-in at the same time.
      if (retry && error instanceof UserError && error.code === 'conflict')
        return startAccount(grant, reply.ownerId, false);
      throw error;
    }
  }
  await verifyLink(grant?.id);
  if (webLocked) throw new SignedOut();
  current = access;
  return true;
}

export async function inspectAccount() {
  const profile = await identity();
  const grant = await getGrant();
  if (extensionPage && !grant) throw new SignedOut();
  const ready = await startAccount(grant, profile.id);
  if (ready) {
    if (grant) await deviceKey(null).catch(() => {});
    else await forgetBrowser();
  }
  return { profile, stage: ready ? ('ready' as const) : ('migrate' as const) };
}

// The build for this computer belongs to one person, so it links by itself.
export async function linkExtension(code = '', verifier?: string) {
  if (!extensionPage || !chrome.storage.session)
    throw new UserError('Extension session storage is required.');
  const { token } =
    autoConnect && !code
      ? await api<{ token: string }>('local/link', {})
      : await api<{ token: string }>('auth/redeem', { code: code.trim(), verifier });
  await navigator.locks.request(deviceLock, async () => {
    if (await sessionGrant()) throw new UserError('Sign out of the connected account first.');
    await deviceKey(null);
    if (!autoConnect) await rememberDevice(token);
    await chrome.storage.session.remove([
      'glossDisplay',
      'glossAccountRevision',
      'glossSignOutWarning',
    ]);
    await chrome.storage.session.set({ [SESSION]: { token, id: crypto.randomUUID() } });
  });
}

export async function accountApi<T>(path: string, body?: unknown) {
  const grant = await getGrant();
  await authorize(grant);
  return api<T>(path, body, grant);
}

const signOutWarning =
  'This extension is disconnected. Gloss could not confirm that the server session ended.';

export async function extensionSignOutWarning() {
  if (!extensionPage) return '';
  const { glossSignOutWarning } = await chrome.storage.session.get('glossSignOutWarning');
  return glossSignOutWarning ? signOutWarning : '';
}

export async function logoutAccount() {
  if (!extensionPage) {
    lockWebSession();
    await forgetBrowser();
    await api('auth/logout', {});
    return;
  }
  const grant = await getGrant();
  try {
    await api('auth/logout', {}, grant);
  } catch {
    await chrome.storage.session.set({ glossSignOutWarning: true });
  } finally {
    current = undefined;
    if (grant) await clearGrant(grant);
    expire();
  }
}
export async function migrateAccount(profile: Profile, credentials: VaultCredential) {
  if (extensionPage || !profile.browserSession) throw new SignedOut();
  const state = await api<State>('library');
  if (state.ownerId !== profile.id || !state.library) throw new SignedOut();
  const { version, envelope, records } = state.library;
  const previous = await (
    records
      ? openLibrary(envelope, records, version, profile.id, credentials)
      : openSyncPayload(envelope, profile.id, credentials)
  ).catch(() => {
    throw new UserError('Could not open your old wordbook. Check your passphrase or recovery key.');
  });
  const verified = await identity();
  if (verified.id !== profile.id || verified.browserSession?.id !== profile.browserSession.id)
    throw new SignedOut();
  const reply = await api<KeyReply>('library/access?migrate=1');
  if ('legacy' in reply || reply.ownerId !== profile.id || reply.version !== version)
    throw new UserError('Your wordbook changed. Refresh Gloss before continuing.');
  const key = await importAccountKey(profile.id, reply.managedKey, reply.secret);
  const next = await prepareLibraryWrite(previous.data, key, version + 1);
  if ('baseline' in previous) next.patch.remove = libraryRecordIds(previous.baseline);
  const saved = await api<{ version: number }>(
    'library',
    {
      expectedVersion: version,
      envelope: next.envelope,
      patch: next.patch,
      rotate: true,
    },
    undefined,
    'PUT',
  );
  if (saved.version !== version + 1) throw new UserError('Refresh Gloss to check the update.');
  await forgetBrowser();
}

async function displayPreferences(data: SyncPayload) {
  const s = data.settings;
  if (s)
    await chrome.storage.session
      .set({ glossDisplay: { ...s, googleClientId: undefined } })
      .catch(() => {});
}

async function commit(snapshot: Snapshot, access: Access) {
  const { key, grant } = access;
  if (snapshot.ownerId !== key.header.ownerId) throw new UserError('Account changed. Reload.');
  const { request, baseline, data } = await prepareLibraryWrite(
    snapshot.data,
    key,
    snapshot.version + 1,
    snapshot.baseline,
  );
  await verifyLink(grant?.id);
  const { version } = await api<{ version: number }>('library', request, grant, 'PUT');
  if (version !== snapshot.version + 1)
    throw new UserError('Could not confirm the save. Reload your wordbook.');
  return { ...snapshot, version, baseline, data };
}

function requireLibrary<T>(access: Access, state: State<T>) {
  if (access.key.header.ownerId !== state.ownerId || !state.library) {
    expire();
    throw new UserError('Account changed. Reload.');
  }
  return state.library;
}

// Reuse only the unlocked view in this account session, after the server
// confirms both identity and revision. Workers without a session view read fresh.
export async function readAccount(expectedLink?: string): Promise<Snapshot> {
  const access = await authorize(await getGrant());
  const linkId = access.grant?.id;
  if (expectedLink !== undefined && expectedLink !== linkId)
    throw new UserError('The linked account changed. Look up the word again.');
  const cached = access.snapshot;
  if (cached) {
    const state = await libraryVersion(access.grant);
    const { version } = requireLibrary(access, state);
    if (version === cached.version) {
      await verifyLink(linkId);
      return cached;
    }
    if (version < cached.version) throw new UserError('Account changed. Reload.');
  }
  const path = cached?.baseline ? 'library?since=' + cached.version : 'library';
  const state = await api<State>(path, undefined, access.grant);
  const library = requireLibrary(access, state);
  if (!library.records) throw new UserError('Refresh Gloss to update your wordbook.');
  const { data, baseline } = await openLibrary(
    library.envelope,
    library.records,
    library.version,
    state.ownerId,
    access.key,
    cached?.baseline,
  );
  const snapshot = { ownerId: state.ownerId, version: library.version, data, baseline };
  if (extensionPage) await displayPreferences(data);
  await verifyLink(linkId);
  if (!access.snapshot || access.snapshot.version < snapshot.version)
    access.snapshot = { ...snapshot, linkId };
  return access.snapshot;
}

export async function saveAccount(snapshot: Snapshot) {
  const access = await authorize(await getGrant());
  await verifyLink(snapshot.linkId);
  const saved = await commit(snapshot, access);
  await verifyLink(snapshot.linkId);
  access.snapshot = saved;
  if (extensionPage) {
    await displayPreferences(saved.data);
    await chrome.storage.session.set({ glossAccountRevision: saved.version }).catch(() => {});
  }
  return saved;
}
