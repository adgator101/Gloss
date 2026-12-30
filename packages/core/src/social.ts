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
// The second alternative keeps previously issued handle links valid.
export const inviteKey = z.union([z.uuidv4(), z.string().check(z.regex(/^[a-z][a-z0-9_]{2,23}$/))]);
const name = z.string().check(
  z.maxLength(40),
  z.regex(/^[^@\p{Cc}\p{Cf}]+$/u),
  z.refine((value) => value.trim() === value),
);
export function friendName(owner: string, display?: string) {
  const preferred = name.safeParse(display?.trim());
  if (preferred.success) return preferred.data;
  const colors = [
    'Amber',
    'Breezy',
    'Clever',
    'Dawn',
    'Emerald',
    'Gentle',
    'Indigo',
    'Jade',
    'Lucky',
    'Merry',
    'Quiet',
    'Ruby',
    'Silver',
    'Sunny',
    'Violet',
    'Wild',
  ];
  const animals = [
    'Bear',
    'Bee',
    'Crane',
    'Deer',
    'Dolphin',
    'Finch',
    'Fox',
    'Hare',
    'Koala',
    'Lynx',
    'Otter',
    'Owl',
    'Panda',
    'Robin',
    'Swan',
    'Turtle',
  ];
  const seed = parseInt(owner.slice(-2), 16) || 0;
  return colors[seed >> 4] + ' ' + animals[seed % 16];
}
export const socialAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('link'), name, replace: z.optional(z.literal(true)) }),
  z.strictObject({ action: z.literal('preview'), key: inviteKey }),
  z.strictObject({ action: z.literal('name'), name }),
  z.strictObject({ action: z.literal('discovery'), enabled: z.boolean(), name }),
  z.strictObject({ action: z.literal('email'), email: z.email().check(z.maxLength(254)), name }),
  z.strictObject({ action: z.literal('requests'), enabled: z.boolean() }),
  z.strictObject({ action: z.literal('nudges'), enabled: z.boolean() }),
  z.strictObject({ action: z.literal('block'), id: z.uuid() }),
  z.strictObject({ action: z.literal('unblock'), id: z.uuid() }),
  z.strictObject({ action: z.literal('invite'), key: inviteKey, name }),
  z.strictObject({ action: z.literal('accept'), id: z.uuid() }),
  z.strictObject({ action: z.literal('remove'), id: z.uuid() }),
  z.strictObject({ action: z.literal('nudge'), id: z.uuid() }),
  z.strictObject({ action: z.literal('share'), id: z.uuid(), card: poster }),
  z.strictObject({ action: z.literal('withdraw'), id: z.uuid() }),
]);
export type SocialAction = z.infer<typeof socialAction>;
export interface Contact {
  id: string;
  name: string;
}
export interface Friend extends Contact {
  since: string;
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
  profile: {
    name: string | null;
    accepts: boolean;
    nudges: boolean;
    token: string | null;
    canReset: boolean;
    discoverable: boolean;
    emailAvailable: boolean;
  };
  friends: Friend[];
  requests: Page<Contact>;
  blocked: Page<Contact>;
  cards: Page<Moment>;
}
export type InvitePreview = {
  name: string;
  status: 'available' | 'self' | 'friends' | 'incoming' | 'outgoing';
  connection?: string;
};
export type SocialResult =
  | { ok: true; token?: string; invitation?: InvitePreview }
  | {
      ok: false;
      reason: 'unavailable' | 'daily' | 'full' | 'self' | 'pending' | 'friends' | 'incoming';
    };
export type Device = {
  id: string;
  current: boolean;
  kind: string;
  created: string;
  expires: string;
};

export type FriendUpdate = { id: string; type: 'request' | 'nudge' | 'card' };
