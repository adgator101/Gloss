import type { SqlClient } from './store.ts';

const batch = 500;

// Each replica claims its own small batch. A row being refreshed by another
// request is skipped and can be reconsidered during the next pass.
export async function pruneTransientRows(db: SqlClient, limit = batch) {
  const { rows } = await db.query<{ entries: number; buckets: number }>(
    `WITH entries AS (
       DELETE FROM dictionary_cache WHERE word_key IN (
         SELECT word_key FROM dictionary_cache
         WHERE NOT public_entry OR expires_at <= now()
         LIMIT $1 FOR UPDATE SKIP LOCKED
       ) RETURNING 1
     ), buckets AS (
       DELETE FROM rate_limits WHERE bucket_key IN (
         SELECT bucket_key FROM rate_limits WHERE reset_at <= now()
         ORDER BY reset_at LIMIT $1 FOR UPDATE SKIP LOCKED
       ) RETURNING 1
     )
     SELECT (SELECT count(*)::int FROM entries) AS entries,
            (SELECT count(*)::int FROM buckets) AS buckets`,
    [limit],
  );
  return rows[0];
}

export function startMaintenance(db: SqlClient, active: () => boolean = () => true) {
  let stopped = false;
  let backlog = true;
  let timer: NodeJS.Timeout | undefined;
  async function sweep() {
    let delay = 60_000;
    try {
      if (active() || backlog) {
        const { entries, buckets } = await pruneTransientRows(db);
        backlog = entries === batch || buckets === batch;
        if (backlog) delay = 1000;
      }
    } catch {
      console.error('Gloss cache cleanup failed. Check database availability and runtime grants.');
    }
    if (!stopped) timer = setTimeout(sweep, delay).unref();
  }
  void sweep();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
