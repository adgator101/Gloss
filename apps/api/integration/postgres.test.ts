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
        4,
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
      assert.equal(journal.rowCount, 4);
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
      'approves and unlocks two clean Firefox installations without registering their IDs',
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

  it('requires mutual acceptance, scopes shared cards, limits nudges and cascades removal', async () => {
    const fixture = await startFixture(store);
    try {
      async function member(name: string) {
        const cookie = await fixture.signIn('social-' + name, name + '@example.test');
        const headers = {
          Cookie: cookie,
          Origin: 'https://studio.example.com',
          'Content-Type': 'application/json',
        };
        const url = fixture.base + '/v1/friends';
        const get = async () =>
          (await (await fetch(url, { headers })).json()) as {
            owner: string;
            circle: import('@gloss/core/social').Circle;
          };
        const { owner } = await get();
        const post = async (change: unknown, expected = 200) => {
          const r = await fetch(url, {
            headers,
            method: 'POST',
            body: JSON.stringify({ owner, change }),
          });
          assert.equal(r.status, expected);
          return (await r.json()) as { ok: boolean; reason?: string };
        };
        assert.ok((await post({ action: 'join', handle: name })).ok);
        return { get, post, owner, headers };
      }
      const a = await member('reader_a'),
        b = await member('reader_b'),
        c = await member('reader_c');
      assert.ok((await a.post({ action: 'invite', handle: 'reader_b' })).ok);
      const pending = (await b.get()).circle.requests.items[0];
      assert.equal(pending.handle, 'reader_a');
      const id = pending.id;
      assert.equal((await a.post({ action: 'accept', id })).ok, false);
      assert.equal((await a.post({ action: 'nudge', id })).ok, false);
      assert.ok((await b.post({ action: 'accept', id })).ok);
      const card = { period: 'today', through: '2026-12-29', reviews: 3, recalled: 2, xp: 15 };
      await a.post({ action: 'share', id, card: { ...card, word: 'private' } }, 400);
      assert.ok((await a.post({ action: 'share', id, card })).ok);
      assert.equal((await c.post({ action: 'share', id, card })).ok, false);
      const received = (await b.get()).circle;
      assert.deepEqual(received.cards.items[0].card, card);
      const limited = { ...card, partialRecall: true };
      assert.ok((await a.post({ action: 'share', id, card: limited })).ok);
      assert.deepEqual(
        (await b.get()).circle.cards.items.map((row) => row.card),
        [limited],
      );
      assert.doesNotMatch(JSON.stringify(received), /example.test|@|social-reader/);
      assert.deepEqual((await c.get()).circle.cards.items, []);
      await b.post({ action: 'withdraw', id: received.cards.items[0].id });
      assert.equal((await a.get()).circle.cards.items.length, 1);
      await a.post({ action: 'withdraw', id: received.cards.items[0].id });
      assert.equal((await b.get()).circle.cards.items.length, 0);
      await b.post({ action: 'nudges', enabled: false });
      assert.equal((await a.get()).circle.friends[0].nudges, false);
      assert.equal((await a.post({ action: 'nudge', id })).ok, false);
      await b.post({ action: 'nudges', enabled: true });
      assert.ok((await a.post({ action: 'nudge', id })).ok);
      assert.equal((await a.post({ action: 'nudge', id })).reason, 'daily');
      await b.post({ action: 'block', id });
      const blocked = (await b.get()).circle.blocked.items[0];
      assert.equal(blocked.handle, 'reader_a');
      assert.deepEqual((await a.get()).circle.blocked.items, []);
      await a.post({ action: 'unblock', id: blocked.id });
      assert.equal((await a.post({ action: 'invite', handle: 'reader_b' })).ok, false);
      assert.equal((await b.post({ action: 'invite', handle: 'reader_a' })).ok, false);
      await b.post({ action: 'unblock', id: blocked.id });
      assert.ok((await a.post({ action: 'invite', handle: 'reader_b' })).ok);
      const renewed = (await b.get()).circle.requests.items[0];
      await b.post({ action: 'remove', id: renewed.id });
      assert.deepEqual((await a.get()).circle.cards.items, []);
      assert.equal((await a.post({ action: 'nudge', id })).ok, false);
      await b.post({ action: 'requests', enabled: false });
      assert.equal((await a.post({ action: 'invite', handle: 'reader_b' })).ok, false);
      const devices = fixture.base + '/v1/devices';
      const request = (body?: unknown) =>
        fetch(devices, {
          headers: a.headers,
          ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
        });
      const list = (await (await request()).json()) as {
        devices: import('@gloss/core/social').Device[];
      };
      assert.equal(list.devices.length, 1);
      assert.ok(list.devices[0].current);
      assert.equal(
        (await request({ action: 'delete', owner: b.owner, confirm: 'DELETE' })).status,
        409,
      );
      assert.equal(
        (await request({ action: 'delete', owner: a.owner, confirm: 'DELETE' })).status,
        200,
      );
      assert.equal((await request()).status, 401);
      assert.equal(await store.getUserById(a.owner), null);
      assert.ok(await store.getUserById(b.owner));
    } finally {
      await fixture.close();
    }
  });

  it('pages large inboxes independently of contacts, keeping ties and nudge limits intact', async () => {
    const user = await store.upsertGoogleUser('busy-inbox', 'inbox@example.test');
    const adminPool = new Pool({ ...db, user: admin });
    try {
      // Give every request and card the same timestamp to exercise the cursor tie breaker.
      await adminPool.query("INSERT INTO friend_profiles(user_id,handle) VALUES ($1,'inbox')", [
        user.id,
      ]);
      await adminPool.query(`
        WITH peers AS (
          INSERT INTO users(google_sub,email)
          SELECT 'friend_'||i, 'friend_'||i||'@example.test' FROM generate_series(1,131) i
          RETURNING id,google_sub
        )
        INSERT INTO friend_profiles(user_id,handle) SELECT id,google_sub FROM peers`);
      await adminPool.query(
        `
        WITH links AS (
          INSERT INTO friendships(sender,recipient,accepted_at)
          SELECT user_id,$1,CASE WHEN substring(handle,8)::int <= 100 THEN now() END
          FROM friend_profiles WHERE handle LIKE 'friend_%'
          RETURNING id,accepted_at
        )
        INSERT INTO friend_cards(friendship_id,author,slot,payload)
        SELECT id,$1,'nudge','{"period":"nudge"}'::jsonb FROM links WHERE accepted_at IS NOT NULL`,
        [user.id],
      );
    } finally {
      await adminPool.end();
    }
    const circle = await store.account(user.id, (q) => q.circle());
    assert.equal(circle.friends.length, 100);
    assert.ok(circle.friends.every((friend) => friend.lastNudge));
    assert.equal(circle.requests.items.length, 12);
    assert.equal(circle.cards.items.length, 12);
    const overflow = await store.account(user.id, (q) =>
      q.change({ action: 'accept', id: circle.requests.items[0].id }),
    );
    assert.deepEqual(overflow, { ok: false, reason: 'full' });
    const outsider = await store.upsertGoogleUser('no-friends', 'other@example.test');
    for (const [list, count] of [
      ['requests', 31],
      ['cards', 100],
    ] as const) {
      const ids = new Set(circle[list].items.map((row) => row.id));
      let next = circle[list].next;
      assert.ok(next);
      const hidden = await store.account(outsider.id, (q) => q.more(list, circle[list].next!));
      assert.deepEqual(hidden.items, []);
      while (next) {
        const before: string = next;
        const page = await store.account(user.id, (q) => q.more(list, before));
        assert.ok(page.items.length <= 12);
        for (const row of page.items) {
          assert.equal(ids.has(row.id), false);
          ids.add(row.id);
        }
        next = page.next;
      }
      assert.equal(ids.size, count);
    }
    for (const contact of circle.requests.items)
      assert.ok(
        (await store.account(user.id, (q) => q.change({ action: 'block', id: contact.id }))).ok,
      );
    const remaining = await store.account(user.id, (q) => q.circle());
    await store.account(user.id, (q) =>
      q.change({ action: 'block', id: remaining.requests.items[0].id }),
    );
    const blocked = await store.account(user.id, (q) => q.circle());
    assert.equal(blocked.blocked.items.length, 12);
    const last = await store.account(user.id, (q) => q.more('blocked', blocked.blocked.next!));
    assert.equal(last.items.length, 1);
  });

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
        'friend_profiles',
        'friendships',
        'friend_cards',
        'friend_blocks',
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
