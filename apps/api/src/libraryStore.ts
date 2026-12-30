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
export interface LibraryRow {
  version: number;
  envelope: string;
  records?: LibraryRecord[];
}

const maxBytes = 16 * 1024 * 1024;
type Usage = Record<LibraryKind | 'bytes', number>;
function emptyUsage(): Usage {
  return { word: 0, session: 0, day: 0, stats: 0, bytes: 0 };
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
  const { rows } = await client.query<{ version: string; envelope: string; partitioned: boolean }>(
    'SELECT version,envelope,partitioned FROM account_libraries WHERE user_id=$1 FOR SHARE',
    [userId],
  );
  if (!rows.length) return null;
  const { version, envelope, partitioned } = rows[0];
  const result: LibraryRow = { version: Number(version), envelope };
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
) {
  const { rows } = await client.query<Usage>(
    `SELECT word_count AS word, session_count AS session, day_count AS day,
            stats_count AS stats, entry_bytes AS bytes
     FROM account_libraries
     WHERE user_id=$1 AND version=$2 AND (NOT partitioned OR $3) FOR UPDATE`,
    [userId, expected, partitioned],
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
  envelope: string,
  patch?: LibraryPatch,
) {
  const usage =
    expected === 0 ? emptyUsage() : await lockRevision(client, userId, expected, !!patch);
  if (!usage) return null;
  if (patch) {
    await removeRows(client, userId, usage, patch.remove);
    addRows(usage, patch.insert);
    checkUsage(envelope, usage);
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
  ];
  const { rows } = await client.query<{ version: string }>(
    expected === 0
      ? `INSERT INTO account_libraries(user_id,envelope,partitioned,word_count,session_count,day_count,stats_count,entry_bytes,version)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,1) ON CONFLICT DO NOTHING RETURNING version`
      : `UPDATE account_libraries SET envelope=$2, partitioned=$3, word_count=$4,session_count=$5,
            day_count=$6,stats_count=$7,entry_bytes=$8,version=version+1,updated_at=now()
         WHERE user_id=$1 AND version=$9 RETURNING version`,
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
