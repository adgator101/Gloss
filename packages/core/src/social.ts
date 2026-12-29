import * as z from 'zod/mini';

export const periods = ['today', 'week', 'month', 'trophies'] as const;
export type Period = (typeof periods)[number];
const count = z.int().check(z.nonnegative(), z.maximum(99999999));
const tier = z.int().check(z.nonnegative(), z.maximum(4));
export const poster = z.union([
  z.strictObject({
    period: z.enum(['today', 'week', 'month']),
    through: z.iso.date(),
    recalled: count,
    partialRecall: z.optional(z.literal(true)),
    reviews: count,
    xp: count,
  }),
  z.strictObject({ period: z.literal('trophies'), tiers: z.tuple([tier, tier, tier]) }),
]);
export type Poster = z.infer<typeof poster>;
export type SharedCard = Poster | { period: 'nudge' };
export const handlePattern = /^[a-z][a-z0-9_]{2,23}$/;
const handle = z.string().check(z.regex(handlePattern));
export const socialAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('join'), handle }),
  z.strictObject({ action: z.literal('requests'), enabled: z.boolean() }),
  z.strictObject({ action: z.literal('nudges'), enabled: z.boolean() }),
  z.strictObject({ action: z.literal('block'), id: z.uuid() }),
  z.strictObject({ action: z.literal('unblock'), id: z.uuid() }),
  z.strictObject({ action: z.literal('invite'), handle }),
  z.strictObject({ action: z.literal('accept'), id: z.uuid() }),
  z.strictObject({ action: z.literal('remove'), id: z.uuid() }),
  z.strictObject({ action: z.literal('nudge'), id: z.uuid() }),
  z.strictObject({ action: z.literal('share'), id: z.uuid(), card: poster }),
  z.strictObject({ action: z.literal('withdraw'), id: z.uuid() }),
]);
export type SocialAction = z.infer<typeof socialAction>;
export interface Contact {
  id: string;
  handle: string;
}
export interface Friend extends Contact {
  status: 'outgoing' | 'friends';
  nudges: boolean;
  lastNudge: string | null;
}
export interface Moment {
  id: string;
  friendship: string;
  mine: boolean;
  card: SharedCard;
  sent: string;
}
export type Page<T> = { items: T[]; next: string | null };
export const socialList = z.enum(['cards', 'requests', 'blocked']);
export type SocialList = z.infer<typeof socialList>;
export interface Circle {
  profile: { handle: string; accepts: boolean; nudges: boolean } | null;
  friends: Friend[];
  requests: Page<Contact>;
  blocked: Page<Contact>;
  cards: Page<Moment>;
}
export type SocialResult =
  | { ok: true }
  | { ok: false; reason: 'taken' | 'unavailable' | 'daily' | 'full' };
export type Device = {
  id: string;
  current: boolean;
  kind: string;
  created: string;
  expires: string;
};

export type FriendUpdate = { id: string; type: 'request' | 'nudge' | 'card' };
