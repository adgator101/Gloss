import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import type { Circle, Device, FriendUpdate, SocialAction, SocialResult } from '@gloss/core/social';
import { cards, connections, profiles, sessions, users } from './schema.ts';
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
  async function updates(): Promise<FriendUpdate | undefined> {
    const [request] = await db
      .select({ id: connections.id })
      .from(connections)
      .where(and(eq(connections.recipient, owner), isNull(connections.accepted)))
      .orderBy(desc(connections.created))
      .limit(1);
    if (request) return { type: 'request', id: request.id };
    const [recent] = await db
      .select({ id: cards.id, slot: cards.slot, created: cards.created })
      .from(connections)
      .innerJoin(cards, eq(cards.friendship, connections.id))
      .where(
        and(
          involved,
          isNotNull(connections.accepted),
          ne(cards.author, owner),
          gt(cards.created, sql`now()-interval '24 hours'`),
        ),
      )
      .orderBy(desc(cards.created))
      .limit(1);
    if (recent)
      return {
        id: recent.id + recent.created.getTime(),
        type: recent.slot === 'nudge' ? 'nudge' : 'card',
      };
  }

  async function circle(): Promise<Circle> {
    const [profile] = await db
      .select({ handle: profiles.handle, accepts: profiles.accepts })
      .from(profiles)
      .where(eq(profiles.owner, owner));
    if (!profile) return { profile: null, friends: [], cards: [] };
    const rows = await db
      .select({
        id: connections.id,
        handle: profiles.handle,
        sender: connections.sender,
        accepted: connections.accepted,
      })
      .from(connections)
      .innerJoin(
        profiles,
        eq(
          profiles.owner,
          sql`case when ${connections.sender}=${owner} then ${connections.recipient} else ${connections.sender} end`,
        ),
      )
      .where(involved)
      .orderBy(isNull(connections.accepted), desc(connections.created))
      .limit(100);
    const friends: Circle['friends'] = rows.map((r) => ({
      id: r.id,
      handle: r.handle,
      status: r.accepted ? 'friends' : r.sender === owner ? 'outgoing' : 'incoming',
    }));
    const ids = rows.filter((r) => r.accepted).map((r) => r.id);
    const entries = ids.length
      ? await db
          .select()
          .from(cards)
          .where(inArray(cards.friendship, ids))
          .orderBy(desc(cards.created))
          .limit(1000)
      : [];
    return {
      profile,
      friends,
      cards: entries.map((r) => ({
        id: r.id,
        friendship: r.friendship,
        mine: r.author === owner,
        card: r.payload,
        sent: r.created.toISOString(),
      })),
    };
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
    if (input.action === 'requests') {
      await db.update(profiles).set({ accepts: input.enabled }).where(eq(profiles.owner, owner));
      return ok;
    }
    if (input.action === 'invite') {
      await db.execute(sql`select set_config('app.friend_handle',${input.handle},true)`);
      const [peer] = await db.select().from(profiles).where(eq(profiles.handle, input.handle));
      if (!peer?.accepts || peer.owner === owner) return unavailable;
      const ids = [owner, peer.owner].sort();
      for (const id of ids)
        await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
      const [own] = await db.select().from(profiles).where(eq(profiles.owner, owner));
      if (!own) return unavailable;
      const links = await db
        .select({ id: connections.id })
        .from(connections)
        .where(involved)
        .limit(100);
      if (links.length >= 100) return { ok: false, reason: 'full' };
      const inserted = await db
        .insert(connections)
        .values({ sender: owner, recipient: peer.owner })
        .onConflictDoNothing()
        .returning({ id: connections.id });
      return inserted.length ? ok : unavailable;
    }
    if (input.action === 'withdraw') {
      await db
        .delete(cards)
        .where(and(eq(cards.author, owner), eq(cards.id, input.id), ne(cards.slot, 'nudge')));
      return ok;
    }
    const match = and(eq(connections.id, input.id), involved);
    if (input.action === 'remove') {
      await db.delete(connections).where(match);
      return ok;
    }
    if (input.action === 'accept') {
      await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${owner}, 0))`);
      const existing = await db
        .select({ id: connections.id })
        .from(connections)
        .where(and(involved, or(isNotNull(connections.accepted), eq(connections.sender, owner))))
        .limit(100);
      if (existing.length >= 100) return { ok: false, reason: 'full' };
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
  return { devices, revoke, erase, circle, change, updates };
}
export type AccountQueries = ReturnType<typeof scopedAccount>;
