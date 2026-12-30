import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACTIVITY_WINDOW,
  DEFAULT_LEARNING_STATS,
  changeDailyGoal,
  changeStreakTarget,
  learningProgress,
  mergeStats,
  statsSchema,
  studyDay,
  updateStatsAfterLookup,
  updateStatsAfterReview,
  withLegacyGoal,
} from '../src/index.ts';

const empty = DEFAULT_LEARNING_STATS;
const date = (day: number, hour = 12) => new Date(2026, 2, day, hour, 1).getTime();

test('XP is derived from successful reviews, supports old libraries and rolls into the next level', () => {
  let stats = { ...empty, totalReviews: 12, correctReviews: 9 };
  const old = learningProgress(stats);
  assert.equal(old.xp, 90);
  assert.equal(old.level, 1);
  assert.equal(old.xpToNext, 10);
  stats = updateStatsAfterLookup(stats, date(1));
  stats = updateStatsAfterReview(stats, 'again', date(1));
  assert.equal(learningProgress(stats).xp, 90);
  stats = updateStatsAfterReview(stats, 'hard', date(1));
  const fresh = learningProgress(mergeStats(stats, stats), date(1));
  assert.equal(fresh.xp, 100);
  assert.equal(fresh.level, 2);
  assert.equal(fresh.xpInLevel, 0);
  assert.equal(fresh.remaining, 8);
});

test('local midnight rolls the goal, and lookups and reviews share one streak across DST', () => {
  const first = updateStatsAfterReview(empty, 'good', date(7, 23));
  assert.equal(studyDay(date(7, 23)), '2026-03-07');
  const midnight = learningProgress(first, date(8, 0));
  assert.equal(midnight.todayReviewed, 0);
  assert.equal(midnight.streak, 1);
  const lookup = updateStatsAfterLookup(first, date(8, 0));
  const second = updateStatsAfterReview(lookup, 'again', date(8, 23));
  const sunday = learningProgress(second, date(8, 23));
  assert.equal(sunday.week[0].day, '2026-03-02');
  assert.equal(sunday.week[6].today, true);
  assert.equal(sunday.week[6].reviews, 1);
  assert.equal(sunday.streak, 2);
  const monday = updateStatsAfterLookup(second, date(9, 0));
  assert.equal(monday.streakDays, 3);
  assert.equal(learningProgress(monday, date(11)).streak, 0);
  const back = learningProgress(updateStatsAfterReview(monday, 'good', date(11)), date(11));
  assert.deepEqual(
    back.week.map((d) => d.active),
    [true, false, true, false, false, false, false],
  );
  assert.equal(back.streak, 1);
});

test('sync combines adjacent streaks, bounded daily counts and explicit goal edits without duplicating reviews', () => {
  let left = changeDailyGoal(empty, 5, date(1));
  for (let day = 1; day <= 28; day++) left = updateStatsAfterReview(left, 'easy', date(day));
  assert.equal(left.activity?.length, 28);
  const year = { day: '2026-03-01', reviews: 1 };
  assert.equal(statsSchema.safeParse(left).success, true);
  assert.equal(
    statsSchema.safeParse({ ...left, activity: Array(ACTIVITY_WINDOW + 1).fill(year) }).success,
    false,
  );
  const right = updateStatsAfterLookup(empty, date(29));
  const merged = mergeStats(left, right);
  assert.equal(merged.dailyGoal, 5);
  assert.equal(merged.streakDays, 29);
  assert.deepEqual(mergeStats(merged, left), merged);
  assert.equal(learningProgress(merged, date(29)).week[6].reviews, 0);
  assert.equal(learningProgress(merged, date(29)).week[5].reviews, 1);
  assert.equal(mergeStats(left, updateStatsAfterLookup(empty, date(31))).streakDays, 1);
  assert.equal(withLegacyGoal(empty, 15).dailyGoal, 15);
  assert.equal(withLegacyGoal(changeDailyGoal(empty, 10), 15).dailyGoal, 10);
  assert.throws(() => changeDailyGoal(empty, 0));
  assert.throws(() => changeDailyGoal(empty, 201));
});

test('a streak target survives sync independently of reviews, daily goals and streak resets', () => {
  const first = changeStreakTarget(empty, 7, date(1));
  const target = changeStreakTarget(first, 14, date(2));
  const active = updateStatsAfterLookup(changeDailyGoal(first, 15, date(3)), date(3));
  for (const stats of [mergeStats(active, target), mergeStats(target, active)]) {
    assert.ok(statsSchema.safeParse(stats).success);
    assert.equal(stats.dailyGoal, 15);
    assert.equal(learningProgress(stats, date(3)).streakTarget, 14);
    assert.equal(learningProgress(stats, date(3)).streak, 1);
    assert.equal(learningProgress(stats, date(5)).streak, 0);
    assert.equal(learningProgress(stats, date(5)).bestStreak, 1);
    assert.equal(learningProgress(stats, date(5)).xp, 0);
  }
  assert.throws(() => changeStreakTarget(empty, 5));
  assert.ok(
    !statsSchema.safeParse({ ...target, streakTarget: { days: 100, updatedAt: 1 } }).success,
  );
});
