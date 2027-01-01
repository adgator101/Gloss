// Standalone workstation launcher. Never import this from a production entry.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  readFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmdirSync,
} from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateDatabase } from '../apps/api/src/migrations.ts';
import { Pool } from 'pg';
import { loadConfig } from '../apps/api/src/config.ts';
import { createApiHandler } from '../apps/api/src/server.ts';
import { serviceCounters } from '../apps/api/src/serviceCounters.ts';
import { startMaintenance } from '../apps/api/src/maintenance.ts';
import { PostgresApiStore } from '../apps/api/src/store.ts';

if (process.env.NODE_ENV === 'production' || process.getuid?.() === 0)
  throw new Error('Run as an ordinary local development user.');
const apiOnly = process.argv.includes('--api-only');
const login = userInfo().username;
if (!/^[\w.-]+$/.test(login))
  throw new Error('Use a simple OS username for local peer authentication.');
const dir = join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'gloss-studio');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const stat = lstatSync(dir);
if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077)
  throw new Error('Gloss needs a private state directory owned by you.');
const bin = execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
const data = join(dir, 'postgres');
const runtime = 'gloss_runtime';
const admin = 'gloss_migration';
const pg = (cmd, ...args) => execFileSync(join(bin, cmd), args, { stdio: 'inherit' });
if (!existsSync(join(data, 'PG_VERSION'))) {
  pg(
    'initdb',
    '--auth-local=peer',
    '--auth-host=reject',
    '--locale=C',
    '-E',
    'UTF8',
    '-U',
    admin,
    '-D',
    data,
  );
  writeFileSync(
    join(data, 'pg_ident.conf'),
    [runtime, admin].map((role) => 'gloss ' + login + ' ' + role + '\n').join(''),
  );
  writeFileSync(join(data, 'pg_hba.conf'), 'local all all peer map=gloss\n');
}
const host = mkdtempSync('/tmp/gloss-dev-');
const options = { host, port: 5432, database: 'postgres', ssl: false, options: '-c timezone=UTC' };
const db = new Pool({ ...options, user: runtime });
const store = new PostgresApiStore(db);
const origin = 'http://localhost:5173';
// On Linux the unpacked Chromium ID is derived from the absolute path.
// This grant is confined to this launcher and its private cluster.
const unpackedId = createHash('sha256')
  .update(fileURLToPath(new URL('../apps/extension/dist', import.meta.url)))
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (digit) => String.fromCharCode(97 + parseInt(digit, 16)));
const keyPath = join(dir, 'library.key');
if (!existsSync(keyPath))
  writeFileSync(keyPath, randomBytes(32).toString('base64url'), { mode: 0o600, flag: 'wx' });
const config = loadConfig({
  GLOSS_LIBRARY_KEY: readFileSync(keyPath, 'utf8'),
  NODE_ENV: 'development',
  PORT: apiOnly ? process.env.PORT : undefined,
  GLOSS_API_ORIGIN: origin,
  GLOSS_FIREFOX_APPROVAL: '1',
  GLOSS_WEB_ORIGIN: origin,
  GLOSS_EXTENSION_ORIGINS:
    process.env.GLOSS_EXTENSION_ORIGINS || 'chrome-extension://' + unpackedId,
});
config.allowedOrigins.add('http://127.0.0.1:4391');
const handle = createApiHandler(config, store);
// The unpacked extension on this computer skips the linking code. Pages cannot
// send an extension origin. Only the configured local build may request a grant.
async function linkLocally(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const { origin } = req.headers;
  const known = /^(chrome|moz)-extension:/.test(origin) && config.allowedOrigins.has(origin);
  if (
    req.method !== 'POST' ||
    !known ||
    req.headers.cookie ||
    req.headers['content-type'] !== 'application/json'
  ) {
    res.writeHead(403);
    res.end();
    return;
  }
  const user = await store.upsertGoogleUser('local-workstation', 'local@gloss.test');
  const token = randomBytes(32).toString('base64url');
  await store.createSession(
    user.id,
    createHash('sha256').update(token).digest(),
    Date.now() + 86400000,
    'extension',
  );
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ token }));
}
let counters;
const api = createServer(async (req, res) => {
  if (counters && req.url?.split('?')[0] !== '/v1/health') {
    const started = performance.now();
    res.once('finish', () => counters.record(res.statusCode, performance.now() - started));
  }
  try {
    if (req.url === '/v1/auth/me') res.setHeader('X-Gloss-Development', 'private-postgres');
    if (req.url === '/v1/local/link') return await linkLocally(req, res);
    const friend = req.url === '/v1/local/session/friend';
    if (!friend && req.url !== '/v1/local/session') return await handle(req, res);
    res.setHeader('Cache-Control', 'no-store');
    if (
      req.method !== 'POST' ||
      !['http://localhost:5173', 'http://127.0.0.1:4391'].includes(req.headers.origin) ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers['sec-fetch-site'] !== 'same-origin'
    ) {
      res.writeHead(403);
      res.end();
      return;
    }
    // Two fixed identities let a private browser window accept a local invitation.
    const user = friend
      ? await store.upsertGoogleUser('local-friend', 'friend@gloss.test')
      : await store.upsertGoogleUser('local-workstation', 'local@gloss.test');
    const token = randomBytes(32).toString('base64url');
    await store.createSession(
      user.id,
      createHash('sha256').update(token).digest(),
      Date.now() + 86400000,
    );
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie':
        'gloss-api-session=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400',
    });
    res.end('{"ok":true}');
  } catch {
    if (!res.headersSent) res.writeHead(503);
    res.end();
  }
});
let started = false;
let web;
let stopMaintenance;
let stopping;
async function stopServices() {
  counters?.stop();
  stopMaintenance?.();
  if (api.listening) await new Promise((resolve) => api.close(resolve));
  await db.end();
  if (started) pg('pg_ctl', 'stop', '-D', data, '-m', 'fast', '-w');
  rmdirSync(host);
}
function shutdown() {
  return (stopping ??= stopServices());
}
async function close() {
  try {
    await web?.close();
  } finally {
    await shutdown();
  }
}
try {
  pg(
    'pg_ctl',
    'start',
    '-D',
    data,
    '-l',
    join(dir, 'server.log'),
    '-o',
    '-k ' + host + " -c listen_addresses='' -p 5432",
    '-w',
  );
  started = true;
  const owner = new Pool({ ...options, user: admin });
  try {
    if (!(await owner.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [runtime])).rowCount) {
      await owner.query('CREATE ROLE gloss_runtime LOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS');
    }
    await migrateDatabase(owner);
  } finally {
    await owner.end();
  }
  db.on('error', () => console.error('Local PostgreSQL connection lost.'));
  await store.checkRowSecurity();
  const installed = await db.query(
    "SELECT to_regprocedure('public.gloss_record_window(integer,integer,integer,integer,integer)') IS NOT NULL AS available",
  );
  if (installed.rows[0].available && process.env.GLOSS_SUPPORT_METRICS !== '0')
    counters = serviceCounters(db, true, false);
  stopMaintenance = startMaintenance(db);
  await new Promise((resolve, reject) => {
    api.once('error', reject);
    api.listen(config.port, '127.0.0.1', resolve);
  });
  if (!apiOnly) {
    const { createServer: createVite } = await import('vite');
    web = await createVite({
      root: fileURLToPath(new URL('../apps/web/', import.meta.url)),
      server: { host: 'localhost', port: 5173, strictPort: true },
      plugins: [
        {
          name: 'gloss-local-services',
          // Vite also handles SIGTERM. Its close promise must include PostgreSQL.
          closeServer({ reason }) {
            if (reason === 'close') return shutdown();
          },
        },
      ],
    });
    await web.listen();
  }
  console.log(
    (apiOnly
      ? 'Gloss API is running at http://127.0.0.1:' + config.port
      : 'Gloss is running at ' + origin) +
      ' (private PostgreSQL in ' +
      dir +
      '). Use only on a trusted workstation.',
  );
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => void close());
} catch (error) {
  await close();
  throw error;
}
