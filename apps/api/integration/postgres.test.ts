import { operations } from '../src/support/operations.ts';
import { testFriends } from './friends.ts';
import { migrateDatabase } from '../src/migrations.ts';
import { pruneTransientRows } from '../src/maintenance.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Pool } from 'pg';
import { AccountLimitError, PostgresApiStore } from '../src/store.ts';
import { LibraryConflict } from '../src/libraryStore.ts';
import { startFixture, testApi } from '../tests/suite.ts';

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
      // Model a workstation upgrade from the last unversioned schema.
      await setup.query(readFileSync(new URL('../sql/001_init.sql', import.meta.url), 'utf8'));
      await setup.query('CREATE ROLE gloss_runtime LOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS');
      const legacyHash = randomBytes(32);
      await setup.query(
        `
        WITH account AS (
          INSERT INTO users (google_sub,email) VALUES ('legacy','legacy@example.test') RETURNING id
        )
        INSERT INTO sessions (user_id,token_hash,expires_at)
        SELECT id,$1,now()+interval '1 day' FROM account`,
        [legacyHash],
      );
      await migrateDatabase(setup);
      await migrateDatabase(setup);
      assert.equal((await store.getActiveSessionByHash(legacyHash))?.session.kind, 'legacy');
      assert.equal(
        (await setup.query('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations')).rows[0]
          .n,
        7,
      );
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

  it('serializes fresh installs and refuses to migrate over altered history', async () => {
    const setup = new Pool({ ...db, user: admin });
    const fresh = new Pool({ ...db, user: admin, database: 'gloss_fresh' });
    try {
      await setup.query('CREATE DATABASE gloss_fresh');
      await Promise.all([migrateDatabase(fresh), migrateDatabase(fresh)]);
      const journal = await fresh.query('SELECT hash FROM drizzle.__drizzle_migrations');
      assert.equal(journal.rowCount, 7);
      await fresh.query("UPDATE drizzle.__drizzle_migrations SET hash = 'altered' WHERE id = 1");
      await assert.rejects(migrateDatabase(fresh), /Migration history/);
    } finally {
      await Promise.all([fresh.end(), setup.end()]);
    }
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

  if (process.env.GLOSS_TEST_FIREFOX === '1') {
    it(
      'connects two clean Firefox installations without registering their IDs',
      { timeout: 120000 },
      async () => {
        const e2e = await import(new URL('../../../e2e/firefox/account.mjs', import.meta.url).href);
        await e2e.firefoxAccounts(store);
      },
    );
  }

  if (process.env.GLOSS_TEST_DATABASE === '1') {
    it(
      'saves from Chromium and restores practice on a different device through PostgreSQL',
      { timeout: 150_000 },
      async () => {
        const e2e = await import(new URL('../../../e2e/account.postgres.ts', import.meta.url).href);
        await e2e.browserAccount(store);
      },
    );
    it(
      'migrates existing wordbooks once and opens them with sign-in alone',
      { timeout: 90000 },
      async () => {
        const e2e = await import(new URL('../../../e2e/accountMigration.ts', import.meta.url).href);
        await e2e.accountMigration(store);
      },
    );
    it(
      'connects two Gloss accounts, exchanges private recaps and manages invitations',
      { timeout: 90000 },
      async () => {
        const e2e = await import(new URL('../../../e2e/friends.ts', import.meta.url).href);
        await e2e.browserFriends(store);
      },
    );
  }

  it('reserves session management and pairing approval for the website', async () => {
    const fixture = await startFixture(store);
    try {
      const cookie = await fixture.signIn('device-test', 'device@example.test');
      const user = await store.upsertGoogleUser('device-test', 'device@example.test');
      const token = randomBytes(32).toString('base64url');
      await store.createSession(
        user.id,
        createHash('sha256').update(token).digest(),
        Date.now() + 60000,
        'extension',
      );
      const headers = {
        Origin: 'https://studio.example.com',
        Cookie: cookie.split('=')[0] + '=' + token,
      };
      const me = await fetch(fixture.base + '/v1/auth/me', {
        headers: { Authorization: 'Bearer ' + token },
      });
      assert.deepEqual(await me.json(), { user: { id: user.id, email: user.email } });
      assert.equal((await fetch(fixture.base + '/v1/devices', { headers })).status, 403);
      assert.equal(
        (await fetch(fixture.base + '/v1/auth/pair', { method: 'POST', headers })).status,
        403,
      );
      assert.equal(
        (
          await fetch(fixture.base + '/v1/devices', {
            headers: { Authorization: 'Bearer ' + token },
          })
        ).status,
        403,
      );
    } finally {
      await fixture.close();
    }
  });

  testFriends(store, { ...db, user: admin });

  testApi('HTTP with a restricted database role', () => store);

  it('uses opaque rate buckets, with no stored peer address or account identifier', async () => {
    const { rows } = await pool.query(
      "SELECT bucket_key FROM rate_limits WHERE bucket_key <> 'live'",
    );
    assert.ok(rows.length);
    for (const row of rows) assert.match(row.bucket_key, /^[0-9a-f]{64}$/);
  });

  it('pages equal session timestamps and revokes a later device without losing the cursor', async () => {
    const fixture = await startFixture(store);
    const owner = new Pool({ ...db, user: admin });
    try {
      const Cookie = await fixture.signIn('paged', 'page@example.test');
      const user = await store.upsertGoogleUser('paged', 'page@example.test');
      await owner.query(
        `INSERT INTO sessions(user_id,token_hash,created_at,expires_at,kind)
       SELECT $1,sha256(i::text::bytea),now()-interval '1 hour',now()+interval '1 hour','extension' FROM generate_series(1,107) AS i`,
        [user.id],
      );
      const url = fixture.base + '/v1/devices';
      const headers = {
        Cookie,
        Origin: 'https://studio.example.com',
        'Content-Type': 'application/json',
      };
      const seen = new Set<string>();
      let next: string | undefined,
        removed = '';
      do {
        const result = await fetch(url + (next ? '?before=' + next : ''), { headers });
        assert.equal(result.status, 200);
        const page = (await result.json()) as { devices: { id: string }[]; next?: string };
        assert.ok(page.devices.length <= 25);
        for (const row of page.devices) {
          assert.ok(!seen.has(row.id));
          seen.add(row.id);
        }
        next = page.next;
        if (seen.size === 50) {
          removed = next!;
          assert.equal(
            (
              await fetch(url, {
                headers,
                method: 'POST',
                body: JSON.stringify({ owner: user.id, action: 'revoke', id: removed }),
              })
            ).status,
            200,
          );
        }
      } while (next);
      assert.equal(seen.size, 108);
      assert.equal(
        (
          await owner.query('SELECT 1 FROM sessions WHERE id=$1 AND revoked_at IS NOT NULL', [
            removed,
          ])
        ).rowCount,
        1,
      );
      assert.equal((await fetch(url + '?before=bad', { headers })).status, 400);
    } finally {
      await owner.end();
      await fixture.close();
    }
  });

  it('keeps operator permissions separate and limits exact account session actions', async () => {
    const operators = new Pool({ ...db, user: admin, max: 1 });
    const setup = await operators.connect();
    const user = await store.upsertGoogleUser('support-test', 'support@example.test');
    const hash = randomBytes(32);
    await store.createSession(user.id, hash, Date.now() + 600000, 'web');
    try {
      await setup.query('CREATE ROLE gloss_support NOLOGIN NOINHERIT NOBYPASSRLS');
      await setup.query(readFileSync(new URL('../../../ops/support.sql', import.meta.url), 'utf8'));
      await assert.rejects(pool.query("select gloss_ops.devices($1,'sessions',null)", [user.id]), {
        code: '42501',
      });
      await assert.rejects(pool.query('SELECT * FROM gloss_ops.minutes'), { code: '42501' });
      await pool.query(
        'SELECT public.gloss_record_window(8,1,2,100,0), public.gloss_record_window(12,0,1,50,1)',
      );
      await assert.rejects(pool.query('SELECT public.gloss_record_window(1,2,0,20,0)'));
      await setup.query('GRANT SELECT ON users TO gloss_support');
      await setup.query('SET ROLE gloss_support');
      await assert.rejects(operations(setup), /restricted gloss_support/);
      await setup.query('RESET ROLE');
      await setup.query('REVOKE SELECT ON users FROM gloss_support');
      await setup.query('SET ROLE gloss_support');
      const restricted = await operations(setup);
      assert.equal(
        ((await restricted.execute({ action: 'health' })) as { database: string }).database,
        'reachable',
      );
      assert.deepEqual(
        (
          await setup.query(
            'SELECT sum(requests)::int AS traffic,sum(elapsed_ms)::int AS elapsed FROM gloss_ops.minutes',
          )
        ).rows,
        [{ traffic: 20, elapsed: 1400 }],
      );
      await assert.rejects(setup.query('DELETE FROM gloss_ops.minutes'), { code: '42501' });
      await assert.rejects(setup.query('SELECT * FROM account_libraries'), { code: '42501' });
      await assert.rejects(setup.query('DELETE FROM gloss_ops.audit'), { code: '42501' });
      for (let n = 0; n < 11; n++) {
        const { rows } = await setup.query(
          "select gloss_ops.record_event('staff1','CASE-1','sessions','-','started') as ok",
        );
        assert.equal(rows[0].ok, n < 10);
      }
      const { rows } = await setup.query(
        "select gloss_ops.devices($1,'sessions',null) as devices",
        [user.id],
      );
      const device = rows[0].devices[0];
      assert.deepEqual(Object.keys(device).sort(), ['created_at', 'expires_at', 'id', 'kind']);
      await setup.query("select gloss_ops.devices($1,'revoke',$2)", [
        crypto.randomUUID(),
        device.id,
      ]);
      assert.ok(await store.getActiveSessionByHash(hash));
      await setup.query("select gloss_ops.devices($1,'revoke',$2)", [user.id, device.id]);
      assert.equal(await store.getActiveSessionByHash(hash), null);
    } finally {
      setup.release(true);
      await operators.end();
    }
  });

  it('syncs repeated lookups in a 10,000-word account over HTTP with a single delta read', async (t) => {
    const e2e = await import(new URL('../../../e2e/sync.postgres.ts', import.meta.url).href);
    await e2e.syncLookups(store, t);
  });

  it('rolls back grant consumption on issuance failure and respects revocation', async () => {
    const user = await store.upsertGoogleUser('session-grants', 'grants@example.org');
    const now = Date.now();
    const expiresAt = now + 60000;
    const web = randomBytes(32);
    const pair = { kind: 'pair' as const, tokenHash: randomBytes(33), expiresAt };
    const extension = { kind: 'extension' as const, tokenHash: randomBytes(32), expiresAt };
    await store.createSession(user.id, web, expiresAt);
    assert.equal(await store.issueSession(web, pair, now), true);
    await assert.rejects(
      store.issueSession(pair.tokenHash, { ...extension, tokenHash: web }, now),
      { code: '23505' },
    );
    assert.equal(await store.issueSession(pair.tokenHash, extension, now), true);
    const pending = { ...pair, tokenHash: randomBytes(33) };
    const concurrent = { ...extension, tokenHash: randomBytes(32) };
    assert.equal(await store.issueSession(web, pending, now), true);
    // Either operation can win the owner lock. Neither order may leave access.
    await Promise.all([
      store.issueSession(pending.tokenHash, concurrent, now),
      store.account(user.id, (q) => q.revoke({ all: true })),
    ]);
    assert.equal(await store.getActiveSessionByHash(concurrent.tokenHash), null);
    assert.equal(await store.getActiveSessionByHash(pending.tokenHash), null);
    assert.equal(
      await store.issueSession(web, { ...pair, tokenHash: randomBytes(33) }, now),
      false,
    );
    assert.equal(await store.getActiveSessionByHash(extension.tokenHash), null);
  });

  it('keeps concurrent sync writes isolated with four pooled connections', async (t) => {
    const limited = new Pool({
      ...db,
      user: 'gloss_runtime',
      max: 4,
      connectionTimeoutMillis: 5000,
    });
    const api = new PostgresApiStore(limited);
    try {
      const users = await Promise.all(
        Array.from({ length: 16 }, (_, i) =>
          api.upsertGoogleUser('load' + i, 'load' + i + '@example.test'),
        ),
      );
      const times: number[] = [];
      await Promise.all(
        users.map(async (user, i) => {
          let prior = '';
          for (let v = 0; v < 12; v++) {
            const start = performance.now();
            const iv = String(i * 100 + v).padStart(16, '0');
            const version = await api.putLibrary(
              user.id,
              v,
              {
                index: { iv: 'i'.repeat(16), ciphertext: 'x'.repeat(160) },
                header: v
                  ? undefined
                  : JSON.stringify({
                      ownerId: user.id,
                      format: 'gloss-library',
                      passphraseWrap: { ciphertext: 'a'.repeat(64) },
                    }),
              },
              {
                insert: [{ kind: 'stats', iv, ciphertext: 'x'.repeat(512) }],
                remove: prior ? [{ kind: 'stats', iv: prior }] : [],
              },
            );
            assert.equal(version, v + 1);
            const page = await api.getLibrary(user.id, v);
            assert.deepEqual(
              page?.records?.map((r) => r.iv),
              [iv],
            );
            times.push(performance.now() - start);
            prior = iv;
          }
        }),
      );
      times.sort((a, b) => a - b);
      t.diagnostic(
        '16 accounts, 192 write/read pairs, 4 connections, p95 ' +
          times[Math.ceil(times.length * 0.95) - 1].toFixed(1) +
          ' ms',
      );
      assert.ok(limited.totalCount <= 4);
      assert.equal(limited.waitingCount, 0);
    } finally {
      await limited.end();
    }
  });

  it('rolls back a failed conversion, isolates records and applies only the winning revision', async () => {
    const a = await store.upsertGoogleUser('large-library', 'large@example.org');
    const b = await store.upsertGoogleUser('other-library', 'other@example.org');
    const original = JSON.stringify({ ownerId: a.id, payload: 'a'.repeat(120) });
    const index = JSON.stringify({ ownerId: a.id, payload: 'b'.repeat(128) });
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
    const previous = JSON.stringify({ ownerId: user.id, payload: 'a'.repeat(100) });
    await store.putLibrary(user.id, 0, previous);
    await assert.rejects(
      store.putLibrary(
        user.id,
        1,
        JSON.stringify({ ownerId: user.id, payload: 'b'.repeat(bytes + 1) }),
      ),
      { code: '23514' },
    );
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
        'friend_profiles',
        'friendships',
        'friend_cards',
        'friend_blocks',
        'friend_invites',
      ]) {
        assert.equal((await client.query(`SELECT * FROM ${table}`)).rowCount, 0, table);
      }
      for (const table of [
        'library_words',
        'library_practice_sessions',
        'library_activity_days',
        'library_stats',
        'library_index_pages',
        'library_lookup_history',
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
