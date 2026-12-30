import { and, desc, eq, gt, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Circle, Contact, FriendUpdate, Moment, Page, SocialList } from '@gloss/core/social';
import { blocks, cards, connections, profiles } from './schema.ts';

const pageSize = 12;
const circleLimit = 100;

function page<T extends { id: string }>(rows: T[]): Page<T> {
  const items = rows.slice(0, pageSize);
  return { items, next: rows.length > pageSize ? items[items.length - 1].id : null };
}

// Let PostgreSQL compare timestamps at full precision, including ties. The
// cursor is an opaque row ID and its lookup has the same RLS as the list.
function older(table: typeof cards | typeof blocks | typeof connections, before?: string) {
  return before
    ? sql`(${table.created},${table.id}) < (SELECT created_at,id FROM ${table} WHERE id=${before})`
    : undefined;
}

export function friendLists(db: NodePgDatabase, owner: string) {
  const involved = or(eq(connections.sender, owner), eq(connections.recipient, owner));
  const incoming = and(eq(connections.recipient, owner), isNull(connections.accepted));
  const peer = sql`case when ${connections.sender}=${owner} then ${connections.recipient} else ${connections.sender} end`;
  const active = and(involved, or(isNotNull(connections.accepted), eq(connections.sender, owner)));

  async function full() {
    const rows = await db
      .select({ id: connections.id })
      .from(connections)
      .where(active)
      .limit(circleLimit);
    return rows.length === circleLimit;
  }

  async function updates(): Promise<FriendUpdate | undefined> {
    const [request] = await db
      .select({ id: connections.id })
      .from(connections)
      .where(incoming)
      .orderBy(desc(connections.created), desc(connections.id))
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
      .orderBy(desc(cards.created), desc(cards.id))
      .limit(1);
    if (recent)
      return {
        id: recent.id + recent.created.getTime(),
        type: recent.slot === 'nudge' ? 'nudge' : 'card',
      };
  }

  async function requests(before?: string): Promise<Page<Contact>> {
    return page(
      await db
        .select({ id: connections.id, handle: profiles.handle })
        .from(connections)
        .innerJoin(profiles, eq(profiles.owner, connections.sender))
        .where(and(incoming, older(connections, before)))
        .orderBy(desc(connections.created), desc(connections.id))
        .limit(pageSize + 1),
    );
  }

  async function blocked(before?: string): Promise<Page<Contact>> {
    return page(
      await db
        .select({ id: blocks.id, handle: profiles.handle })
        .from(blocks)
        .innerJoin(profiles, eq(profiles.owner, blocks.blocked))
        .where(and(eq(blocks.owner, owner), older(blocks, before)))
        .orderBy(desc(blocks.created), desc(blocks.id))
        .limit(pageSize + 1),
    );
  }

  async function moments(before?: string): Promise<Page<Moment>> {
    const rows = await db
      .select({
        id: cards.id,
        friendship: cards.friendship,
        author: cards.author,
        card: cards.payload,
        created: cards.created,
      })
      .from(connections)
      .innerJoin(cards, eq(cards.friendship, connections.id))
      .where(and(involved, isNotNull(connections.accepted), older(cards, before)))
      .orderBy(desc(cards.created), desc(cards.id))
      .limit(pageSize + 1);
    return page(
      rows.map((r) => ({
        id: r.id,
        friendship: r.friendship,
        mine: r.author === owner,
        card: r.card,
        sent: r.created.toISOString(),
      })),
    );
  }

  async function more(view: SocialList, before: string) {
    return { cards: moments, requests, blocked }[view](before);
  }

  async function circle(): Promise<Circle> {
    const [profile] = await db
      .select({ handle: profiles.handle, accepts: profiles.accepts, nudges: profiles.nudges })
      .from(profiles)
      .where(eq(profiles.owner, owner));
    if (!profile)
      return { profile: null, friends: [], requests: page([]), blocked: page([]), cards: page([]) };
    const rows = await db
      .select({
        id: connections.id,
        handle: profiles.handle,
        accepted: connections.accepted,
        nudges: profiles.nudges,
        lastNudge: cards.created,
      })
      .from(connections)
      .innerJoin(profiles, eq(profiles.owner, peer))
      .leftJoin(
        cards,
        and(eq(cards.friendship, connections.id), eq(cards.author, owner), eq(cards.slot, 'nudge')),
      )
      .where(active)
      .orderBy(isNull(connections.accepted), profiles.handle)
      .limit(circleLimit);
    return {
      profile,
      friends: rows.map((r) => ({
        id: r.id,
        handle: r.handle,
        status: r.accepted ? 'friends' : 'outgoing',
        nudges: r.nudges,
        lastNudge: r.lastNudge?.toISOString() ?? null,
      })),
      requests: await requests(),
      blocked: await blocked(),
      cards: rows.some((r) => r.accepted) ? await moments() : page([]),
    };
  }
  return { updates, full, more, circle };
}
