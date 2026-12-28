import {
  decryptPractice as open,
  encryptPractice as seal,
  type PracticeSession,
} from '@gloss/core';
import { accounts } from './account.ts';

// The app accepts an encrypted journal internally. Account journals are durable
// only inside the account envelope. This extra in-memory copy dies with the tab.
let temporary: Promise<{ dek: CryptoKey; deviceId: string }> | undefined;
function key() {
  if (!accounts) return;
  return (temporary ??= crypto.subtle
    .generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    .then((dek) => ({ deviceId: crypto.randomUUID(), dek })));
}
export async function encryptPractice(sessions: PracticeSession[]) {
  return seal(sessions, await key());
}
export async function decryptPractice(value?: string) {
  return open(value, await key());
}
