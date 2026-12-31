import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';

const production = {
  NODE_ENV: 'production',
  GLOSS_API_ORIGIN: 'https://api.example.org',
  GLOSS_WEB_ORIGIN: 'https://studio.example.org',
};

test('production requires explicit HTTPS API and Studio origins', () => {
  for (const key of ['GLOSS_API_ORIGIN', 'GLOSS_WEB_ORIGIN']) {
    for (const value of [
      undefined,
      'http://localhost:5173',
      'http://studio.example.org',
      'https://*.example.org',
      'https://studio.example.org/wordbook',
      'https://user@example.org',
      'moz-extension://test',
    ]) {
      assert.throws(() => loadConfig({ ...production, [key]: value }), new RegExp(key));
    }
  }
  assert.equal(loadConfig(production).allowInsecureLocalCookies, false);
  assert.equal(loadConfig({}).allowInsecureLocalCookies, true);
  assert.throws(() => loadConfig({ GLOSS_WEB_ORIGIN: 'https://bad origin' }), /GLOSS_WEB_ORIGIN/);
});

test('extension origins cannot expand the allowed web origins', () => {
  const origins = ['chrome-extension://test', 'moz-extension://fixture'];
  const config = loadConfig({ ...production, GLOSS_EXTENSION_ORIGINS: origins.join(', ') });
  assert.deepEqual(config.allowedOrigins, new Set([production.GLOSS_WEB_ORIGIN, ...origins]));
  for (const value of [
    'https://unexpected.example.org',
    'http://localhost:5173',
    'chrome-extension://test/index.html',
    'moz-extension://*',
    'moz-extension://fixture:8080',
  ]) {
    assert.throws(
      () => loadConfig({ ...production, GLOSS_EXTENSION_ORIGINS: value }),
      /GLOSS_EXTENSION_ORIGINS/,
    );
  }
});
import { databaseConfig } from '../src/database.ts';
test('production PostgreSQL requires verified TLS without parameter overrides', () => {
  const base = 'postgresql://runtime@database.example/gloss';
  for (const params of [
    '',
    '?sslmode=require',
    '?sslmode=disable',
    '?sslmode=verify-full&sslmode=disable',
    '?sslmode=verify-full&host=other',
  ]) {
    assert.throws(() => databaseConfig(base + params, true), /verify-full/);
  }
  const db = databaseConfig(base + '?sslmode=verify-full', true);
  assert.deepEqual(db.ssl, { rejectUnauthorized: true });
  assert.equal(db.connectionString, base);
});

test('bounds the database connection budget per instance', () => {
  assert.equal(databaseConfig('local', false, '4').max, 4);
  for (const invalid of ['0', '51', '3.5', '-1', 'NaN'])
    assert.throws(() => databaseConfig('local', false, invalid));
});
