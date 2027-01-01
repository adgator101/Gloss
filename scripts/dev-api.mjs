import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../apps/api/src/config.ts';

const localOnly = process.argv.includes('--local');
if (!localOnly) {
  for (const file of ['../apps/api/.env', '../.env']) {
    const path = new URL(file, import.meta.url);
    if (existsSync(path)) process.loadEnvFile(path);
  }
}
if (process.env.NODE_ENV === 'production') {
  console.error('Use npm run start:api with the production database configuration.');
  process.exit(1);
}

const configured = !localOnly && Boolean(process.env.DATABASE_URL?.trim());
const { port } = loadConfig({ PORT: process.env.PORT });
const origin = 'http://127.0.0.1:' + port;

async function canStart() {
  try {
    const response = await fetch(origin + '/v1/auth/me', {
      redirect: 'manual',
      signal: AbortSignal.timeout(1500),
    });
    await response.body?.cancel();
    if (!configured && response.headers.get('X-Gloss-Development') === 'private-postgres') {
      console.log('The local Gloss API is already running at ' + origin + '.');
      console.log('Use http://localhost:5173 or run npm run dev:web if Studio is stopped.');
      return false;
    }
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return true;
  }
  console.error('Port ' + port + ' is unavailable. Stop the existing service or set PORT.');
  process.exitCode = 1;
  return false;
}

if (await canStart()) {
  const entry = configured ? '../apps/api/src/index.ts' : './dev-studio.mjs';
  const args = ['--watch', fileURLToPath(new URL(entry, import.meta.url))];
  if (!configured) args.push('--api-only');
  // The watcher forwards signals. A second terminal signal would interrupt PostgreSQL cleanup.
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    detached: process.platform !== 'win32',
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      if (!child.killed) child.kill('SIGTERM');
    });
  }
  child.once('exit', (code) => {
    process.exitCode = code ?? 0;
  });
}
