import { fileURLToPath } from 'node:url';
import { studioFiles } from './studio.ts';
import { monitoring, metrics } from './monitoring.ts';
import { createServer } from 'node:http';
import { Pool } from 'pg';
import { startMaintenance } from './maintenance.ts';
import { databaseConfig } from './database.ts';
import { loadConfig } from './config.ts';
import { createApiHandler } from './server.ts';
import { PostgresApiStore } from './store.ts';

const config = loadConfig(process.env);
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('Set DATABASE_URL to the Gloss PostgreSQL database.');

if (process.env.NODE_ENV === 'production' && !config.google)
  throw new Error('Configure Google sign-in and GLOSS_SESSION_KEY for production.');
if (process.env.NODE_ENV === 'production' && config.apiOrigin !== config.webOrigin)
  throw new Error('Studio and the /v1 API must share one public origin.');
const pool = new Pool(
  databaseConfig(
    connectionString,
    process.env.NODE_ENV === 'production',
    process.env.GLOSS_DB_POOL_SIZE,
  ),
);
pool.on('error', () => console.error('Database connection lost.'));
const store = new PostgresApiStore(pool);
await store.checkRowSecurity();

const serve =
  process.env.GLOSS_SERVE_STUDIO === '1'
    ? studioFiles(
        fileURLToPath(new URL('../../web/dist/', import.meta.url)),
        fileURLToPath(new URL('../../web/vercel.json', import.meta.url)),
      )
    : undefined;
const monitor = monitoring(process.env.GLOSS_SENTRY_DSN);
const stats = metrics();
const shareMetrics = process.env.GLOSS_SUPPORT_METRICS === '1';
const interval = setInterval(() => {
  const sample = stats.flush();
  const dropped = monitor?.takeDropped() ?? 0;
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
  if (sample.requests || dropped)
    console.info(
      JSON.stringify({
        ...sample,
        dropped,
        connections: pool.totalCount,
        waiting: pool.waitingCount,
      }),
    );
}, 60000).unref();
const handler = createApiHandler(config, store, {
  report: monitor?.report,
  clientFailure: monitor?.client,
  release: process.env.RENDER_GIT_COMMIT,
});
let lastActivity = 0;
const server = createServer((req, res) => {
  if (serve?.(req, res)) return;
  const start = performance.now();
  if (req.url?.split('?')[0] === '/v1/health') {
    void handler(req, res);
    return;
  }
  lastActivity = Date.now();
  res.once('finish', () => stats.record(res.statusCode, performance.now() - start));
  void handler(req, res);
});

const stopMaintenance = startMaintenance(
  pool,
  () => process.env.GLOSS_IDLE_MAINTENANCE !== '0' || Date.now() - lastActivity < 90000,
);
function stop() {
  clearInterval(interval);
  stopMaintenance();
  server.close(() => void pool.end());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

server.listen(config.port, config.allowInsecureLocalCookies ? '127.0.0.1' : undefined, () => {
  console.log(`Gloss API listening on ${config.apiOrigin} (PostgreSQL)`);
});
