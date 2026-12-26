import { createServer } from 'node:http';
import { loadConfig } from './config.ts';
import { createApiHandler } from './server.ts';
import { MemoryApiStore } from './store.ts';

const config = loadConfig(process.env);

if (process.env.DATABASE_URL) {
  throw new Error(
    'Postgres driver is not bundled in the offline sandbox yet. Install `pg` and pass `new PostgresApiStore(new Pool({ connectionString: process.env.DATABASE_URL }))` in apps/api/src/index.ts.',
  );
}

if (process.env.GLOSS_ALLOW_MEMORY_STORE !== '1') {
  throw new Error(
    'Refusing to start without DATABASE_URL. For local dev without Postgres, set GLOSS_ALLOW_MEMORY_STORE=1.',
  );
}

const handler = createApiHandler(config, new MemoryApiStore());
const server = createServer((req, res) => {
  void handler(req, res);
});

server.listen(config.port, () => {
  console.log(`Gloss API listening on ${config.apiOrigin} (memory store)`);
});
