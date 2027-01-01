import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { promisify } from 'node:util';

const launch = (port, env, ...args) =>
  promisify(execFile)(process.execPath, ['scripts/dev-api.mjs', ...args], {
    env: { ...process.env, NODE_ENV: 'development', DATABASE_URL: '', PORT: String(port), ...env },
    timeout: 5000,
  });

test('API development reuses only a recognized local server and respects explicit configuration', async (t) => {
  let local = true;
  const server = createServer((req, res) => {
    if (local && req.url === '/v1/auth/me')
      res.setHeader('X-Gloss-Development', 'private-postgres');
    res.writeHead(401).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const { port } = server.address();
  const configured = { DATABASE_URL: 'postgresql://localhost/fixture' };
  assert.match((await launch(port)).stdout, /already running/);
  await assert.rejects(launch(port, configured), /Port .* is unavailable/);
  assert.match((await launch(port, configured, '--local')).stdout, /already running/);
  local = false;
  await assert.rejects(launch(port), /Port .* is unavailable/);
  await assert.rejects(launch(port, { NODE_ENV: 'production' }), /npm run start:api/);
});
