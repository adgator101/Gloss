import { isDeepStrictEqual } from 'node:util';
import {
  recordKinds,
  recordLimits,
  type LibraryKind,
  type LibraryPatch,
  type LibraryRecord,
} from '@gloss/core/libraryRecords';
import type { SqlClient } from './store.ts';

export class AccountLimitError extends Error {}
export class LibraryConflict extends Error {}
export type LibraryWrite = string | { index: { iv: string; ciphertext: string }; header?: string };

function libraryHeader(envelope: string) {
  const { payload, ...header } = JSON.parse(envelope);
  if (!payload || !header.ownerId) throw new LibraryConflict();
  return { ...header, format: 'gloss-library' };
}

export function splitLibraryHeader(envelope: string) {
  return JSON.stringify(libraryHeader(envelope));
}

// A legacy conversion may change the format and payload only.
export function checkLegacyUpdate(original: string, next: string) {
  if (!isDeepStrictEqual(libraryHeader(original), libraryHeader(next))) throw new LibraryConflict();
}

export function restoreEnvelope(header: string | null, index: string) {
  return header ? JSON.stringify({ ...JSON.parse(header), payload: JSON.parse(index) }) : index;
}
export interface LibraryRow {
  version: number;
  envelope: string;
  records?: LibraryRecord[];
}

const maxBytes = 16 * 1024 * 1024;
type Usage = Record<LibraryKind | 'bytes', number>;
function emptyUsage(): Usage {
  return { word: 0, session: 0, day: 0, stats: 0, page: 0, history: 0, bytes: 0 };
}

function checkUsage(envelope: string, usage: Usage) {
  if (
    usage.bytes + Buffer.byteLength(envelope) > maxBytes ||
    recordKinds.some((kind) => usage[kind] > recordLimits[kind])
  )
    throw new AccountLimitError();
}

function addRows(usage: Usage, rows: Iterable<LibraryRecord>) {
  for (const { kind, ciphertext } of rows) {
    usage[kind]++;
    usage.bytes += Buffer.byteLength(ciphertext);
  }
}

export function applyMemoryPatch(
  current: LibraryRow | undefined,
  envelope: string,
  patch: LibraryPatch,
) {
  const key = ({ kind, iv }: Pick<LibraryRecord, 'kind' | 'iv'>) => kind + ':' + iv;
  const rows = new Map(current?.records?.map((row) => [key(row), row]));
  for (const id of patch.remove) {
    if (!rows.delete(key(id))) throw new LibraryConflict();
  }
  for (const row of patch.insert) {
    if (rows.has(key(row))) throw new LibraryConflict();
    rows.set(key(row), row);
  }
  const usage = emptyUsage();
  addRows(usage, rows.values());
  checkUsage(envelope, usage);
  return [...rows.values()];
}

// The shared lock keeps both SELECTs on the same revision at READ COMMITTED.
// Every writer must first win the version check on this parent row.
export async function readLibrary(
  client: SqlClient,
  userId: string,
  since: number,
): Promise<LibraryRow | null> {
  const { rows } = await client.query<{
    version: string;
    envelope: string;
    partitioned: boolean;
    key_header: string | null;
  }>(
    'SELECT version,envelope,partitioned,key_header FROM account_libraries WHERE user_id=$1 FOR SHARE',
    [userId],
  );
  if (!rows.length) return null;
  const { version, envelope, partitioned } = rows[0];
  const result: LibraryRow = {
    version: Number(version),
    envelope: restoreEnvelope(rows[0].key_header, envelope),
  };
  if (partitioned) {
    result.records = (
      await client.query<LibraryRecord>(
        'SELECT kind,iv,ciphertext FROM library_entries WHERE user_id=$1 AND created_version>$2',
        [userId, since],
      )
    ).rows;
  }
  return result;
}

// Only a matching revision can remove rows. The lock lasts until the index,
// usage counters and all replacement rows have committed or rolled back.
async function lockRevision(
  client: SqlClient,
  userId: string,
  expected: number,
  partitioned: boolean,
  readOriginal: boolean,
) {
  const { rows } = await client.query<
    Usage & { key_header: string | null; original: string | null }
  >(
    `SELECT word_count AS word, session_count AS session, day_count AS day,
            stats_count AS stats, page_count AS page, history_count AS history, entry_bytes AS bytes,
            key_header, CASE WHEN key_header IS NULL AND $4 THEN envelope END AS original
     FROM account_libraries
     WHERE user_id=$1 AND version=$2 AND (NOT partitioned OR $3) FOR UPDATE`,
    [userId, expected, partitioned, readOriginal],
  );
  return rows[0];
}

async function removeRows(
  client: SqlClient,
  userId: string,
  usage: Usage,
  remove: LibraryPatch['remove'],
) {
  if (!remove.length) return;
  const removed = await client.query<{ kind: LibraryKind; bytes: number }>(
    `DELETE FROM library_entries e USING jsonb_to_recordset($2::jsonb) AS r(kind text,iv text)
     WHERE e.user_id=$1 AND e.kind=r.kind AND e.iv=r.iv
     RETURNING e.kind, octet_length(e.ciphertext) AS bytes`,
    [userId, JSON.stringify(remove)],
  );
  if (removed.rowCount !== remove.length) throw new LibraryConflict();
  for (const { kind, bytes } of removed.rows) {
    usage[kind]--;
    usage.bytes -= bytes;
  }
}

export async function writeLibrary(
  client: SqlClient,
  userId: string,
  expected: number,
  write: LibraryWrite,
  patch?: LibraryPatch,
  rotate = false,
) {
  const supplied = typeof write === 'string' ? undefined : write.header;
  const compact = typeof write !== 'string' && !supplied;
  if (supplied && (!patch || (expected && !rotate))) throw new LibraryConflict();
  if (compact && (!expected || !patch || rotate)) throw new LibraryConflict();
  const locked =
    expected === 0 ? undefined : await lockRevision(client, userId, expected, !!patch, !rotate);
  if (expected && !locked) return null;
  if (rotate && locked?.key_header && JSON.parse(locked.key_header).schemaVersion === 2)
    throw new LibraryConflict();
  if (locked?.key_header && !compact && !rotate) throw new LibraryConflict();
  if (locked && typeof write === 'string') checkLegacyUpdate(locked.original!, write);
  const usage = locked ?? emptyUsage();
  // Split an older snapshot only under its revision lock. Routine writes
  // never supply credentials and cannot replace an existing key header.
  const header = compact
    ? (locked?.key_header ?? splitLibraryHeader(locked!.original!))
    : (supplied ?? null);
  const envelope = typeof write === 'string' ? write : JSON.stringify(write.index);
  if (patch) {
    await removeRows(client, userId, usage, patch.remove);
    if (rotate && recordKinds.some((kind) => usage[kind] !== 0)) throw new LibraryConflict();
    addRows(usage, patch.insert);
    checkUsage((header ?? '') + envelope, usage);
  }
  const values = [
    userId,
    envelope,
    !!patch,
    usage.word,
    usage.session,
    usage.day,
    usage.stats,
    usage.bytes,
    usage.page,
    usage.history,
    header,
  ];
  const { rows } = await client.query<{ version: string }>(
    expected === 0
      ? `INSERT INTO account_libraries(user_id,envelope,partitioned,word_count,session_count,day_count,stats_count,entry_bytes,page_count,history_count,key_header,version)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1) ON CONFLICT DO NOTHING RETURNING version`
      : `UPDATE account_libraries SET envelope=$2, partitioned=$3, word_count=$4,session_count=$5,
            day_count=$6,stats_count=$7,entry_bytes=$8,page_count=$9,history_count=$10,key_header=$11,version=version+1,updated_at=now()
         WHERE user_id=$1 AND version=$12 RETURNING version`,
    expected === 0 ? values : [...values, expected],
  );
  if (!rows.length) {
    if (expected === 0) return null;
    throw new LibraryConflict();
  }
  const version = Number(rows[0].version);
  if (patch?.insert.length) {
    const inserted = await client.query(
      `INSERT INTO library_entries(user_id,kind,iv,ciphertext,created_version)
       SELECT $1,kind,iv,ciphertext,$3 FROM jsonb_to_recordset($2::jsonb) AS r(kind text,iv text,ciphertext text)
       ON CONFLICT DO NOTHING`,
      [userId, JSON.stringify(patch.insert), version],
    );
    if (inserted.rowCount !== patch.insert.length) throw new LibraryConflict();
  }
  return version;
}
