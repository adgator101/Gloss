import { randomUUID } from 'node:crypto';
import { and, eq, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { InvitePreview, SocialAction, SocialResult } from '@gloss/core/social';
import { blocks, connections, invites, profiles, users } from './schema.ts';

export type AddressKey = (email: string) => string;
export const visibleName = sql<string>`coalesce(${profiles.name},${profiles.handle},'Gloss reader')`;
const unavailable = { ok: false, reason: 'unavailable' } as const;
const ok = { ok: true } as const;

export function friendInvites(db: NodePgDatabase, owner: string, full: () => Promise<boolean>) {
  const mine = eq(profiles.owner, owner);
  const owned = eq(invites.owner, owner);

  async function lock(...accounts: string[]) {
    for (const id of accounts.sort())
      await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
  }

  async function ensure(name?: string) {
    const create = db.insert(profiles).values({ owner, name });
    if (name) await create.onConflictDoUpdate({ target: profiles.owner, set: { name } });
    else await create.onConflictDoNothing();
  }

  async function forgetAddress() {
    await db.delete(invites).where(and(owned, eq(invites.kind, 'email')));
  }

  async function configure(
    input: Extract<SocialAction, { action: 'link' | 'discovery' | 'name' | 'requests' | 'nudges' }>,
    address?: AddressKey,
  ): Promise<SocialResult> {
    await lock(owner);
    if (input.action === 'requests' || input.action === 'nudges') {
      await ensure();
      const settings =
        input.action === 'requests' ? { accepts: input.enabled } : { nudges: input.enabled };
      await db.update(profiles).set(settings).where(mine);
      return ok;
    }
    if (input.action === 'discovery' && !input.enabled) {
      await forgetAddress();
      return ok;
    }
    if (input.action === 'name') {
      const result = await db
        .update(profiles)
        .set({ name: input.name })
        .where(mine)
        .returning({ id: profiles.owner });
      return result.length ? ok : unavailable;
    }
    const [profile] = await db.select({ accepts: profiles.accepts }).from(profiles).where(mine);
    if (profile && !profile.accepts) return unavailable;
    if (input.action === 'discovery') {
      if (!address) return unavailable;
      // The verified account, never the submitted search address, opts in.
      const [user] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, owner))
        .for('share');
      if (!user) return unavailable;
      await ensure(input.name);
      const key = address(user.email);
      await db
        .insert(invites)
        .values({ owner, kind: 'email', key })
        .onConflictDoUpdate({ target: [invites.owner, invites.kind], set: { key } });
      return ok;
    }

    await ensure(input.name);
    const link = and(owned, eq(invites.kind, 'link'));
    if (!input.replace) {
      const [active] = await db.select({ key: invites.key }).from(invites).where(link);
      if (active) return { ok: true, token: active.key };
    } else {
      await db.update(profiles).set({ handle: null }).where(mine);
    }
    const token = randomUUID();
    await db
      .insert(invites)
      .values({ owner, kind: 'link', key: token })
      .onConflictDoUpdate({ target: [invites.owner, invites.kind], set: { key: token } });
    return { ok: true, token };
  }

  async function target(key: string) {
    if (key.length <= 24) {
      await db.execute(sql`select set_config('app.friend_handle',${key},true)`);
      return (
        await db
          .select({ id: profiles.owner, name: visibleName })
          .from(profiles)
          .where(and(eq(profiles.handle, key), eq(profiles.accepts, true)))
      )[0];
    }
    await db.execute(sql`select set_config('app.invite_key',${key},true)`);
    return (
      await db
        .select({ id: profiles.owner, name: visibleName })
        .from(invites)
        .innerJoin(profiles, eq(invites.owner, profiles.owner))
        .where(and(eq(invites.key, key), eq(profiles.accepts, true)))
    )[0];
  }

  async function invite(
    input: Extract<SocialAction, { action: 'preview' | 'invite' | 'email' }>,
    address?: AddressKey,
  ): Promise<SocialResult> {
    const key = input.action === 'email' ? address?.(input.email) : input.key;
    if (!key) return unavailable;
    const peer = await target(key);
    if (!peer) return unavailable;
    if (peer.id === owner)
      return input.action === 'preview'
        ? { ok: true, invitation: { name: peer.name, status: 'self' } }
        : { ok: false, reason: 'self' };
    if (input.action !== 'preview') {
      await lock(owner, peer.id);
      // A concurrent reset or a request pause invalidates the initial lookup.
      if ((await target(key))?.id !== peer.id) return unavailable;
    }
    await db.execute(sql`select set_config('app.friend_target',${peer.id},true)`);
    const [blocked] = await db
      .select({ id: blocks.id })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.owner, owner), eq(blocks.blocked, peer.id)),
          and(eq(blocks.owner, peer.id), eq(blocks.blocked, owner)),
        ),
      );
    if (blocked) return unavailable;
    const [current] = await db
      .select()
      .from(connections)
      .where(
        or(
          and(eq(connections.sender, owner), eq(connections.recipient, peer.id)),
          and(eq(connections.sender, peer.id), eq(connections.recipient, owner)),
        ),
      );
    const status: InvitePreview['status'] = !current
      ? 'available'
      : current.accepted
        ? 'friends'
        : current.sender === owner
          ? 'outgoing'
          : 'incoming';
    if (input.action === 'preview')
      return { ok: true, invitation: { status, name: peer.name, connection: current?.id } };
    if (status !== 'available')
      return { ok: false, reason: status === 'outgoing' ? 'pending' : status };
    if (await full()) return { ok: false, reason: 'full' };
    await ensure(input.name);
    const inserted = await db
      .insert(connections)
      .values({ sender: owner, recipient: peer.id })
      .onConflictDoNothing()
      .returning({ id: connections.id });
    return inserted.length ? ok : unavailable;
  }
  return { configure, invite, lock, forgetAddress };
}
