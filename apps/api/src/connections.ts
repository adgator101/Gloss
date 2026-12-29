import { and, desc, eq, gt, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import type { Device, SocialAction, SocialResult } from '@gloss/core/social';
import { friendLists } from './friendLists.ts';
import { blocks, cards, connections, profiles, sessions, users } from './schema.ts';
import type { SqlClient } from './store.ts';

// Created only within the existing tenant transaction. No pool-level queries
// here: all ORM operations must use the connection carrying that tenant scope.
export function scopedAccount(client: SqlClient, owner: string) {
  const db = drizzle(client as PoolClient);
  const involved = or(eq(connections.sender, owner), eq(connections.recipient, owner));
  const mine = eq(sessions.owner, owner);

  async function devices(current: string): Promise<Device[]> {
    const rows = await db
      .select({
        id: sessions.id,
        created: sessions.created,
        expires: sessions.expires,
        kind: sessions.kind,
      })
      .from(sessions)
      .where(
        and(
          mine,
          isNull(sessions.revoked),
          gt(sessions.expires, sql`now()`),
          ne(sessions.kind, 'pair'),
        ),
      )
      .orderBy(desc(sessions.created))
      .limit(100);
    return rows.map((r) => ({
      ...r,
      current: r.id === current,
      created: r.created.toISOString(),
      expires: r.expires.toISOString(),
    }));
  }
  async function revoke(filter: { only: string } | { except: string } | { all: true }) {
    await db
      .update(sessions)
      .set({ revoked: sql`now()` })
      .where(
        and(
          mine,
          isNull(sessions.revoked),
          'only' in filter
            ? eq(sessions.id, filter.only)
            : 'except' in filter
              ? ne(sessions.id, filter.except)
              : undefined,
        ),
      );
  }
  async function erase() {
    await db.delete(users).where(eq(users.id, owner));
  }
  const { circle, updates, more, full } = friendLists(db, owner);

  async function lockPair(peer: string) {
    for (const id of [owner, peer].sort())
      await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
  }

  async function invite(handle: string): Promise<SocialResult> {
    const unavailable = { ok: false, reason: 'unavailable' } as const;
    await db.execute(sql`select set_config('app.friend_handle',${handle},true)`);
    const [peer] = await db
      .select({ id: profiles.owner })
      .from(profiles)
      .where(eq(profiles.handle, handle));
    if (!peer || peer.id === owner) return unavailable;
    await lockPair(peer.id);
    await db.execute(sql`select set_config('app.friend_target',${peer.id},true)`);
    const members = await db
      .select({ id: profiles.owner })
      .from(profiles)
      .where(
        or(eq(profiles.owner, owner), and(eq(profiles.owner, peer.id), eq(profiles.accepts, true))),
      );
    if (members.length !== 2) return unavailable;
    const [block] = await db
      .select({ id: blocks.id })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.owner, owner), eq(blocks.blocked, peer.id)),
          and(eq(blocks.owner, peer.id), eq(blocks.blocked, owner)),
        ),
      );
    if (block) return unavailable;
    if (await full()) return { ok: false, reason: 'full' };
    const inserted = await db
      .insert(connections)
      .values({ sender: owner, recipient: peer.id })
      .onConflictDoNothing()
      .returning({ id: connections.id });
    return inserted.length ? { ok: true } : unavailable;
  }

  async function change(input: SocialAction): Promise<SocialResult> {
    const ok = { ok: true } as const;
    const unavailable = { ok: false, reason: 'unavailable' } as const;
    if (input.action === 'join') {
      const created = await db
        .insert(profiles)
        .values({ owner, handle: input.handle })
        .onConflictDoNothing()
        .returning({ id: profiles.owner });
      return created.length ? ok : { ok: false, reason: 'taken' };
    }
    if (input.action === 'requests' || input.action === 'nudges') {
      const settings =
        input.action === 'requests' ? { accepts: input.enabled } : { nudges: input.enabled };
      const updated = await db
        .update(profiles)
        .set(settings)
        .where(eq(profiles.owner, owner))
        .returning({ id: profiles.owner });
      return updated.length ? ok : unavailable;
    }
    if (input.action === 'invite') return invite(input.handle);
    if (input.action === 'unblock') {
      await db.delete(blocks).where(and(eq(blocks.owner, owner), eq(blocks.id, input.id)));
      return ok;
    }
    if (input.action === 'withdraw') {
      await db
        .delete(cards)
        .where(and(eq(cards.author, owner), eq(cards.id, input.id), ne(cards.slot, 'nudge')));
      return ok;
    }
    const match = and(eq(connections.id, input.id), involved);
    if (input.action === 'block') {
      const [contact] = await db.select().from(connections).where(match);
      if (!contact) return unavailable;
      const peer = contact.sender === owner ? contact.recipient : contact.sender;
      await lockPair(peer);
      const [current] = await db.select({ id: connections.id }).from(connections).where(match);
      if (!current) return unavailable;
      await db.insert(blocks).values({ owner, blocked: peer });
      await db.delete(connections).where(match);
      return ok;
    }
    if (input.action === 'remove') {
      await db.delete(connections).where(match);
      return ok;
    }
    if (input.action === 'accept') {
      await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${owner}, 0))`);
      if (await full()) return { ok: false, reason: 'full' };
      const accepted = await db
        .update(connections)
        .set({ accepted: sql`now()` })
        .where(and(match, eq(connections.recipient, owner), isNull(connections.accepted)))
        .returning({ id: connections.id });
      return accepted.length ? ok : unavailable;
    }
    const [friend] = await db
      .select()
      .from(connections)
      .where(and(match, isNotNull(connections.accepted)));
    if (!friend) return unavailable;
    if (input.action === 'nudge') {
      const peer = friend.sender === owner ? friend.recipient : friend.sender;
      const [recipient] = await db
        .select({ nudges: profiles.nudges })
        .from(profiles)
        .where(eq(profiles.owner, peer));
      if (!recipient?.nudges) return unavailable;
    }
    const payload = input.action === 'share' ? input.card : { period: 'nudge' as const };
    const sent = await db
      .insert(cards)
      .values({ friendship: friend.id, author: owner, slot: payload.period, payload })
      .onConflictDoUpdate({
        target: [cards.friendship, cards.author, cards.slot],
        set: { payload, created: sql`now()` },
        setWhere:
          input.action === 'nudge'
            ? sql`${cards.created} <= now() - interval '24 hours'`
            : undefined,
      })
      .returning({ id: cards.id });
    return sent.length ? ok : { ok: false, reason: 'daily' };
  }
  return { devices, revoke, erase, circle, change, updates, more };
}
export type AccountQueries = ReturnType<typeof scopedAccount>;
