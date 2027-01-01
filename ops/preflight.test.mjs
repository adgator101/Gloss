import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { preflight } from './preflight.mjs';

const origin = 'https://studio.example.test';
const runtime = {
  NODE_ENV: 'production',
  GLOSS_SERVE_STUDIO: '1',
  GLOSS_API_ORIGIN: origin,
  GLOSS_STUDIO_ORIGIN: origin,
  GLOSS_WEB_ORIGIN: origin,
  DATABASE_URL: 'postgresql://gloss_runtime@db.example.test/gloss?sslmode=verify-full',
  GOOGLE_CLIENT_ID: 'fixture',
  GOOGLE_CLIENT_SECRET: 'fixture',
  GLOSS_LIBRARY_KEY: randomBytes(32).toString('base64url'),
  GLOSS_SESSION_KEY: randomBytes(32).toString('base64url'),
};
test('hosted runtime is isolated from provider control and staff credentials', () => {
  assert.deepEqual(preflight(runtime), []);
  assert.ok(preflight({ ...runtime, GLOSS_LIBRARY_KEY: undefined }).length);
  assert.ok(preflight({ ...runtime, GLOSS_LIBRARY_KEY: runtime.GLOSS_SESSION_KEY }).length);
  for (const key of [
    'GLOSS_STAFF_TOKEN',
    'GLOSS_SENTRY_READER',
    'GLOSS_MIGRATION_URL',
    'GLOSS_SUPPORT_DATABASE_URL',
    'RENDER_DEPLOY_HOOK',
    'GLOSS_WEB_ORIGIN',
    'DATABASE_URL',
    'GLOSS_SESSION_KEY',
    'GLOSS_LIBRARY_KEY',
    'GLOSS_SENTRY_DSN',
  ]) {
    const failures = preflight({ ...runtime, [key]: 'sensitive-fixture' });
    assert.ok(failures.length > 0, key);
    assert.doesNotMatch(JSON.stringify(failures), /sensitive-fixture/);
  }
});
test('deployment checks require a valid target before migrating', () => {
  const env = {
    GITHUB_SHA: 'a'.repeat(40),
    GLOSS_STUDIO_ORIGIN: origin,
    RENDER_DEPLOY_HOOK: 'https://api.render.com/deploy/srv-example?key=fixture',
  };
  assert.deepEqual(preflight(env, 'deploy'), []);
  assert.ok(preflight({ ...env, RENDER_DEPLOY_HOOK: undefined }, 'deploy').length);
});
