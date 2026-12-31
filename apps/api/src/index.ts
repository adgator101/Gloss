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

const handler = createApiHandler(config, store);
const server = createServer((req, res) => {
  void handler(req, res);
});

const stopMaintenance = startMaintenance(pool);
function stop() {
  stopMaintenance();
  server.close(() => void pool.end());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

server.listen(config.port, config.allowInsecureLocalCookies ? '127.0.0.1' : undefined, () => {
  console.log(`Gloss API listening on ${config.apiOrigin} (PostgreSQL)`);
});
