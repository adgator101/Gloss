import { it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEARNING_STATS, type PracticeSession } from '@gloss/core';
import { poster } from '@gloss/core/social';
import { makeRecap } from '../src/friends/recap.ts';

const now = new Date(2027, 0, 1, 11).getTime();
const previous = new Date(2026, 11, 31, 13).getTime();
const stats = {
  ...DEFAULT_LEARNING_STATS,
  totalReviews: 25,
  longestStreakDays: 14,
  correctReviews: 9,
  activity: [
    { day: '2026-12-31', reviews: 1, xp: 10 },
    { day: '2027-01-01', reviews: 3, xp: 20 },
  ],
};
const log: PracticeSession[] = [
  {
    id: 'private',
    startedAt: previous,
    mode: 'typing',
    attempts: [
      { word: 'private', kind: 'typing', correct: true, retry: false, at: previous },
      { word: 'distinct', kind: 'typing', correct: true, retry: false, at: now },
      { word: 'Distinct', kind: 'typing', correct: true, retry: true, at: now },
      { word: 'flashcard', kind: 'card', correct: true, retry: false, at: now },
    ],
  },
];
it('counts distinct successful recalls without exposing text or equating self-ratings with recall', () => {
  const today = makeRecap(stats, log, now, 'today', false);
  assert.deepEqual(today, {
    period: 'today',
    through: '2027-01-01',
    recalled: 1,
    reviews: 3,
    xp: 20,
  });
  assert.ok(poster.safeParse(today).success);
  assert.equal(poster.safeParse({ ...today, word: 'private' }).success, false);
});
it('uses the local Monday and calendar month over a year boundary', () => {
  assert.deepEqual(makeRecap(stats, log, now, 'week', false), {
    period: 'week',
    through: '2027-01-01',
    recalled: 2,
    reviews: 4,
    xp: 30,
  });
  assert.deepEqual(makeRecap(stats, log, now, 'month', true), {
    period: 'month',
    through: '2026-12-31',
    recalled: 1,
    reviews: 1,
    xp: 10,
  });
});
it('shares only earned tiers for trophy cards', () => {
  assert.deepEqual(makeRecap(stats, log, now, 'trophies', false), {
    period: 'trophies',
    tiers: [3, 2, 1],
  });
});
