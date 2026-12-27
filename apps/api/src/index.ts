import { createServer } from 'node:http';
import { Pool } from 'pg';
import { databaseConfig } from './database.ts';
import { loadConfig } from './config.ts';
import { createApiHandler } from './server.ts';
import { MemoryApiStore, PostgresApiStore } from './store.ts';

const config = loadConfig(process.env);
const connectionString = process.env.DATABASE_URL;
const allowMemory =
  process.env.NODE_ENV !== 'production' &&
  process.env.GLOSS_ALLOW_MEMORY_STORE === '1' &&
  config.allowInsecureLocalCookies;

if (!connectionString && !allowMemory) {
  throw new Error('Set DATABASE_URL. Local development can opt in to GLOSS_ALLOW_MEMORY_STORE=1.');
}

if (process.env.NODE_ENV === 'production' && !config.google)
  throw new Error('Configure Google sign-in and GLOSS_SESSION_KEY for production.');
const pool = connectionString
  ? new Pool(databaseConfig(connectionString, process.env.NODE_ENV === 'production'))
  : null;
pool?.on('error', () => console.error('Database connection lost.'));
const store = pool ? new PostgresApiStore(pool) : new MemoryApiStore();
if (store instanceof PostgresApiStore) await store.checkRowSecurity();

const handler = createApiHandler(config, store);
const server = createServer((req, res) => {
  void handler(req, res);
});

server.listen(config.port, config.allowInsecureLocalCookies ? '127.0.0.1' : undefined, () => {
  console.log(
    `Gloss API listening on ${config.apiOrigin} (${pool ? 'PostgreSQL' : 'memory store'})`,
  );
});
