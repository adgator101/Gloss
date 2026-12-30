import { recordLimits } from './libraryRecords.ts';
import * as z from 'zod/mini';
import { ACTIVITY_WINDOW, streakTargets } from './progress.ts';
import { isSafeHttpUrl } from './dictionary.ts';
import { practiceSchema } from './practiceLog.ts';
import { SYNC_SCHEMA_VERSION } from './syncMerge.ts';
import type { SyncPayload } from './wordType.ts';

const count = z.int().check(z.nonnegative());
const timestamp = z.int().check(z.nonnegative(), z.maximum(8_640_000_000_000_000));
const optionalText = (max = 64_000) => z.optional(z.string().check(z.maxLength(max)));
const safeUrl = z.optional(
  z.string().check(
    z.maxLength(2048),
    z.refine((value) => isSafeHttpUrl(value)),
  ),
);
const requiredText = (max = 64_000) => z.string().check(z.maxLength(max), z.regex(/\S/));

export const savedWordSchema = z.strictObject({
  word: requiredText(200),
  phonetic: z.nullable(z.string().check(z.maxLength(200))),
  partOfSpeech: z.string().check(z.maxLength(100)),
  definition: requiredText(16_000),
  savedAt: timestamp,
  updatedAt: z.optional(timestamp),
  deletedAt: z.optional(timestamp),
  contextSentence: optionalText(16_000),
  example: optionalText(16_000),
  sourceUrl: safeUrl,
  sourceTitle: optionalText(500),
  notes: optionalText(64_000),
  tags: z.optional(z.array(z.string().check(z.maxLength(64))).check(z.maxLength(50))),
  accent: z.optional(z.enum(['us', 'uk', 'au', 'other'])),
  audioUrl: safeUrl,
  srs: z.optional(
    z.strictObject({
      ease: z.number().check(z.positive(), z.maximum(10)),
      interval: z.number().check(z.nonnegative(), z.maximum(365_000)),
      repetitions: count,
      lapses: count,
      dueAt: timestamp,
      lastReviewedAt: z.optional(timestamp),
      status: z.enum(['new', 'learning', 'review', 'relearning', 'mastered']),
    }),
  ),
});

export const statsSchema = z
  .strictObject({
    totalLookups: count,
    totalReviews: count,
    correctReviews: count,
    streakDays: count,
    longestStreakDays: count,
    dailyGoal: z.int().check(z.positive(), z.maximum(10_000)),
    todayReviews: count,
    todayLookups: count,
    goalUpdatedAt: z.optional(timestamp),
    streakTarget: z.optional(
      z.strictObject({
        days: z.literal(streakTargets),
        updatedAt: timestamp,
      }),
    ),
    activity: z.optional(
      z
        .array(
          z.strictObject({
            day: z.iso.date(),
            reviews: count,
            correct: z.optional(count),
            xp: z.optional(count),
            ms: z.optional(count),
            lookups: z.optional(count),
            goal: z.optional(z.boolean()),
          }),
        )
        .check(z.maxLength(ACTIVITY_WINDOW)),
    ),
    xp: z.optional(count),
    muted: z.optional(z.boolean()),
    lastStudyDate: z.optional(z.iso.date()),
    lastLookupDate: z.optional(z.iso.date()),
    updatedAt: z.optional(timestamp),
  })
  .check(z.refine((stats) => stats.correctReviews <= stats.totalReviews));

const syncSchema = z.strictObject({
  displayName: optionalText(40),
  meta: z.strictObject({
    schemaVersion: z.literal(SYNC_SCHEMA_VERSION),
    deviceId: requiredText(200),
    lastModifiedAt: timestamp,
    lastSyncedAt: z.optional(timestamp),
    historyClearedAt: z.optional(timestamp),
    driveFileId: optionalText(256),
    revision: z.optional(count),
    strategy: z.enum(['lww', 'merge']),
  }),
  savedWords: z.array(savedWordSchema).check(z.maxLength(recordLimits.word)),
  stats: z.optional(statsSchema),
  practice: z.optional(practiceSchema),
  history: z.optional(
    z
      .array(
        z.strictObject({
          word: requiredText(200),
          lookedUpAt: timestamp,
          sourceUrl: safeUrl,
          sourceTitle: optionalText(500),
          partOfSpeech: optionalText(100),
          phonetic: z.optional(z.nullable(z.string().check(z.maxLength(200)))),
          count: z.optional(count),
        }),
      )
      .check(z.maxLength(recordLimits.history)),
  ),
  settings: z.optional(
    z.strictObject({
      showSelectionButton: z.boolean(),
      doubleClickMode: z.enum(['off', 'alt', 'always']),
      subtitleModeEnabled: z.boolean(),
      autoPauseVideo: z.boolean(),
      theme: z.enum(['auto', 'light', 'dark']),
      autoSync: z.optional(z.boolean()),
      preferredAccent: z.optional(z.enum(['any', 'us', 'uk', 'au'])),
      ttsFallback: z.optional(z.boolean()),
      fontSize: z.optional(z.enum(['sm', 'md', 'lg'])),
      saveContextSentence: z.optional(z.boolean()),
      reviewOnLookup: z.optional(z.boolean()),
      showSynonymsCount: z.optional(count),
      compactMode: z.optional(z.boolean()),
      dailyReviewGoal: z.optional(count),
      googleClientId: optionalText(256),
      updatedAt: z.optional(timestamp),
    }),
  ),
});

export function parseSyncPayload(value: unknown): SyncPayload | null {
  return syncSchema.safeParse(value).data ?? null;
}
