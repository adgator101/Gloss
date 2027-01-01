import { UserError } from './errors.ts';
import * as z from 'zod/mini';
import { practiceSchema } from './practiceLog.ts';
import type { LibraryKind } from './libraryRecords.ts';
import type { SyncPayload } from './wordType.ts';
import { parseSyncPayload, savedWordSchema, statsSchema } from './schema.ts';

const encoder = new TextEncoder();
const AES = { name: 'AES-GCM', length: 256 };
const ITERATIONS = 600_000;
const VERSION = 1;
export const MAX_IMPORT_BYTES = 16 * 1024 * 1024;

const dataSchema = z.strictObject({
  savedWords: z.array(savedWordSchema.check(z.refine((word) => word.deletedAt === undefined))),
  stats: z.optional(statsSchema),
  practice: z.optional(practiceSchema),
});
export type VaultData = z.infer<typeof dataSchema>;
export type VaultCredential = { passphrase: string } | { recoveryKey: string };

const iv = z.string().check(z.length(16));
const wrappedKey = z.strictObject({ iv, ciphertext: z.string().check(z.length(64)) });
const envelopeSchema = z.strictObject({
  format: z.enum(['gloss-vault', 'gloss-sync-vault', 'gloss-library']),
  schemaVersion: z.literal(VERSION),
  ownerId: z.string().check(z.minLength(1), z.maxLength(256)),
  cipher: z.literal('AES-256-GCM'),
  kdf: z.strictObject({
    name: z.literal('PBKDF2-SHA256'),
    iterations: z.literal(ITERATIONS),
    salt: z.string().check(z.length(24)),
  }),
  passphraseWrap: wrappedKey,
  recoveryWrap: wrappedKey,
  payload: z.strictObject({ iv, ciphertext: z.string().check(z.minLength(24)) }),
});
type Envelope = z.infer<typeof envelopeSchema>;

const INVALID = 'Invalid or unsupported Gloss backup.';
const LOCKED = 'Could not unlock this backup. Check your passphrase or recovery key and file.';

function subtle() {
  if (!globalThis.crypto?.subtle) throw new UserError('Web Crypto requires HTTPS or localhost.');
  return globalThis.crypto.subtle;
}

function randomBytes(length: number) {
  return crypto.getRandomValues(new Uint8Array(length));
}

function encode(bytes: Uint8Array): string {
  // Avoid exceeding the call stack for large wordbooks.
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(chunks.join(''));
}

function decode(value: string, expectedLength?: number): Uint8Array<ArrayBuffer> {
  const raw = atob(value);
  if ((expectedLength !== undefined && raw.length !== expectedLength) || btoa(raw) !== value) {
    throw new UserError(INVALID);
  }
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function params(
  ownerId: string,
  type:
    | 'passphrase'
    | 'recovery'
    | 'wordbook'
    | 'sync'
    | 'practice'
    | 'library-index'
    | LibraryKind,
  nonce: string,
  recovery?: Envelope['recoveryWrap'],
): AesGcmParams {
  // Fixed ordering is independent of the input JSON's property order. Authenticate
  // the recovery slot with the data so a damaged recovery path fails on normal unlock.
  const additionalData = encoder.encode(
    JSON.stringify(['gloss-vault', VERSION, ownerId, type, recovery?.iv, recovery?.ciphertext]),
  );
  return { name: AES.name, iv: decode(nonce, 12), additionalData, tagLength: 128 };
}

async function deriveKey(passphrase: string, salt: string) {
  if (!passphrase.trim()) throw new UserError('Enter a passphrase.');
  const material = await subtle().importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle().deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: decode(salt, 16),
      iterations: ITERATIONS,
    },
    material,
    AES,
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

function importRecoveryKey(secret: string) {
  return subtle().importKey('raw', decode(secret.trim(), 32), AES, false, ['wrapKey', 'unwrapKey']);
}

async function wrap(
  dek: CryptoKey,
  kek: CryptoKey,
  ownerId: string,
  type: 'passphrase' | 'recovery',
) {
  const iv = encode(randomBytes(12));
  const ciphertext = await subtle().wrapKey('raw', dek, kek, params(ownerId, type, iv));
  return { iv, ciphertext: encode(new Uint8Array(ciphertext)) };
}

async function protect(dek: CryptoKey, ownerId: string, passphrase: string) {
  const salt = encode(randomBytes(16));
  const kdf: Envelope['kdf'] = { name: 'PBKDF2-SHA256', iterations: ITERATIONS, salt };
  const passphraseWrap = await wrap(dek, await deriveKey(passphrase, salt), ownerId, 'passphrase');
  return { kdf, passphraseWrap };
}

async function encryptData(
  data: VaultData,
  dek: CryptoKey,
  ownerId: string,
  recovery: Envelope['recoveryWrap'],
) {
  const validated = dataSchema.safeParse(data);
  if (!validated.success) throw new UserError('Wordbook contains invalid records.');
  const iv = encode(randomBytes(12));
  const bytes = encoder.encode(JSON.stringify(validated.data));
  const ciphertext = await subtle().encrypt(params(ownerId, 'wordbook', iv, recovery), dek, bytes);
  return { iv, ciphertext: encode(new Uint8Array(ciphertext)) };
}

function serialize(envelope: Envelope) {
  const content = JSON.stringify(envelope);
  if (encoder.encode(content).length > MAX_IMPORT_BYTES)
    throw new UserError('Backup exceeds 16 MiB.');
  return content;
}

async function makeKeys(api: SubtleCrypto, ownerId: string, passphrase: string) {
  const dek = await api.generateKey(AES, true, ['encrypt', 'decrypt']);
  const recoveryKey = encode(randomBytes(32));
  const recovery = await wrap(dek, await importRecoveryKey(recoveryKey), ownerId, 'recovery');
  const header = {
    schemaVersion: VERSION,
    cipher: 'AES-256-GCM',
    ownerId,
    ...(await protect(dek, ownerId, passphrase)),
    recoveryWrap: recovery,
  } as const;
  return { dek, header, recoveryKey };
}

/** Each standalone backup is a new vault. Only return the recovery secret at creation time. */
export async function exportEncryptedVault(data: VaultData, passphrase: string, ownerId?: string) {
  const api = subtle();
  ownerId ??= crypto.randomUUID();
  if (!envelopeSchema.shape.ownerId.safeParse(ownerId).success)
    throw new UserError('Invalid owner ID.');
  const { dek, header, recoveryKey } = await makeKeys(api, ownerId, passphrase);
  const content = serialize({
    ...header,
    format: 'gloss-vault',
    payload: await encryptData(data, dek, ownerId, header.recoveryWrap),
  });
  return { content, recoveryKey };
}

function parseEnvelope(content: string, format: Envelope['format'] = 'gloss-vault') {
  if (content.length > MAX_IMPORT_BYTES || encoder.encode(content).length > MAX_IMPORT_BYTES)
    throw new UserError(INVALID);
  try {
    const envelope = envelopeSchema.parse(JSON.parse(content));
    if (envelope.format !== format) throw new UserError(INVALID);
    decode(envelope.kdf.salt, 16);
    for (const slot of [envelope.passphraseWrap, envelope.recoveryWrap]) {
      decode(slot.iv, 12);
      decode(slot.ciphertext, 48);
    }
    return envelope;
  } catch {
    throw new UserError(INVALID);
  }
}

async function unwrap(
  envelope: Omit<Envelope, 'payload'>,
  credential: VaultCredential,
  rewrap = false,
) {
  const api = subtle();
  const { ownerId, kdf, recoveryWrap } = envelope;
  const recovery = 'recoveryKey' in credential;
  const slot = recovery ? recoveryWrap : envelope.passphraseWrap;
  const kek = recovery
    ? await importRecoveryKey(credential.recoveryKey)
    : await deriveKey(credential.passphrase, kdf.salt);
  return api.unwrapKey(
    'raw',
    decode(slot.ciphertext, 48),
    kek,
    params(ownerId, recovery ? 'recovery' : 'passphrase', slot.iv),
    AES,
    rewrap,
    ['encrypt', 'decrypt'],
  );
}

async function unlock(
  content: string,
  credential: VaultCredential,
  expectedOwnerId?: string,
  rewrap = false,
) {
  const api = subtle();
  const envelope = parseEnvelope(content);
  const { ownerId, payload, recoveryWrap } = envelope;
  if (expectedOwnerId !== undefined && expectedOwnerId !== ownerId) throw new UserError(LOCKED);
  try {
    const dek = await unwrap(envelope, credential, rewrap);
    const plaintext = await api.decrypt(
      params(ownerId, 'wordbook', payload.iv, recoveryWrap),
      dek,
      decode(payload.ciphertext),
    );
    const data = dataSchema.parse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext)),
    );
    return { data, dek, envelope };
  } catch {
    throw new UserError(LOCKED);
  }
}

export async function importEncryptedVault(
  content: string,
  credential: VaultCredential,
  expectedOwnerId?: string,
): Promise<VaultData> {
  return (await unlock(content, credential, expectedOwnerId)).data;
}

/** Keep the same DEK and recovery key across updates. */
export async function updateEncryptedVault(
  content: string,
  credential: VaultCredential,
  data: VaultData,
) {
  const { envelope, dek } = await unlock(content, credential);
  return serialize({
    ...envelope,
    payload: await encryptData(data, dek, envelope.ownerId, envelope.recoveryWrap),
  });
}

/** Also supports resetting a forgotten passphrase with the recovery key. */
export async function changeVaultPassphrase(
  content: string,
  credential: VaultCredential,
  nextPassphrase: string,
) {
  const { envelope, dek } = await unlock(content, credential, undefined, true);
  return serialize({ ...envelope, ...(await protect(dek, envelope.ownerId, nextPassphrase)) });
}

// Drive records include tombstones, history and settings. Backup files have a
// separate schema and authenticated record type so neither can replace the other.
export interface SyncKey {
  dek: CryptoKey;
  header: Omit<Envelope, 'payload'>;
}

const accountHeader = z.strictObject({
  format: z.literal('gloss-library'),
  schemaVersion: z.literal(2),
  ownerId: z.uuid(),
  cipher: z.literal('AES-256-GCM'),
  managedKey: z.string().check(z.minLength(100), z.maxLength(2048)),
});
const accountEnvelope = z.strictObject({
  ...accountHeader.shape,
  payload: envelopeSchema.shape.payload,
});
export type LibraryKey = SyncKey | { header: z.infer<typeof accountHeader>; dek: CryptoKey };

export async function importAccountKey(ownerId: string, managedKey: string, secret: string) {
  const header = accountHeader.parse({
    format: 'gloss-library',
    schemaVersion: 2,
    ownerId,
    cipher: 'AES-256-GCM',
    managedKey,
  });
  const dek = await subtle().importKey('raw', decode(secret, 32), AES, false, [
    'encrypt',
    'decrypt',
  ]);
  return { header, dek };
}

export async function createSyncKey(ownerId: string, passphrase: string) {
  if (!envelopeSchema.shape.ownerId.safeParse(ownerId).success)
    throw new UserError('Invalid owner ID.');
  if (passphrase.trim().length < 12)
    throw new UserError('Use at least 12 characters for your sync passphrase.');
  const { header, recoveryKey } = await makeKeys(subtle(), ownerId, passphrase);
  const key: SyncKey = {
    header: { ...header, format: 'gloss-sync-vault' },
    dek: await unwrap({ ...header, format: 'gloss-sync-vault' }, { recoveryKey }),
  };
  return { key, recoveryKey };
}

export function readSyncEnvelope(content: string, ownerId: string) {
  const envelope = parseEnvelope(content, 'gloss-sync-vault');
  if (envelope.ownerId !== ownerId)
    throw new UserError('This vault belongs to another Google account.');
  decode(envelope.payload.iv, 12);
  if (decode(envelope.payload.ciphertext).length < 16) throw new UserError(INVALID);
  return envelope;
}

export async function sealSyncPayload(payload: SyncPayload, key: SyncKey) {
  const data = parseSyncPayload(payload);
  if (!data) throw new UserError('Invalid sync data. No changes uploaded.');
  const iv = encode(randomBytes(12));
  const { header, dek } = key;
  const ciphertext = await subtle().encrypt(
    params(header.ownerId, 'sync', iv, header.recoveryWrap),
    dek,
    encoder.encode(JSON.stringify(data)),
  );
  return serialize({ ...header, payload: { iv, ciphertext: encode(new Uint8Array(ciphertext)) } });
}

export async function openSyncPayload(
  content: string,
  ownerId: string,
  access: VaultCredential | SyncKey,
) {
  const { payload, ...header } = readSyncEnvelope(content, ownerId);
  try {
    const dek = 'dek' in access ? access.dek : await unwrap(header, access);
    const bytes = await subtle().decrypt(
      params(ownerId, 'sync', payload.iv, header.recoveryWrap),
      dek,
      decode(payload.ciphertext),
    );
    const data = parseSyncPayload(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    );
    if (!data) throw new UserError(INVALID);
    return { data, key: { header, dek } };
  } catch {
    throw new UserError(
      'Could not unlock Drive. Check the passphrase or recovery key and try again.',
    );
  }
}

// The index and each record kind have distinct authenticated purposes. The
// index binds the exact ordered set of random IVs to the account revision.
export async function sealLibraryValue(
  key: LibraryKey,
  purpose: 'library-index' | LibraryKind,
  json: string,
) {
  const iv = encode(randomBytes(12));
  const { ownerId } = key.header;
  const recoveryWrap = key.header.schemaVersion === 1 ? key.header.recoveryWrap : undefined;
  const bytes = await subtle().encrypt(
    params(ownerId, purpose, iv, recoveryWrap),
    key.dek,
    encoder.encode(json),
  );
  return { iv, ciphertext: encode(new Uint8Array(bytes)) };
}

export async function openLibraryValue(
  key: LibraryKey,
  purpose: 'library-index' | LibraryKind,
  value: Envelope['payload'],
) {
  const { ownerId } = key.header;
  const recoveryWrap = key.header.schemaVersion === 1 ? key.header.recoveryWrap : undefined;
  const bytes = await subtle().decrypt(
    params(ownerId, purpose, value.iv, recoveryWrap),
    key.dek,
    decode(value.ciphertext),
  );
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export async function openLibraryIndex(
  content: string,
  ownerId: string,
  access: VaultCredential | LibraryKey,
) {
  if ('dek' in access && access.header.schemaVersion === 2) {
    const envelope = accountEnvelope.parse(JSON.parse(content));
    if (
      envelope.ownerId !== ownerId ||
      access.header.ownerId !== ownerId ||
      envelope.managedKey !== access.header.managedKey
    )
      throw new UserError(LOCKED);
    const index: unknown = JSON.parse(
      await openLibraryValue(access, 'library-index', envelope.payload),
    );
    return { key: access, index };
  }
  const { payload, ...header } = parseEnvelope(content, 'gloss-library');
  if (header.ownerId !== ownerId || ('dek' in access && access.header.ownerId !== ownerId))
    throw new UserError(LOCKED);
  const key = { header, dek: 'dek' in access ? access.dek : await unwrap(header, access) };
  const index: unknown = JSON.parse(await openLibraryValue(key, 'library-index', payload));
  return { key, index };
}

// Offline practice works without a Google account. The local journal has its own
// device key, independent of the optional Drive key and portable backup keys.
interface PracticeKey {
  deviceId: string;
  dek: CryptoKey;
}

const localPracticeSchema = z.strictObject({
  format: z.literal('gloss-practice'),
  schemaVersion: z.literal(VERSION),
  deviceId: z.string(),
  iv,
  ciphertext: z.string().check(z.minLength(24)),
});

async function practiceKeyForDevice(): Promise<PracticeKey> {
  const candidate: PracticeKey = {
    deviceId: crypto.randomUUID(),
    dek: await subtle().generateKey(AES, false, ['encrypt', 'decrypt']),
  };
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('gloss-practice-keys', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('device');
    request.onerror = () => reject(new UserError('Cannot access the practice key.'));
    request.onsuccess = () => {
      const db = request.result;
      // Only one tab may install the first key, even on concurrent first use.
      const tx = db.transaction('device', 'readwrite');
      const store = tx.objectStore('device');
      const read = store.get('practice');
      read.onsuccess = () => {
        if (!read.result) store.add(candidate, 'practice');
      };
      tx.oncomplete = () => {
        db.close();
        resolve(read.result ?? candidate);
      };
      tx.onabort = () => {
        db.close();
        reject(new UserError('Could not store the practice key.'));
      };
    };
  });
}

export async function encryptPractice(records: z.infer<typeof practiceSchema>, key?: PracticeKey) {
  const data = practiceSchema.parse(records);
  const { deviceId, dek } = key ?? (await practiceKeyForDevice());
  const nonce = encode(randomBytes(12));
  const encrypted = await subtle().encrypt(
    params(deviceId, 'practice', nonce),
    dek,
    encoder.encode(JSON.stringify(data)),
  );
  return JSON.stringify({
    format: 'gloss-practice',
    schemaVersion: VERSION,
    deviceId,
    iv: nonce,
    ciphertext: encode(new Uint8Array(encrypted)),
  });
}

export async function decryptPractice(
  content?: string,
  key?: PracticeKey,
): Promise<z.infer<typeof practiceSchema>> {
  if (content === undefined) return [];
  try {
    const record = localPracticeSchema.parse(JSON.parse(content));
    const { deviceId, dek } = key ?? (await practiceKeyForDevice());
    if (deviceId !== record.deviceId) throw new Error();
    const bytes = await subtle().decrypt(
      params(deviceId, 'practice', record.iv),
      dek,
      decode(record.ciphertext),
    );
    return practiceSchema.parse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    );
  } catch {
    throw new UserError(
      'Could not unlock the local practice history. Existing records have been left intact.',
    );
  }
}
