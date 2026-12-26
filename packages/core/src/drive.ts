import * as z from 'zod/mini';
import { parseSyncPayload } from './schema.ts';
import { MAX_IMPORT_BYTES, readSyncEnvelope } from './vault.ts';
import type { SyncErrorCode } from './wordType.ts';

export const SYNC_FILE_NAME = 'gloss-sync.json';
const endpoint = 'https://www.googleapis.com/drive/v3/files';
const upload = 'https://www.googleapis.com/upload/drive/v3/files';
const fileId = z.string().check(z.regex(/^[A-Za-z0-9_-]+$/));
const filesSchema = z.object({
  files: z.array(
    z.object({
      id: fileId,
      version: z.string().check(z.regex(/^\d+$/)),
      size: z.optional(z.string()),
      appProperties: z.optional(z.object({ glossVault: z.optional(z.string()) })),
    }),
  ),
  nextPageToken: z.optional(z.string()),
  incompleteSearch: z.optional(z.boolean()),
});

export class DriveError extends Error {
  readonly code: SyncErrorCode;
  constructor(message: string, code: SyncErrorCode = 'invalid_payload') {
    super(message);
    this.code = code;
  }
}

export type DriveSnapshot = {
  version: string;
  format: 'new' | 'legacy' | 'encrypted';
  content?: string;
};

async function request(token: string, url: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers: { ...init.headers, Authorization: 'Bearer ' + token },
  });
  if (response.ok) return response;
  if (response.status === 401)
    throw new DriveError('Google session expired. Sign in again.', 'unauthenticated');
  if (response.status === 429)
    throw new DriveError('Drive rate limit reached. Try again later.', 'rate_limited');
  if (response.status === 507 || (response.status === 403 && /quota/i.test(await response.text())))
    throw new DriveError('Google Drive storage quota exceeded.', 'quota');
  if ([409, 412].includes(response.status))
    throw new DriveError('Drive changed. Sync again to merge the latest changes.');
  throw new DriveError(`Drive request failed (${response.status}).`, 'network');
}

async function locate(token: string) {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name='${SYNC_FILE_NAME}' and trashed=false`,
    fields: 'nextPageToken,incompleteSearch,files(id,version,size,appProperties)',
    pageSize: '2',
  });
  const res = await request(token, endpoint + '?' + params);
  const result = filesSchema.safeParse(await res.json());
  if (
    !result.success ||
    result.data.nextPageToken ||
    result.data.incompleteSearch ||
    result.data.files.length > 1
  )
    throw new DriveError('Could not identify one Drive wordbook. No changes made.');
  const file = result.data.files[0];
  if (!file) return { format: 'new' as const, version: 'new' };
  if (Number(file.size) > MAX_IMPORT_BYTES)
    throw new DriveError('The Drive wordbook exceeds 16 MiB.');
  const marker = file.appProperties?.glossVault;
  if (marker !== undefined && marker !== '1')
    throw new DriveError('Unsupported Drive vault version.');
  return {
    id: file.id,
    version: file.id + ':' + file.version,
    format: marker ? ('encrypted' as const) : ('legacy' as const),
  };
}

// Only the extension may read a legacy file, for compatibility or explicit migration.
// The Studio server never downloads unmarked wordbooks.
export async function readDrive(
  token: string,
  ownerId: string,
  allowLegacy = false,
): Promise<DriveSnapshot> {
  const file = await locate(token);
  if (!file.id || (!allowLegacy && file.format === 'legacy'))
    return { version: file.version, format: file.format };
  const response = await request(token, endpoint + '/' + file.id + '?alt=media');
  const content = await response.text();
  if (content.length > MAX_IMPORT_BYTES) throw new DriveError('The Drive wordbook is too large.');
  try {
    if (file.format === 'encrypted') readSyncEnvelope(content, ownerId);
    else {
      const plain = parseSyncPayload(JSON.parse(content));
      if (!plain || plain.practice) throw new Error();
    }
  } catch {
    throw new DriveError('Drive data is invalid or belongs to another account. No changes made.');
  }
  return { format: file.format, version: file.version, content };
}

export async function writeDrive(
  token: string,
  ownerId: string,
  version: string,
  content: string,
  mode: 'encrypted' | 'migrate' | 'legacy' = 'encrypted',
) {
  if (mode === 'legacy') {
    const plain = parseSyncPayload(JSON.parse(content));
    if (!plain || plain.practice) throw new DriveError('Invalid local wordbook.');
  } else readSyncEnvelope(content, ownerId);
  // Check the file identity and Drive revision immediately before the write,
  // including forced pushes and the initial transition to encryption.
  const file = await locate(token);
  if (file.version !== version)
    throw new DriveError('Drive changed. Sync again to merge the latest changes.');
  if (file.format === 'encrypted' && mode === 'legacy')
    throw new DriveError('Unlock your encrypted Drive vault first.');
  if (file.format === 'legacy' && mode === 'encrypted')
    throw new DriveError('Enable encryption in the extension first.');
  const metadata = {
    name: SYNC_FILE_NAME,
    mimeType: 'application/json',
    ...(!file.id ? { parents: ['appDataFolder'] } : {}),
    ...(mode === 'legacy' ? {} : { appProperties: { glossVault: '1' } }),
  };
  const boundary = 'gloss-' + crypto.randomUUID();
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');
  const res = await request(
    token,
    upload + (file.id ? '/' + file.id : '') + '?uploadType=multipart&fields=id,version',
    {
      method: file.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body,
    },
  );
  const result = z.object({ id: fileId, version: z.string() }).safeParse(await res.json());
  if (!result.success || (file.id && result.data.id !== file.id))
    throw new DriveError('Could not confirm the Drive upload.');
  return result.data;
}
