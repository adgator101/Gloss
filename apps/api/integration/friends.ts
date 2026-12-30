import assert from 'node:assert/strict';
import { it } from 'node:test';
import { Pool, type PoolConfig } from 'pg';
import { startFixture } from '../tests/suite.ts';
import type { PostgresApiStore } from '../src/store.ts';

async function member(fixture: Awaited<ReturnType<typeof startFixture>>, name: string) {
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
    return (await r.json()) as {
      ok: boolean;
      reason?: string;
      token?: string;
      invitation?: import('@gloss/core/social').InvitePreview;
    };
  };
  const start = await get();
  assert.equal(start.circle.profile.name, null);
  assert.equal(start.circle.profile.discoverable, false);
  const link = await post({ action: 'link', name });
  assert.ok(link.token);
  return { get, post, owner, headers, key: link.token };
}
export function testFriends(store: PostgresApiStore, admin: PoolConfig) {
  it('binds links to accounts, preserves old links until reset and handles duplicate requests', async () => {
    const fixture = await startFixture(store);
    const adminPool = new Pool(admin);
    try {
      const a = await member(fixture, 'sender');
      const b = await member(fixture, 'recipient');
      const preview = { action: 'preview', key: b.key };
      const initial = await a.post(preview);
      assert.deepEqual(initial.invitation, { name: 'recipient', status: 'available' });
      assert.equal((await b.post(preview)).invitation?.status, 'self');
      assert.ok(!(await b.post({ action: 'invite', key: b.key, name: 'recipient' })).ok);
      await a.post({ action: 'link', name: 'leak@example.test' }, 400);
      await a.post({ action: 'link', name: 'a\nline' }, 400);
      await a.post({ action: 'preview', key: 'https://outside.test/#invite=sender' }, 400);
      await adminPool.query('UPDATE friend_profiles SET handle=$1 WHERE user_id=$2', [
        'former',
        b.owner,
      ]);
      assert.ok((await a.post({ action: 'preview', key: 'former' })).ok);
      assert.equal((await b.post({ action: 'link', name: 'Marigold' })).token, b.key);
      const reset = await b.post({ action: 'link', replace: true, name: 'Marigold' });
      assert.ok(reset.token && reset.token !== b.key);
      assert.deepEqual(await a.post(preview), { ok: false, reason: 'unavailable' });
      assert.ok(!(await a.post({ action: 'preview', key: 'former' })).ok);
      const request = { action: 'invite', name: 'Juniper', key: reset.token };
      const requests = await Promise.all([a.post(request), a.post(request)]);
      assert.equal(requests.filter((r) => r.ok).length, 1);
      assert.ok(requests.some((r) => r.reason === 'pending'));
      assert.equal((await a.post({ ...preview, key: reset.token })).invitation?.status, 'outgoing');
      const incoming = (await b.post({ ...preview, key: a.key })).invitation;
      assert.equal(incoming?.status, 'incoming');
      assert.equal(incoming?.name, 'Juniper');
      assert.equal(
        (await b.post({ action: 'invite', name: 'Marigold', key: a.key })).reason,
        'incoming',
      );
      assert.ok((await b.post({ action: 'accept', id: incoming?.connection })).ok);
      assert.equal((await a.post({ ...preview, key: reset.token })).invitation?.status, 'friends');
      await b.post({ action: 'name', name: 'Mira' });
      const friend = (await a.get()).circle.friends[0];
      assert.equal(friend.name, 'Mira');
      assert.ok(!JSON.stringify(friend).includes(reset.token));
      await a.post({ action: 'block', id: friend.id });
      assert.equal((await b.post({ action: 'preview', key: a.key })).ok, false);
      assert.equal((await a.post({ ...preview, key: reset.token })).ok, false);
    } finally {
      await adminPool.end();
      await fixture.close();
    }
  });

  it('requires opt-in for exact email and never publishes email, digest or invitation link', async () => {
    const fixture = await startFixture(store);
    const adminPool = new Pool(admin);
    try {
      const a = await member(fixture, 'autumn');
      const b = await member(fixture, 'spring');
      const send = { action: 'email', name: 'Autumn', email: 'Spring@EXAMPLE.TEST' };
      const unknown = await a.post({ ...send, email: 'nobody@example.test' });
      assert.equal(unknown.ok, false);
      assert.deepEqual(await a.post(send), unknown);
      await b.post({ action: 'discovery', name: 'Spring', enabled: true, email: send.email }, 400);
      await b.post({ action: 'discovery', name: 'Spring', enabled: true });
      assert.ok((await b.get()).circle.profile.discoverable);
      const result = await adminPool.query(
        "SELECT lookup_key FROM friend_invites WHERE owner_id=$1 AND kind='email'",
        [b.owner],
      );
      assert.match(result.rows[0].lookup_key, /^[a-f0-9]{64}$/);
      await a.post({ ...send, email: 'spring' }, 400);
      assert.ok((await a.post(send)).ok);
      const circle = (await a.get()).circle;
      assert.equal(circle.friends[0].name, 'Spring');
      assert.doesNotMatch(JSON.stringify(circle), /example.test|@/);
      for (const privateValue of [b.key, b.owner, result.rows[0].lookup_key])
        assert.ok(!JSON.stringify(circle).includes(privateValue));
      const id = circle.friends[0].id;
      await b.post({ action: 'block', id });
      assert.deepEqual(await a.post(send), unknown);
      await b.post({ action: 'unblock', id: (await b.get()).circle.blocked.items[0].id });
      await b.post({ action: 'requests', enabled: false });
      assert.deepEqual(await a.post(send), unknown);
      await b.post({ action: 'requests', enabled: true });
      await b.post({ action: 'discovery', name: 'Spring', enabled: false });
      assert.deepEqual(await a.post(send), unknown);
      await b.post({ action: 'discovery', name: 'Spring', enabled: true });
      await store.upsertGoogleUser('social-spring', 'different@example.test');
      assert.equal((await b.get()).circle.profile.discoverable, false);
      assert.deepEqual(await a.post(send), unknown);
      assert.deepEqual(await a.post({ ...send, email: 'different@example.test' }), unknown);
    } finally {
      await adminPool.end();
      await fixture.close();
    }
  });

  it('requires mutual acceptance, scopes shared cards, limits nudges and cascades removal', async () => {
    const fixture = await startFixture(store);
    try {
      const a = await member(fixture, 'reader_a'),
        b = await member(fixture, 'reader_b'),
        c = await member(fixture, 'reader_c');
      assert.ok((await a.post({ action: 'invite', key: b.key, name: 'reader_a' })).ok);
      const pending = (await b.get()).circle.requests.items[0];
      assert.equal(pending.name, 'reader_a');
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
      assert.equal(blocked.name, 'reader_a');
      assert.deepEqual((await a.get()).circle.blocked.items, []);
      await a.post({ action: 'unblock', id: blocked.id });
      assert.equal((await a.post({ action: 'invite', key: b.key, name: 'reader_a' })).ok, false);
      assert.equal((await b.post({ action: 'invite', key: a.key, name: 'reader_b' })).ok, false);
      await b.post({ action: 'unblock', id: blocked.id });
      assert.ok((await a.post({ action: 'invite', key: b.key, name: 'reader_a' })).ok);
      const renewed = (await b.get()).circle.requests.items[0];
      await b.post({ action: 'remove', id: renewed.id });
      assert.deepEqual((await a.get()).circle.cards.items, []);
      assert.equal((await a.post({ action: 'nudge', id })).ok, false);
      await b.post({ action: 'requests', enabled: false });
      assert.equal((await a.post({ action: 'invite', key: b.key, name: 'reader_a' })).ok, false);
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
    const adminPool = new Pool(admin);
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
}
