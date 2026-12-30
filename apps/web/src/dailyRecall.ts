import {
  firstWords,
  practiceKey,
  studyDay,
  type PracticeSession,
  type SavedWord,
} from '@gloss/core';

// A star is a distinct recall, whether earned in the game or during a lesson.
// Derive the board from the same encrypted records as the word history.
export function dailyRecall(words: SavedWord[], history: PracticeSession[], now: number) {
  const day = studyDay(now);
  const active = new Map(
    words.filter((word) => !word.deletedAt).map((word) => [practiceKey(word.word), word]),
  );
  const done = new Set<string>();
  for (const session of history) {
    for (const a of session.attempts) {
      if (!a.correct || !['typing', 'context'].includes(a.kind)) continue;
      if (studyDay(a.at ?? session.startedAt) !== day) continue;
      const id = practiceKey(a.word);
      if ((active.get(id)?.savedAt ?? Infinity) <= session.startedAt) done.add(id);
    }
  }
  const goal = Math.min(3, active.size);
  const earned = Math.min(done.size, goal);
  const remaining =
    earned === goal
      ? []
      : firstWords(
          active.values(),
          goal - earned,
          (a, b) => (a.srs?.dueAt ?? now) - (b.srs?.dueAt ?? now) || a.savedAt - b.savedAt,
          (item) => !done.has(practiceKey(item.word)),
        );
  return { earned, goal, remaining };
}
