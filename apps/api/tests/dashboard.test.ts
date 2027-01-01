import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { dashboard } from '../src/support/http.ts';
import { dashboardMode, SetupError } from '../src/support/runner.ts';

test('only an unconfigured development launcher can automatically use sample data', () => {
  assert.equal(dashboardMode({}, false), 'sample');
  assert.equal(
    dashboardMode({ NODE_ENV: 'development', GLOSS_SUPPORT_METRICS: '1' }, false),
    'sample',
  );
  assert.throws(() => dashboardMode({}, true), SetupError);
  assert.throws(() => dashboardMode({ NODE_ENV: 'production' }, false), SetupError);
  assert.throws(() => dashboardMode({ GLOSS_STAFF_TOKEN: '' }, false), SetupError);
  assert.throws(() => dashboardMode({ GLOSS_SENTRY_READER: 'fixture' }, false), SetupError);
});

test('partial staff configuration reports only missing keys and never exposes values', () => {
  const env = {
    GLOSS_STAFF_ISSUER: 'https://staff.example.test',
    GLOSS_STAFF_JWKS: 'https://staff.example.test/keys',
    GLOSS_STAFF_IDS: 'operator',
    GLOSS_STAFF_TOKEN: 'private-fixture',
    GLOSS_SUPPORT_DATABASE_URL: 'private-database',
  };
  assert.equal(dashboardMode(env, false), 'live');
  assert.equal(dashboardMode(env, true), 'live');
  for (const key of Object.keys(env)) {
    assert.throws(
      () => dashboardMode({ ...env, [key]: ' ' }, false),
      (error: unknown) =>
        error instanceof SetupError && error.message === 'Live dashboard requires ' + key + '.',
    );
  }
});

test('private console accepts only same-origin signed launches and returns generic errors', async (t) => {
  const secret = randomBytes(32).toString('hex');
  const mode = { demo: false as const, secret, expires: Date.now() + 60000 };
  const calls: unknown[] = [];
  const server = dashboard(async (ticket, input) => {
    calls.push({ ticket, input });
    if (ticket === 'CASE-2') throw Error('sensitive connection string');
    if (ticket === 'CASE-3') throw Error('Operation rate limited.');
    return { database: 'reachable' };
  }, mode);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:' + address.port;
  const html = await fetch(origin);
  assert.equal(html.headers.get('cache-control'), 'no-store');
  assert.match(html.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert(!(await html.text()).includes(secret));
  assert.equal((await fetch(origin + '/runner.ts')).status, 404);
  const input = { action: 'health' };
  const body = JSON.stringify({ ticket: 'CASE-1', input });
  const launch = (key: string) =>
    fetch(origin + '/launch', {
      method: 'POST',
      headers: { origin, authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    });
  assert.equal((await launch('invalid')).status, 403);
  const { session } = (await (await launch(secret)).json()) as { session: string };
  assert.notEqual(session, secret);
  assert.equal((await launch(secret)).status, 403);
  const post = (headers: Record<string, string> = {}, payload = body) =>
    fetch(origin + '/run', {
      method: 'POST',
      headers: {
        origin,
        authorization: 'Bearer ' + session,
        'content-type': 'application/json',
        ...headers,
      },
      body: payload,
    });
  assert.equal((await post({ origin: 'https://other.example' })).status, 403);
  assert.equal((await post({ authorization: 'Bearer ' + secret })).status, 403);
  assert.equal((await post({ authorization: '' })).status, 403);
  assert.equal((await post({ 'content-type': 'text/plain' })).status, 403);
  assert.equal((await post({}, '{')).status, 400);
  assert.equal((await post({}, body + ' '.repeat(1100))).status, 400);
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await post()).json(), { database: 'reachable' });
  assert.deepEqual(calls, [{ ticket: 'CASE-1', input }]);
  const failed = await post({}, JSON.stringify({ ticket: 'CASE-2', input }));
  assert.equal(failed.status, 503);
  assert.equal(await failed.text(), '');
  assert.equal((await post({}, JSON.stringify({ ticket: 'CASE-3', input }))).status, 429);
  mode.expires = Date.now() - 1;
  assert.equal((await post()).status, 403);
  assert.equal(calls.length, 3);
});
