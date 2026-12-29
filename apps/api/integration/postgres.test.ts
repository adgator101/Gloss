import { pruneTransientRows } from '../src/maintenance.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Pool } from 'pg';
import { AccountLimitError, PostgresApiStore } from '../src/store.ts';
import { LibraryConflict } from '../src/libraryStore.ts';
import { testApi } from '../tests/suite.ts';

// Start a private cluster with no TCP listener. Never read DATABASE_URL or touch
// a developer's database. Peer authentication maps the same OS user to two
// different roles, so the application connections have no administrator rights.
describe('PostgreSQL security integration', () => {
  const bin = execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
  const host = mkdtempSync('/tmp/gloss-api-');
  const data = join(host, 'db');
  const admin = userInfo().username;
  const db = { host, port: 5432, database: 'postgres', ssl: false, options: '-c timezone=UTC' };
  const pool = new Pool({ ...db, user: 'gloss_runtime' });
  const store = new PostgresApiStore(pool);
  let started = false;

  before(async () => {
    assert.match(admin, /^[\w.-]+$/);
    execFileSync(join(bin, 'initdb'), [
      '-D',
      data,
      '--auth-local=peer',
      '--auth-host=reject',
      '--locale=C',
      '-E',
      'UTF8',
    ]);
    appendFileSync(
      join(data, 'pg_ident.conf'),
      `\ngloss ${admin} gloss_runtime\ngloss ${admin} ${admin}\n`,
    );
    writeFileSync(join(data, 'pg_hba.conf'), 'local all all peer map=gloss\n');
    execFileSync(join(bin, 'pg_ctl'), [
      '-D',
      data,
      '-l',
      join(host, 'server.log'),
      '-o',
      `-k ${host} -c listen_addresses='' -p 5432`,
      '-w',
      'start',
    ]);
    started = true;
    const setup = new Pool({ ...db, user: admin });
    try {
      const schema = readFileSync(new URL('../sql/001_init.sql', import.meta.url), 'utf8');
      await setup.query(schema);
      await setup.query(schema); // Safe to reapply to a development database.
      await setup.query('CREATE ROLE gloss_runtime LOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS');
      const grants = readFileSync(new URL('../sql/002_runtime.sql', import.meta.url), 'utf8');
      await setup.query(grants);
      await setup.query(grants);
      await assert.rejects(new PostgresApiStore(setup).checkRowSecurity(), /row security/);
    } finally {
      await setup.end();
    }
    await store.checkRowSecurity();
  });

  after(async () => {
    await pool.end();
    if (started) execFileSync(join(bin, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(host, { recursive: true, force: true });
  });

  it('prunes expired and legacy cache rows in limited batches, skipping locked rows', async () => {
    await pool.query(`
      INSERT INTO dictionary_cache (word_key, source, entry_json, expires_at, public_entry)
      VALUES ('legacy', 'not-found', '{}', now()+interval '1 day', FALSE),
             ('expired', 'wiktionary', '[]', now()-interval '1 day', TRUE),
             ('locked', 'wiktionary', '[]', now()-interval '1 day', TRUE),
             ('fresh', 'wiktionary', '[]', now()+interval '1 day', TRUE)`);
    assert.equal(await store.getDictionaryCache('legacy'), null);
    for (const bucket of ['a', 'b', 'c']) await store.consumeRateLimit(bucket, 1, 100, 0);
    await store.consumeRateLimit('live', 1, 60_000);
    const holding = await pool.connect();
    try {
      await holding.query('BEGIN');
      await holding.query(
        "SELECT word_key FROM dictionary_cache WHERE word_key='locked' FOR UPDATE",
      );
      assert.deepEqual(await pruneTransientRows(pool, 1), { entries: 1, buckets: 1 });
      assert.deepEqual(await pruneTransientRows(pool), { entries: 1, buckets: 2 });
    } finally {
      await holding.query('ROLLBACK');
      holding.release();
    }
    assert.deepEqual(await pruneTransientRows(pool), { entries: 1, buckets: 0 });
    assert.deepEqual((await pool.query('SELECT word_key FROM dictionary_cache')).rows, [
      { word_key: 'fresh' },
    ]);
    assert.deepEqual((await pool.query('SELECT bucket_key FROM rate_limits')).rows, [
      { bucket_key: 'live' },
    ]);
  });

  if (process.env.GLOSS_TEST_DATABASE === '1') {
    it(
      'saves from Chromium and restores practice on a different device through PostgreSQL',
      { timeout: 90_000 },
      async () => {
        const e2e = await import(new URL('../../../e2e/account.postgres.ts', import.meta.url).href);
        await e2e.browserAccount(store);
      },
    );
  }

  testApi('HTTP with a restricted database role', () => store);

  it('uses opaque rate buckets, with no stored peer address or account identifier', async () => {
    const { rows } = await pool.query(
      "SELECT bucket_key FROM rate_limits WHERE bucket_key <> 'live'",
    );
    assert.ok(rows.length);
    for (const row of rows) assert.match(row.bucket_key, /^[0-9a-f]{64}$/);
  });

  it('rolls back a failed conversion, isolates records and applies only the winning revision', async () => {
    const a = await store.upsertGoogleUser('large-library', 'large@example.org');
    const b = await store.upsertGoogleUser('other-library', 'other@example.org');
    const original = 'a'.repeat(120);
    const index = 'b'.repeat(128);
    const words = Array.from({ length: 10_000 }, (_, i) => ({
      kind: 'word' as const,
      iv: String(i).padStart(16, '0'),
      ciphertext: 'c'.repeat(120),
    }));
    const first = words[0];
    const id = { kind: first.kind, iv: first.iv };
    await store.putLibrary(a.id, 0, original);
    await assert.rejects(
      store.putLibrary(a.id, 1, index, { insert: [first, first], remove: [] }),
      LibraryConflict,
    );
    assert.deepEqual(await store.getLibrary(a.id), { version: 1, envelope: original });
    assert.equal(await store.putLibrary(a.id, 1, index, { insert: words, remove: [] }), 2);
    assert.equal(await store.putLibrary(a.id, 2, original), null);
    const extra = { ...first, iv: 'a'.repeat(16) };
    await assert.rejects(
      store.putLibrary(a.id, 2, index, { insert: [extra], remove: [] }),
      AccountLimitError,
    );
    assert.equal(await store.getLibraryVersion(a.id), 2);
    await store.putLibrary(b.id, 0, index, { insert: [first], remove: [] });
    const replace = () => store.putLibrary(a.id, 2, index, { insert: [extra], remove: [id] });
    assert.deepEqual((await Promise.all([replace(), replace()])).sort(), [3, null]);
    assert.deepEqual((await store.getLibrary(a.id, 2))?.records, [extra]);
    assert.equal((await store.getLibrary(a.id))?.records?.length, 10_000);
    assert.deepEqual((await store.getLibrary(b.id))?.records, [first]);
    await assert.rejects(
      store.putLibrary(a.id, 3, index, { insert: [], remove: [id] }),
      LibraryConflict,
    );
    assert.equal(await store.getLibraryVersion(a.id), 3);
  });

  it('rejects oversized snapshots and serializes competing writes at the record limit', async () => {
    const user = await store.upsertGoogleUser('quota-test', 'quota@example.org');
    const bytes = 16 * 1024 * 1024;
    const previous = 'a'.repeat(100);
    await store.putLibrary(user.id, 0, previous);
    await assert.rejects(store.putLibrary(user.id, 1, 'b'.repeat(bytes + 1)), { code: '23514' });
    assert.deepEqual(await store.getLibrary(user.id), { version: 1, envelope: previous });
    const record = {
      recordId: 'overflow',
      recordType: 'word' as const,
      expectedVersion: 0,
      iv: 'a'.repeat(16),
      ciphertext: 'b'.repeat(32),
      deleted: false,
      updatedAtMs: 1,
    };
    await assert.rejects(
      store.putRecord(user.id, { ...record, ciphertext: 'a'.repeat(bytes + 1) }),
      AccountLimitError,
    );
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.current_user_id',$1,true)", [user.id]);
      await client.query(
        `INSERT INTO vault_records(user_id,record_id,record_type,version,iv,ciphertext,updated_at_ms)
       SELECT $1,i::text,'word',1,repeat('a',16),repeat('b',32),1 FROM generate_series(1,9999) AS i`,
        [user.id],
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    const pair = await Promise.allSettled(
      ['a', 'b'].map((recordId) => store.putRecord(user.id, { ...record, recordId })),
    );
    assert.equal(
      pair.filter((result) => result.status === 'fulfilled' && result.value.ok).length,
      1,
    );
    assert.equal(
      pair.filter(
        (result) => result.status === 'rejected' && result.reason instanceof AccountLimitError,
      ).length,
      1,
    );
    assert.equal(
      (await store.putRecord(user.id, { ...record, recordId: '1', expectedVersion: 1 })).ok,
      true,
    );
  });

  it('scopes login, refresh, token resolution and revocation to the verified identity', async () => {
    const first = await store.upsertGoogleUser('identity-1', 'old@example.org');
    const updated = await store.upsertGoogleUser('identity-1', 'new@example.org');
    const other = await store.upsertGoogleUser('identity-2', 'other@example.org');
    assert.equal(first.id, updated.id);
    assert.notEqual(updated.id, other.id);
    const a = randomBytes(32);
    const b = randomBytes(32);
    const expiry = Date.now() + 60_123;
    await store.createSession(updated.id, a, expiry);
    await store.createSession(other.id, b, expiry);
    const resolved = await store.getActiveSessionByHash(a);
    assert.deepEqual(resolved?.user, updated);
    assert.equal(resolved?.session.expiresAt, expiry);
    assert.equal(await store.getActiveSessionByHash(a, expiry), null);
    assert.equal(await store.getActiveSessionByHash(randomBytes(32)), null);
    await store.revokeSessionByHash(a);
    assert.equal(await store.getActiveSessionByHash(a), null);
    assert.deepEqual((await store.getActiveSessionByHash(b))?.user, other);
  });

  it('enforces isolation even without a SQL WHERE clause and clears pooled transaction scopes', async () => {
    const a = await store.upsertGoogleUser('tenant-a', 'a@example.org');
    const b = await store.upsertGoogleUser('tenant-b', 'b@example.org');
    const record = {
      recordId: 'same-id',
      recordType: 'word' as const,
      expectedVersion: 0,
      iv: 'a'.repeat(16),
      ciphertext: 'b'.repeat(32),
      deleted: false,
      updatedAtMs: 10,
    };
    await store.putLibrary(a.id, 0, 'a'.repeat(100));
    assert.equal(await store.getLibrary(b.id), null);
    assert.equal(await store.putLibrary(b.id, 1, 'b'.repeat(100)), null);
    await Promise.all([store.putRecord(a.id, record), store.putRecord(b.id, record)]);
    const changes = await Promise.all(
      [1, 2].map(() => store.putRecord(a.id, { ...record, expectedVersion: 1 })),
    );
    assert.equal(changes.filter((change) => change.ok).length, 1);
    assert.equal((await store.listRecords(b.id))[0].version, 1);
    const client = await pool.connect();
    try {
      for (const table of [
        'users',
        'sessions',
        'vaults',
        'vault_records',
        'usage_quotas',
        'account_libraries',
        'library_entries',
      ]) {
        assert.equal((await client.query(`SELECT * FROM ${table}`)).rowCount, 0, table);
      }
      for (const table of [
        'library_words',
        'library_practice_sessions',
        'library_activity_days',
        'library_stats',
      ]) {
        await assert.rejects(client.query(`SELECT * FROM ${table}`), { code: '42501' });
      }
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [a.id]);
      assert.deepEqual((await client.query('SELECT user_id FROM vault_records')).rows, [
        { user_id: a.id },
      ]);
      assert.equal(
        (await client.query('UPDATE users SET email = $1 WHERE id = $2', ['wrong', b.id])).rowCount,
        0,
      );
      await assert.rejects(
        client.query('INSERT INTO usage_quotas (user_id, day) VALUES ($1, CURRENT_DATE)', [b.id]),
        { code: '42501' },
      );
      await client.query('ROLLBACK');
      assert.equal((await client.query('SELECT * FROM users')).rowCount, 0);
    } finally {
      client.release();
    }
  });
});
