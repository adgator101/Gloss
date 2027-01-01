import { randomBytes } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';

const issuer = 'gloss-wordbook-v2';

export async function issueLibraryKey(master: Uint8Array, owner: string, version: number) {
  const secret = randomBytes(32).toString('base64');
  const managedKey = await new EncryptJWT({ secret, version })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuer(issuer)
    .setSubject(owner)
    .encrypt(master);
  return { secret, managedKey };
}

export async function openLibraryKey(
  master: Uint8Array,
  owner: string,
  managedKey: string,
  version?: number,
) {
  const { payload } = await jwtDecrypt(managedKey, master, {
    issuer,
    subject: owner,
    keyManagementAlgorithms: ['dir'],
    contentEncryptionAlgorithms: ['A256GCM'],
  });
  if (typeof payload.secret !== 'string' || (version !== undefined && payload.version !== version))
    throw new Error('Invalid wordbook key.');
  return payload.secret;
}
