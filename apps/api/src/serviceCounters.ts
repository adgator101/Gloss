import type { Pool } from 'pg';
import { metrics } from './monitoring.ts';

export function serviceCounters(
  pool: Pool,
  shareMetrics: boolean,
  log: boolean,
  droppedReports?: () => number,
) {
  const stats = metrics();

  const interval = setInterval(() => {
    const sample = stats.flush();
    const dropped = droppedReports?.() ?? 0;
    if (shareMetrics && (sample.requests || dropped)) {
      void pool
        .query('SELECT public.gloss_record_window($1,$2,$3,$4,$5)', [
          sample.requests,
          sample.errors,
          sample.slow,
          sample.meanMs,
          dropped,
        ])
        .catch(() => console.warn('Could not record aggregate service metrics.'));
    }
    if (log && (sample.requests || dropped))
      console.info(
        JSON.stringify({
          ...sample,
          dropped,
          connections: pool.totalCount,
          waiting: pool.waitingCount,
        }),
      );
  }, 60000).unref();

  return { record: stats.record, stop: () => clearInterval(interval) };
}
