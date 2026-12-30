import { recordLimits } from './libraryRecords.ts';
import * as z from 'zod/mini';
import type { SavedWord } from './wordType.ts';

const stamp = z.int().check(z.nonnegative(), z.maximum(8_640_000_000_000_000));
const attempt = z.strictObject({
  word: z.string().check(z.regex(/\S/)),
  kind: z.enum(['meaning', 'word', 'context', 'typing', 'builder', 'phrase', 'form', 'card']),
  correct: z.boolean(),
  retry: z.boolean(),
  // Older records have none of the following.
  at: z.optional(stamp),
  // Time from seeing the question to answering it.
  ms: z.optional(z.int().check(z.nonnegative(), z.maximum(600_000))),
  // Whole days since the previous review of this word.
  days: z.optional(z.int().check(z.nonnegative(), z.maximum(365_000))),
  hint: z.optional(z.boolean()),
  rating: z.optional(z.enum(['again', 'hard', 'good', 'easy'])),
  xp: z.optional(z.int().check(z.nonnegative(), z.maximum(1000))),
});
const session = z.strictObject({
  id: z.string().check(z.minLength(1), z.maxLength(128)),
  mode: z.enum(['daily', 'typing', 'builder', 'cards', 'match']),
  startedAt: stamp,
  completedAt: z.optional(stamp),
  // The clock of a finished matching round.
  ms: z.optional(z.int().check(z.nonnegative(), z.maximum(3_600_000))),
  attempts: z.array(attempt).check(z.minLength(1), z.maxLength(12)),
});

export const MAX_PRACTICE_SESSIONS = recordLimits.session;
export const practiceSchema = z.array(session).check(z.maxLength(MAX_PRACTICE_SESSIONS));
export type PracticeSession = z.infer<typeof session>;
export type PracticeAttempt = z.infer<typeof attempt>;
export type DrillKind = PracticeAttempt['kind'];

export function mergePractice(...logs: PracticeSession[][]): PracticeSession[] {
  const byId = new Map<string, PracticeSession>();
  for (const log of logs) {
    for (const record of log) {
      const existing = byId.get(record.id);
      if (
        !existing ||
        record.attempts.length > existing.attempts.length ||
        (record.attempts.length === existing.attempts.length &&
          record.completedAt &&
          !existing.completedAt)
      ) {
        byId.set(record.id, record);
      }
    }
  }
  return [...byId.values()]
    .sort((a, b) => b.startedAt - a.startedAt || a.id.localeCompare(b.id))
    .slice(0, MAX_PRACTICE_SESSIONS);
}

export const practiceKey = (word: string) => word.trim().toLowerCase();

// Keep historical sessions intact, but only recommend practice for attempts
// made since the current copy of a word was saved.
export function activePracticeStats(sessions: PracticeSession[], words: SavedWord[]) {
  const saved = new Map(words.filter((w) => !w.deletedAt).map((w) => [practiceKey(w.word), w]));
  const current = sessions.map((session) => ({
    ...session,
    attempts: session.attempts.filter((attempt) => {
      const item = saved.get(practiceKey(attempt.word));
      return item && item.savedAt <= session.startedAt;
    }),
  }));
  return practiceStats(current).map((row) => ({ ...row, item: saved.get(practiceKey(row.word))! }));
}

// Only first attempts count towards weakness. A retry measures recovery separately.
export function practiceStats(sessions: PracticeSession[]) {
  const words = new Map<
    string,
    { word: string; attempts: number; misses: number; recovered: number }
  >();
  for (const session of sessions) {
    for (const attempt of session.attempts) {
      // A flashcard rating is a judgement, not a tested answer.
      if (attempt.kind === 'card') continue;
      const key = practiceKey(attempt.word);
      const value = words.get(key) ?? { word: attempt.word, attempts: 0, misses: 0, recovered: 0 };
      if (attempt.retry) {
        if (attempt.correct) value.recovered++;
      } else {
        value.attempts++;
        if (!attempt.correct) value.misses++;
      }
      words.set(key, value);
    }
  }
  return [...words.values()].sort(
    (a, b) =>
      b.misses / Math.max(1, b.attempts) - a.misses / Math.max(1, a.attempts) ||
      b.misses - a.misses,
  );
}
