import { deviceKey, forgetDevice, rememberDevice, restoreDevice } from './device.ts';
import { UserError, referenceHeader } from '@gloss/core/errors';
import { SignedOut, connectionProblem, readReply, responseProblem } from './problems.ts';
import {
  DEFAULT_LEARNING_STATS,
  SYNC_SCHEMA_VERSION,
  createSyncKey,
  openSyncPayload,
  openLibrary,
  prepareLibraryWrite,
  libraryRecordIds,
  type LibraryBaseline,
  type LibraryRecord,
  type SyncKey,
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
export type Profile = { id: string; email: string };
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
type Access = { key: SyncKey; grant?: Grant; snapshot?: Snapshot };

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
    const binding = await deviceKey();
    if (!binding || binding.id !== grant.id) {
      const error = new SignedOut('Unlock Gloss to save words.');
      error.needsLink = false;
      throw error;
    }
    return (current ??= { grant, key: binding.key });
  }
  if (!current) throw new SignedOut();
  return current;
}

export async function identity() {
  const grant = await getGrant();
  if (extensionPage && !grant) throw new SignedOut();
  const { user } = await api<{ user: Profile }>('auth/me', undefined, grant);
  if (current && current.key.header.ownerId !== user.id) {
    expire();
    throw new SignedOut();
  }
  return user;
}
export async function inspectAccount() {
  const profile = await identity();
  const grant = await getGrant();
  const state = await libraryVersion(grant);
  if (profile.id !== state.ownerId) throw new UserError('Account changed. Reload.');
  if (grant && state.library) {
    const binding = await deviceKey();
    if (binding?.id === grant.id && binding.key.header.ownerId === profile.id) {
      current = { grant, key: binding.key };
      return { profile, stage: 'ready' as const };
    }
  }
  return { profile, stage: state.library ? ('unlock' as const) : ('create' as const) };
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
async function activate(key: SyncKey, snapshot: Snapshot, grant?: Grant) {
  if (webLocked) throw new SignedOut();
  if (grant) {
    await verifyLink(grant.id);
    await deviceKey({ id: grant.id, key });
  }
  current = { key, grant, snapshot: { ...snapshot, linkId: grant?.id } };
}

async function decodeLibrary(
  library: StoredLibrary,
  ownerId: string,
  access: VaultCredential | SyncKey,
  previous?: LibraryBaseline,
) {
  const { version, envelope, records } = library;
  if (records) {
    const { key, data, baseline } = await openLibrary(
      envelope,
      records,
      version,
      ownerId,
      access,
      previous,
    );
    return { key, snapshot: { ownerId, version, data, baseline } };
  }
  // Keep existing accounts readable. Conversion happens only on a confirmed write.
  const { key, data } = await openSyncPayload(envelope, ownerId, access);
  return { key, snapshot: { ownerId, version, data } };
}

export async function unlockAccount(ownerId: string, credentials: VaultCredential) {
  const grant = await getGrant();
  const state = await api<State>('library', undefined, grant);
  if (state.ownerId !== ownerId || !state.library) throw new UserError('Account changed. Reload.');
  const { key, snapshot } = await decodeLibrary(state.library, ownerId, credentials).catch(() => {
    throw new UserError('Could not unlock your wordbook. Check the passphrase or recovery key.');
  });
  await activate(key, snapshot, grant);
  if (grant) await displayPreferences(snapshot.data);
}
async function displayPreferences(data: SyncPayload) {
  const s = data.settings;
  if (s)
    await chrome.storage.session
      .set({ glossDisplay: { ...s, googleClientId: undefined } })
      .catch(() => {});
}

export async function prepareAccount(ownerId: string, passphrase: string) {
  const grant = await getGrant();
  const { key, recoveryKey } = await createSyncKey(ownerId, passphrase);
  return {
    recoveryKey,
    finish: async (data?: SyncPayload) => {
      const payload = data ?? {
        savedWords: [],
        stats: DEFAULT_LEARNING_STATS,
        meta: {
          schemaVersion: SYNC_SCHEMA_VERSION,
          deviceId: 'studio',
          strategy: 'lww',
          lastModifiedAt: Date.now(),
        },
      };
      const snapshot = await commit({ ownerId, version: 0, data: payload }, { key, grant });
      await activate(key, snapshot, grant);
    },
  };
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
  const { snapshot } = await decodeLibrary(library, state.ownerId, access.key, cached?.baseline);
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

export async function prepareRotation(
  ownerId: string,
  credentials: VaultCredential,
  newPhrase: string,
) {
  if (extensionPage) throw new UserError('Change your passphrase on the website.');
  const state = await api<State>('library');
  if (state.ownerId !== ownerId || !state.library) throw new UserError('Account changed. Reload.');
  const { snapshot } = await decodeLibrary(state.library, ownerId, credentials).catch(() => {
    throw new UserError('Check your current passphrase or recovery key.');
  });
  const { key, recoveryKey } = await createSyncKey(ownerId, newPhrase);
  return {
    recoveryKey,
    finish: async () => {
      const { envelope, patch, baseline, data } = await prepareLibraryWrite(
        snapshot.data,
        key,
        snapshot.version + 1,
      );
      if (snapshot.baseline) patch.remove = libraryRecordIds(snapshot.baseline);
      const { version } = await api<{ version: number }>(
        'library',
        { expectedVersion: snapshot.version, envelope, patch, rotate: true },
        undefined,
        'PUT',
      );
      if (version !== snapshot.version + 1)
        throw new UserError('Reload and check your new credentials.');
      await activate(key, { ...snapshot, version, baseline, data });
    },
  };
}
