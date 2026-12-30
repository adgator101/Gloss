import { it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEARNING_STATS, type PracticeSession } from '@gloss/core';
import { poster } from '@gloss/core/social';
import {
  describeCard,
  initialCard,
  makeRecap,
  recapHeadline,
  recapSuggestion,
} from '../src/friends/recap.ts';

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

it('leads with completed reviews on a flashcard day without suggesting failed recall', () => {
  const ratings = [{ ...log[0], attempts: [log[0].attempts[3]] }];
  const day = { ...stats, activity: [{ day: '2027-01-01', reviews: 1, xp: 5 }] };
  const card = makeRecap(day, ratings, now, 'today', false);
  assert.deepEqual(recapHeadline(card), { kind: 'reviews', value: '1', label: 'review completed' });
  assert.equal(describeCard(card), '1 review · 5 XP');
  assert.equal(recapHeadline({ period: 'trophies', tiers: [1, 0, 0] }).label, 'trophy earned');
});

it('marks a lower bound when the daily ledger covers more reviews than the detailed history', () => {
  const month = { ...stats, activity: [{ day: '2027-01-01', reviews: 260, xp: 1000 }] };
  const card = makeRecap(month, log, now, 'month', false);
  assert.ok(poster.safeParse(card).success);
  assert.equal(recapHeadline(card).value, '1+');
  assert.equal(describeCard(card), 'At least 1 word recalled · 260 reviews · 1000 XP');
  assert.equal(poster.safeParse({ ...card, partialRecall: 'private' }).success, false);
  assert.equal(recapHeadline(makeRecap(month, [], now, 'month', false)).value, '260');
});

it('suggests a completed month or week before today and never promotes an empty card', () => {
  assert.equal(recapSuggestion(stats, log, now)?.choice, 'last-month');
  const monday = new Date(2027, 0, 4, 11).getTime();
  assert.equal(recapSuggestion(stats, log, monday)?.choice, 'last-week');
  const day = new Date(2027, 0, 6, 11).getTime();
  assert.equal(
    recapSuggestion({ ...stats, todayReviews: 10, lastStudyDate: '2027-01-06' }, [], day)?.choice,
    'today',
  );
  assert.equal(recapSuggestion(DEFAULT_LEARNING_STATS, [], now), undefined);
});
it('opens the requested recap on website and bundled routes, ignoring other fragments', () => {
  assert.deepEqual(initialCard('#friends?recap=last-week'), { period: 'week', previous: true });
  assert.deepEqual(initialCard('#recap=trophies'), { period: 'trophies', previous: false });
  assert.deepEqual(initialCard('#invite=marigold'), { period: 'today', previous: false });
  assert.deepEqual(initialCard('#recap=constructor'), { period: 'today', previous: false });
});
