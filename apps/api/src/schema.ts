import { boolean, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { SharedCard } from '@gloss/core/social';

const stamp = (name: string) => timestamp(name, { withTimezone: true });
export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  subject: text('google_sub').notNull().unique(),
});
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey(),
  owner: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  created: stamp('created_at').notNull(),
  expires: stamp('expires_at').notNull(),
  revoked: stamp('revoked_at'),
  kind: text('kind').notNull(),
});
export const profiles = pgTable('friend_profiles', {
  owner: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  handle: text('handle').unique(),
  name: text('display_name'),
  accepts: boolean('accepts_requests').notNull().default(true),
  nudges: boolean('accepts_nudges').notNull().default(true),
});
export const invites = pgTable(
  'friend_invites',
  {
    owner: uuid('owner_id')
      .notNull()
      .references(() => profiles.owner, { onDelete: 'cascade' }),
    kind: text('kind').$type<'link' | 'email'>().notNull(),
    key: text('lookup_key').notNull().unique(),
  },
  (table) => [primaryKey({ columns: [table.owner, table.kind] })],
);
export const connections = pgTable('friendships', {
  id: uuid('id').primaryKey().defaultRandom(),
  sender: uuid('sender')
    .notNull()
    .references(() => profiles.owner, { onDelete: 'cascade' }),
  recipient: uuid('recipient')
    .notNull()
    .references(() => profiles.owner, { onDelete: 'cascade' }),
  accepted: stamp('accepted_at'),
  created: stamp('created_at').notNull().defaultNow(),
});
export const cards = pgTable('friend_cards', {
  id: uuid('id').primaryKey().defaultRandom(),
  friendship: uuid('friendship_id')
    .notNull()
    .references(() => connections.id, { onDelete: 'cascade' }),
  author: uuid('author')
    .notNull()
    .references(() => profiles.owner, { onDelete: 'cascade' }),
  slot: text('slot').notNull(),
  payload: jsonb('payload').$type<SharedCard>().notNull(),
  created: stamp('created_at').notNull().defaultNow(),
});

export const blocks = pgTable('friend_blocks', {
  id: uuid('id').primaryKey().defaultRandom(),
  owner: uuid('owner_id')
    .notNull()
    .references(() => profiles.owner, { onDelete: 'cascade' }),
  blocked: uuid('blocked_id')
    .notNull()
    .references(() => profiles.owner, { onDelete: 'cascade' }),
  created: stamp('created_at').notNull().defaultNow(),
});
