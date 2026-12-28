import {
  DEFAULT_LEARNING_STATS,
  SYNC_SCHEMA_VERSION,
  createSyncKey,
  openSyncPayload,
  sealSyncPayload,
  type SyncKey,
  type SyncPayload,
  type VaultCredential,
} from '@gloss/core';

declare const __GLOSS_STUDIO_ORIGIN__: string | null;
// Unbundled imports are used by the Node unit tests.
export const studioOrigin =
  typeof __GLOSS_STUDIO_ORIGIN__ === 'undefined' ? null : __GLOSS_STUDIO_ORIGIN__;
export const accounts = studioOrigin !== null;
export const localBuild = studioOrigin === 'http://localhost:5173';
export const extensionPage = ['chrome-extension:', 'moz-extension:'].includes(
  globalThis.location?.protocol,
);
export type Profile = { id: string; email: string };
type Grant = { token: string; id: string };
type Binding = { id: string; key: SyncKey };
export type Snapshot = { ownerId: string; version: number; data: SyncPayload };
type State = { ownerId: string; library: null | { version: number; envelope: string } };
type Access = { key: SyncKey; grant?: Grant };

let current: Access | undefined;
const SESSION = 'glossAccount';
export const ACCOUNT_CHANGE = 'gloss-account-change';

function expire() {
  current = undefined;
  globalThis.dispatchEvent?.(new Event(ACCOUNT_CHANGE));
}

async function getGrant(): Promise<Grant | undefined> {
  if (!extensionPage) return;
  const grant = (await chrome.storage.session.get(SESSION))[SESSION] as Grant | undefined;
  if (current && current.grant?.id !== grant?.id) {
    expire();
    throw new Error('The linked account changed. Reopen Gloss.');
  }
  return grant;
}

// A worker may sleep between two captures. Store only a non-extractable device
// key indexed by an ephemeral session id. Neither the bearer nor study data is
// stored here. A new browser session must link and unlock again.
async function deviceKey(next?: Binding | null): Promise<Binding | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('gloss-extension-unlock', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onerror = () => reject(new Error('Could not access the extension key.'));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('keys', next === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('keys');
      const read = store.get('session');
      if (next === null) store.clear();
      else if (next) store.put(next, 'session');
      tx.oncomplete = () => {
        db.close();
        resolve(read.result);
      };
      tx.onabort = () => {
        db.close();
        reject(new Error('Could not update the device key.'));
      };
    };
  });
}

export async function api<T>(
  path: string,
  body?: unknown,
  grant?: Grant,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  if (extensionPage && !studioOrigin)
    throw new Error('Set GLOSS_STUDIO_ORIGIN when building this extension.');
  const response = await fetch((extensionPage ? studioOrigin : '') + '/v1/' + path, {
    method,
    credentials: extensionPage ? 'omit' : 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: {
      ...(grant ? { Authorization: 'Bearer ' + grant.token } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new Error('Cannot reach Gloss. Reconnect and reload before saving.');
  });
  if (response.status === 401) {
    if (current) expire();
    const error = new SignedOut('Sign in again to continue.');
    error.development =
      !extensionPage &&
      ['localhost', '127.0.0.1'].includes(location.hostname) &&
      response.headers.get('X-Gloss-Development') === 'private-postgres';
    throw error;
  }
  if (response.status === 403 && current) expire();
  if (response.status === 409)
    throw new Error(
      'Your wordbook changed on another device. Reload before saving. No changes were made.',
    );
  if (response.status === 413)
    throw new Error('The encrypted wordbook exceeds the account size limit.');
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
    throw new Error(
      ['localhost', '127.0.0.1'].includes(location.hostname)
        ? 'The local account API is unavailable. Start it from the repository root with npm run dev:local-api, then retry.'
        : 'The Gloss account service is unavailable. Try again later.',
    );
  return response.json();
}
export class SignedOut extends Error {
  development = false;
}

async function status(grant?: Grant) {
  return api<State>('library', undefined, grant);
}
async function authorize(grant?: Grant): Promise<Access> {
  if (extensionPage) {
    if (!grant) throw new SignedOut('Link Gloss to save words.');
    const binding = await deviceKey();
    if (!binding || binding.id !== grant.id) throw new SignedOut('Unlock Gloss to save words.');
    return { grant, key: binding.key };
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
  const state = await status(grant);
  if (profile.id !== state.ownerId) throw new Error('Account changed. Reload.');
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
export async function linkExtension(code = '') {
  if (!extensionPage || !chrome.storage.session)
    throw new Error('Extension session storage is required.');
  const { token } =
    localBuild && !code
      ? await api<{ token: string }>('local/link', {})
      : await api<{ token: string }>('auth/redeem', { code: code.trim() });
  await deviceKey(null);
  await chrome.storage.session.remove(['glossDisplay', 'glossAccountRevision']);
  await chrome.storage.session.set({ [SESSION]: { token, id: crypto.randomUUID() } });
}
export async function logoutAccount() {
  const grant = await getGrant();
  try {
    await api('auth/logout', {}, grant);
  } finally {
    current = undefined;
    if (extensionPage) {
      await chrome.storage.session.remove([SESSION, 'glossDisplay', 'glossAccountRevision']);
      await deviceKey(null);
    }
    expire();
  }
}
async function activate(key: SyncKey, grant?: Grant) {
  if (grant) await deviceKey({ id: grant.id, key });
  current = { key, grant };
}
export async function unlockAccount(ownerId: string, credentials: VaultCredential) {
  const grant = await getGrant();
  const state = await status(grant);
  if (state.ownerId !== ownerId || !state.library) throw new Error('Account changed. Reload.');
  const { key, data } = await openSyncPayload(state.library.envelope, ownerId, credentials).catch(
    () => {
      throw new Error('Could not unlock your wordbook. Check the passphrase or recovery key.');
    },
  );
  await activate(key, grant);
  if (grant) await displayPreferences(data);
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
      await commit({ ownerId, version: 0, data: payload }, { key, grant });
      await activate(key, grant);
    },
  };
}
async function commit(snapshot: Snapshot, access: Access) {
  const { key, grant } = access;
  if (snapshot.ownerId !== key.header.ownerId) throw new Error('Account changed. Reload.');
  const envelope = await sealSyncPayload(snapshot.data, key);
  const { version } = await api<{ version: number }>(
    'library',
    { expectedVersion: snapshot.version, envelope: JSON.parse(envelope) },
    grant,
    'PUT',
  );
  if (version !== snapshot.version + 1)
    throw new Error('Could not confirm the save. Reload your wordbook.');
  return { ...snapshot, version };
}

export async function readAccount(): Promise<Snapshot> {
  const access = await authorize(await getGrant());
  const { ownerId, library } = await status(access.grant);
  if (access.key.header.ownerId !== ownerId || !library) {
    expire();
    throw new Error('Account changed. Reload.');
  }
  const { data } = await openSyncPayload(library.envelope, ownerId, access.key);
  return { ownerId, version: library.version, data };
}

export async function saveAccount(snapshot: Snapshot) {
  const saved = await commit(snapshot, await authorize(await getGrant()));
  if (extensionPage) {
    await displayPreferences(saved.data);
    await chrome.storage.session.set({ glossAccountRevision: saved.version }).catch(() => {});
  }
  return saved;
}
