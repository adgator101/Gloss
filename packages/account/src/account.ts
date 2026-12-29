import {
  DEFAULT_LEARNING_STATS,
  SYNC_SCHEMA_VERSION,
  createSyncKey,
  openSyncPayload,
  openLibrary,
  prepareLibraryWrite,
  type LibraryBaseline,
  type LibraryRecord,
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

async function getGrant(): Promise<Grant | undefined> {
  if (!extensionPage) return;
  const grant = (await chrome.storage.session.get(SESSION))[SESSION] as Grant | undefined;
  if (current && current.grant?.id !== grant?.id) {
    expire();
    throw new Error('The linked account changed. Reopen Gloss.');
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
    throw new Error('The linked account changed. Look up the word again.');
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
  if (webLocked && path !== 'auth/logout') throw new SignedOut();
  if (extensionPage && !studioOrigin)
    throw new Error('Set GLOSS_STUDIO_ORIGIN when building this extension.');
  const response = await fetch((extensionPage ? studioOrigin : '') + '/v1/' + path, {
    method,
    keepalive: path === 'auth/logout',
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
    throw new Error(
      localBuild
        ? 'Cannot reach local Gloss. Start npm run dev in the project folder and try again.'
        : 'Cannot reach Gloss. Reconnect and try again.',
    );
  });
  if (webLocked && path !== 'auth/logout') throw new SignedOut();
  if (path === 'local/link' && response.status === 403)
    throw new Error(
      'This local extension is not recognized. Load apps/extension/dist from the project running Gloss.',
    );
  if (path === 'auth/redeem' && [400, 401].includes(response.status))
    throw new Error('This code is invalid, expired or already used. Get a new code in Account.');
  if (response.status === 429) throw new Error('Too many requests. Wait a minute and try again.');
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
  needsLink = true;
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
  await chrome.storage.session.remove([
    'glossDisplay',
    'glossAccountRevision',
    'glossSignOutWarning',
  ]);
  await chrome.storage.session.set({ [SESSION]: { token, id: crypto.randomUUID() } });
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
    if ((await getGrant())?.id === grant?.id) {
      await Promise.all([
        chrome.storage.session.remove([SESSION, 'glossDisplay', 'glossAccountRevision']),
        deviceKey(null),
      ]);
    }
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
  if (state.ownerId !== ownerId || !state.library) throw new Error('Account changed. Reload.');
  const { key, snapshot } = await decodeLibrary(state.library, ownerId, credentials).catch(() => {
    throw new Error('Could not unlock your wordbook. Check the passphrase or recovery key.');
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
  if (snapshot.ownerId !== key.header.ownerId) throw new Error('Account changed. Reload.');
  const { envelope, patch, baseline } = await prepareLibraryWrite(
    snapshot.data,
    key,
    snapshot.version + 1,
    snapshot.baseline,
  );
  await verifyLink(grant?.id);
  const { version } = await api<{ version: number }>(
    'library',
    { expectedVersion: snapshot.version, envelope, patch },
    grant,
    'PUT',
  );
  if (version !== snapshot.version + 1)
    throw new Error('Could not confirm the save. Reload your wordbook.');
  return { ...snapshot, version, baseline };
}

function requireLibrary<T>(access: Access, state: State<T>) {
  if (access.key.header.ownerId !== state.ownerId || !state.library) {
    expire();
    throw new Error('Account changed. Reload.');
  }
  return state.library;
}

// Reuse only the unlocked view in this account session, after the server
// confirms both identity and revision. Workers without a session view read fresh.
export async function readAccount(expectedLink?: string): Promise<Snapshot> {
  const access = await authorize(await getGrant());
  const linkId = access.grant?.id;
  if (expectedLink !== undefined && expectedLink !== linkId)
    throw new Error('The linked account changed. Look up the word again.');
  const cached = access.snapshot;
  if (cached) {
    const state = await libraryVersion(access.grant);
    const { version } = requireLibrary(access, state);
    if (version === cached.version) {
      await verifyLink(linkId);
      return cached;
    }
    if (version < cached.version) throw new Error('Account changed. Reload.');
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
