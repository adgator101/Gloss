import type { SyncKey } from './vault.ts';

// The extension worker and its bundled Studio page share an origin. IndexedDB
// structured-clones non-extractable CryptoKeys without serializing them to JSON.
export interface VaultBinding {
  ownerId: string;
  key?: SyncKey;
  // Only a deliberate setup may replace this exact unencrypted Drive snapshot.
  setupVersion?: string;
}

async function binding(next?: VaultBinding): Promise<VaultBinding | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('gloss-drive-vault', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(new Error('Cannot access local sync keys.'));
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('keys', next ? 'readwrite' : 'readonly');
      const store = tx.objectStore('keys');
      const read = store.get('active');
      tx.oncomplete = () => {
        db.close();
        resolve(next ?? read.result);
      };
      tx.onabort = () => {
        db.close();
        reject(new Error('Could not access local sync keys.'));
      };
      if (next) {
        read.onsuccess = () => {
          if (read.result && read.result.ownerId !== next.ownerId) {
            reject(
              new Error(
                'This browser is linked to a different account. Use a separate browser profile.',
              ),
            );
            tx.abort();
          } else store.put(next, 'active');
        };
      }
    };
  });
}

export function getVaultBinding() {
  return binding();
}

export async function rememberSyncKey(key: SyncKey, setupVersion?: string) {
  if (key.dek.extractable) throw new Error('Invalid sync key.');
  await binding({ ownerId: key.header.ownerId, key, setupVersion });
}

export async function lockSyncKey() {
  const current = await binding();
  if (current) await binding({ ownerId: current.ownerId });
}

// Serialize activation and locking with uploads across tabs and the extension worker.
export function withVaultLock<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks.request('gloss-drive', operation);
}

// Keep the same ordering as a combined wordbook + stats import in the popup.
export function withLibraryLock<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks.request('gloss-storage-savedWords', () =>
    navigator.locks.request('gloss-storage-glossLearningStats', operation),
  );
}
