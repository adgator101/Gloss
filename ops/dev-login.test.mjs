import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import {
  consumeLogin,
  issueLogin,
  localSession,
  retireSharedSessions,
} from '../scripts/dev-login.mjs';

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gloss-login-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('local login expires, supersedes older links and binds each code to one profile', (t) => {
  const dir = directory(t);
  const first = issueLogin(dir, 'primary');
  const second = issueLogin(dir, 'primary');
  assert.equal(consumeLogin(dir, first), undefined);
  assert.equal(consumeLogin(dir, second.replace('primary', 'friend')), undefined);
  assert.equal(consumeLogin(dir, second)[0], 'local-workstation');
  assert.equal(consumeLogin(dir, second), undefined);
  assert.equal(consumeLogin(dir, issueLogin(dir, 'friend', 0), 300000), undefined);
});

test('only explicit same-origin redemption creates a session, and old shared grants expire once', async (t) => {
  const dir = directory(t);
  const revoked = [];
  const sessions = [];
  const store = {
    upsertGoogleUser: async (id) => ({ id }),
    account: async (id, work) =>
      work({
        revoke: (filter) => {
          assert.ok(filter.all);
          revoked.push(id);
        },
      }),
    createSession: async (id) => sessions.push(id),
  };
  await retireSharedSessions(store, dir);
  await retireSharedSessions(store, dir);
  assert.deepEqual(revoked, ['local-workstation', 'local-friend']);
  const origin = 'http://localhost:5173';
  const server = createServer((req, res) => localSession(req, res, store, dir, origin));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const post = (code, source = origin) =>
    fetch('http://127.0.0.1:' + server.address().port, {
      method: 'POST',
      headers: {
        origin: source,
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
      },
      body: JSON.stringify({ code }),
    });
  const code = issueLogin(dir, 'primary');
  assert.equal((await post()).status, 401);
  assert.equal((await post(code, 'http://localhost:8080')).status, 403);
  const responses = await Promise.all([post(code), post(code)]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 401]);
  const other = await post(issueLogin(dir, 'friend'));
  assert.equal(other.status, 200);
  assert.match(other.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.deepEqual(sessions, ['local-workstation', 'local-friend']);
});
