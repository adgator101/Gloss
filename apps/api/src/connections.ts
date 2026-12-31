import { and, desc, eq, gt, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import type { Device, SocialAction, SocialResult } from '@gloss/core/social';
import { friendInvites, type AddressKey } from './friendInvites.ts';
import { friendLists } from './friendLists.ts';
import { blocks, cards, connections, profiles, sessions, users } from './schema.ts';
import type { SqlClient } from './store.ts';

// Serialize session issuance and revocation before either reads active sessions.
// A separate statement after acquiring this lock sees the latest committed rows.
export async function lockSessionOwner(client: SqlClient, owner: string) {
  await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner]);
}

// Created only within the existing tenant transaction. No pool-level queries
// here: all ORM operations must use the connection carrying that tenant scope.
export function scopedAccount(client: SqlClient, owner: string) {
  const db = drizzle(client as PoolClient);
  const involved = or(eq(connections.sender, owner), eq(connections.recipient, owner));
  const mine = eq(sessions.owner, owner);

  async function devices(
    current: string,
    before?: string,
  ): Promise<{ devices: Device[]; next?: string }> {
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
          sql`${sessions.kind} <> 'pair'`,
          // Keep PostgreSQL timestamp precision even if the cursor session was revoked.
          before
            ? sql`(${sessions.created},${sessions.id}) < (
            SELECT created_at,id FROM sessions WHERE user_id=${owner} AND id=${before}
          )`
            : undefined,
        ),
      )
      .orderBy(desc(sessions.created), desc(sessions.id))
      .limit(26);
    const devices = rows.slice(0, 25).map((r) => ({
      ...r,
      current: r.id === current,
      created: r.created.toISOString(),
      expires: r.expires.toISOString(),
    }));
    return { devices, next: rows.length > 25 ? devices.at(-1)?.id : undefined };
  }
  async function revoke(filter: { only: string } | { except: string } | { all: true }) {
    await lockSessionOwner(client, owner);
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
  const { circle, updates, more, full, sharedName } = friendLists(db, owner);

  const { configure, invite, lock, forgetAddress } = friendInvites(db, owner, full);
  async function change(input: SocialAction, address?: AddressKey): Promise<SocialResult> {
    const ok = { ok: true } as const;
    const unavailable = { ok: false, reason: 'unavailable' } as const;
    switch (input.action) {
      case 'link':
      case 'name':
      case 'discovery':
      case 'requests':
      case 'nudges':
        return configure(input, address);
      case 'preview':
      case 'invite':
      case 'email':
        return invite(input, address);
    }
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
      await lock(owner, peer);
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
      await lock(owner);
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
  return { devices, revoke, erase, circle, change, updates, more, sharedName, forgetAddress };
}
export type AccountQueries = ReturnType<typeof scopedAccount>;
