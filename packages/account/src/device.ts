import { UserError } from '@gloss/core/errors';
import type { SyncKey } from '@gloss/core';

type Binding = { id: string; key: SyncKey };
type Credential = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer };
type Slots = { session: Binding; credential: Credential };

async function slot<K extends keyof Slots>(
  name: K,
  next?: Slots[K] | null,
): Promise<Slots[K] | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('gloss-extension-unlock', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onerror = () => reject(new UserError('Could not access this device.'));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('keys', next === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('keys');
      const read = store.get(name);
      if (next === null) store.delete(name);
      else if (next) store.put(next, name);
      tx.oncomplete = () => {
        db.close();
        resolve(read.result);
      };
      tx.onabort = () => {
        db.close();
        reject(new UserError('Could not update this device.'));
      };
    };
  });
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
