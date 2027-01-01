import { UserError } from '@gloss/core/errors';
import type { SyncKey } from '@gloss/core';

type Binding = { id: string; key: SyncKey };
type Credential = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer };
type Slots = { session: Binding; credential: Credential; browser: Binding };

async function slot<K extends keyof Slots>(
  name: K,
  next?: Slots[K] | null,
): Promise<Slots[K] | undefined> {
  return new Promise((resolve, reject) => {
    const database = name === 'browser' ? 'gloss-web-unlock' : 'gloss-extension-unlock';
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => {
      // Probing for an optional key must leave no database on shared devices.
      if (name === 'browser' && !next) {
        request.transaction!.abort();
        resolve(undefined);
        return;
      }
      request.result.createObjectStore('keys');
    };
    request.onerror = () => reject(new UserError('Could not access this device.'));
    request.onsuccess = () => {
      const db = request.result;
      const failure = () => {
        db.close();
        reject(new UserError('Could not update this device.'));
      };
      try {
        const tx = db.transaction('keys', next === undefined ? 'readonly' : 'readwrite');
        const store = tx.objectStore('keys');
        const read = next === undefined ? store.get(name) : undefined;
        if (next === null) store.delete(name);
        else if (next) store.put(next, name);
        tx.oncomplete = () => {
          db.close();
          resolve(read?.result);
        };
        tx.onabort = failure;
      } catch {
        failure();
      }
    };
  });
}

// Remove keys saved by pre-migration releases. New account keys live in memory only.
export async function forgetBrowser() {
  await slot('browser', null).catch(() => {});
}
export const deviceKey = (binding?: Binding | null) => slot('session', binding);
export async function forgetDevice() {
  await Promise.all([deviceKey(null), slot('credential', null)]);
}

// Extension-origin IndexedDB is outside content-script storage. Remember only
// authorization across restarts. A new session gets a new unlock binding ID.
export async function rememberDevice(token: string) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(token),
  );
  await slot('credential', { key, iv, ciphertext });
}

export async function restoreDevice() {
  const saved = await slot('credential');
  if (!saved) return;
  try {
    const bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: saved.iv },
      saved.key,
      saved.ciphertext,
    );
    return new TextDecoder().decode(bytes);
  } catch {
    await forgetDevice();
  }
}
