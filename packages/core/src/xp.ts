import type { DrillKind } from './practiceLog.ts';
import type { LearningStats } from './wordType.ts';

// XP pays for remembering. Harder recall earns more than recognition, a longer
// gap since the last review earns more than a short one, and repeating the
// same exercise on the same day earns little.
export const XP_PER_CORRECT = 10;
export const CARD_XP = 5;
export const GOAL_XP = 20;
export const PERFECT_XP = 15;

export type XpReason =
  | 'answer'
  | 'recall'
  | 'card'
  | 'match'
  | 'retry'
  | 'repeat'
  | 'memory'
  | 'run'
  | 'perfect'
  | 'goal';
export interface XpLine {
  reason: XpReason;
  xp: number;
  label: string;
}

const recallKinds = new Set<DrillKind>(['typing', 'context', 'builder']);

export function memoryBonus(days: number) {
  if (days >= 60) return 30;
  if (days >= 21) return 20;
  if (days >= 7) return 10;
  return days >= 1 ? 5 : 0;
}

const span = (days: number) => days + (days === 1 ? ' day' : ' days');

export function scoreAnswer({
  kind,
  correct,
  retry = false,
  hint = false,
  repeat = false,
  match = false,
  days = 0,
  run = 0,
}: {
  kind: DrillKind;
  correct: boolean;
  retry?: boolean;
  // The learner asked for the first letter.
  hint?: boolean;
  // The same exercise was already answered correctly today.
  repeat?: boolean;
  match?: boolean;
  // Whole days since this word was last reviewed.
  days?: number;
  // First-try answers in a row, including this one.
  run?: number;
}): XpLine[] {
  // A flashcard rating is the learner's own judgement. Pay the same for every
  // rating so that an honest “Again” never costs anything.
  if (kind === 'card')
    return [
      repeat
        ? { reason: 'repeat', xp: 2, label: 'Extra practice' }
        : { reason: 'card', xp: CARD_XP, label: 'Card reviewed' },
    ];
  if (!correct) return [];
  if (retry) return [{ reason: 'retry', xp: 5, label: 'Got it on the retry' }];
  if (repeat) return [{ reason: 'repeat', xp: 3, label: 'Extra practice' }];
  const lines: XpLine[] = [
    match
      ? { reason: 'match', xp: 5, label: 'Matched' }
      : recallKinds.has(kind) && !hint
        ? { reason: 'recall', xp: 15, label: kind === 'builder' ? 'Built it' : 'From memory' }
        : { reason: 'answer', xp: XP_PER_CORRECT, label: hint ? 'With a hint' : 'Correct' },
  ];
  const memory = memoryBonus(days);
  if (memory) lines.push({ reason: 'memory', xp: memory, label: 'Remembered after ' + span(days) });
  if (run >= 3) lines.push({ reason: 'run', xp: 3, label: run + ' in a row' });
  return lines;
}

export const sumXp = (lines: { xp: number }[]) => lines.reduce((sum, line) => sum + line.xp, 0);

// Libraries from before XP was recorded earned ten for each correct answer.
export const statsXp = (stats: LearningStats) =>
  stats.xp ?? Math.max(0, stats.correctReviews ?? 0) * XP_PER_CORRECT;
export const attemptXp = (attempt: { correct: boolean; xp?: number }) =>
  attempt.xp ?? (attempt.correct ? XP_PER_CORRECT : 0);

export const ranks = [
  { level: 1, title: 'Explorer' },
  { level: 3, title: 'Reader' },
  { level: 6, title: 'Annotator' },
  { level: 10, title: 'Collector' },
  { level: 15, title: 'Wordsmith' },
  { level: 21, title: 'Editor' },
  { level: 28, title: 'Librarian' },
  { level: 36, title: 'Lexicographer' },
];
export const rankAt = (level: number) => ranks.findLast((rank) => rank.level <= level)!;

export const levelSize = (level: number) => 100 + 25 * (level - 1);

export function levelProgress(xp: number) {
  let level = 1;
  let rest = xp;
  while (rest >= levelSize(level)) rest -= levelSize(level++);
  const size = levelSize(level);
  return {
    xp,
    level,
    title: rankAt(level).title,
    levelSize: size,
    xpInLevel: rest,
    xpToNext: size - rest,
  };
}
