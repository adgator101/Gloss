import { recordLimits } from './libraryRecords.ts';
import type { LearningStats } from './wordType.ts';
import { levelProgress, statsXp } from './xp.ts';

// Keep a little over a year, so the calendar always covers 53 full weeks.
export const ACTIVITY_WINDOW = recordLimits.day;
export type ActivityDay = NonNullable<LearningStats['activity']>[number];

// Days are local calendar dates. Do arithmetic on date labels so 23- and
// 25-hour days still count as one step in a streak.
export function studyDay(timestamp: number) {
  const date = new Date(timestamp);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n, i) => String(n).padStart(i ? 2 : 4, '0'))
    .join('-');
}

const dayMs = 86_400_000;
export const dayIndex = (key: string) => Date.parse(key + 'T00:00:00Z') / dayMs;
export const dayLabel = (index: number) => new Date(index * dayMs).toISOString().slice(0, 10);

function lastActive(stats: LearningStats) {
  const { lastLookupDate, lastStudyDate } = stats;
  if (!lastStudyDate || (lastLookupDate && lastLookupDate > lastStudyDate)) return lastLookupDate;
  return lastStudyDate;
}

export function streakAt(stats: LearningStats, day: string) {
  const last = lastActive(stats);
  if (!last) return 0;
  const delta = dayIndex(day) - dayIndex(last);
  return delta === 0 || delta === 1 ? stats.streakDays : 0;
}

// Copies of one library share most of their days. Keep the larger count of each
// measure instead of adding them, so a merge never awards a day twice.
function mergeDay(a: ActivityDay | undefined, b: ActivityDay): ActivityDay {
  if (!a) return b;
  const day: ActivityDay = { day: b.day, reviews: Math.max(a.reviews, b.reviews) };
  for (const key of ['correct', 'xp', 'ms', 'lookups'] as const) {
    const value = Math.max(a[key] ?? 0, b[key] ?? 0);
    if (value) day[key] = value;
  }
  if (a.goal || b.goal) day.goal = true;
  return day;
}

export function mergeActivity(...sources: LearningStats[]): ActivityDay[] {
  const days = new Map<string, ActivityDay>();
  const add = (row: ActivityDay) => days.set(row.day, mergeDay(days.get(row.day), row));
  for (const stats of sources) {
    for (const row of stats.activity ?? []) add(row);
    // Older records have two known dates and a contiguous active streak.
    // Only assign review counts to dates with a recorded number.
    if (stats.lastStudyDate) add({ day: stats.lastStudyDate, reviews: stats.todayReviews });
    if (stats.lastLookupDate) add({ day: stats.lastLookupDate, reviews: 0 });
    const last = lastActive(stats);
    if (!last) continue;
    const end = dayIndex(last);
    if (!Number.isFinite(end)) continue;
    for (let i = 0; i < Math.min(stats.streakDays, ACTIVITY_WINDOW); i++)
      add({ day: dayLabel(end - i), reviews: 0 });
  }
  const keys = [...days.keys()].sort();
  const newest = keys.at(-1);
  if (!newest) return [];
  return keys
    .filter((day) => dayIndex(newest) - dayIndex(day) < ACTIVITY_WINDOW)
    .map((day) => days.get(day)!);
}

export function mergedStreak(
  a: LearningStats,
  b: LearningStats,
  activity: LearningStats['activity'],
) {
  if (!activity?.length) return Math.max(a.streakDays, b.streakDays);
  const end = dayIndex(activity.at(-1)!.day);
  let length = 0;
  for (let i = activity.length - 1; i >= 0; i--) {
    if (end - dayIndex(activity[i].day) !== length) break;
    length++;
  }
  // The active run may extend beyond the retained calendar.
  for (const stats of [a, b]) {
    const last = lastActive(stats);
    if (!last) continue;
    const gap = end - dayIndex(last);
    if (gap <= length) length = Math.max(length, stats.streakDays + gap);
  }
  return length;
}

export function recordActivity(
  stats: LearningStats,
  day: string,
  gained: Partial<Omit<ActivityDay, 'day'>>,
) {
  const last = lastActive(stats);
  const delta = last ? dayIndex(day) - dayIndex(last) : Infinity;
  const streakDays =
    delta === 0 ? Math.max(1, stats.streakDays) : delta === 1 ? stats.streakDays + 1 : 1;
  const known = mergeActivity(stats);
  const today: ActivityDay = { ...(known.find((row) => row.day === day) ?? { day, reviews: 0 }) };
  for (const key of ['reviews', 'correct', 'xp', 'ms', 'lookups'] as const) {
    const value = (today[key] ?? 0) + (gained[key] ?? 0);
    if (value || key === 'reviews') today[key] = value;
  }
  if (gained.goal) today.goal = true;
  const activity = known.filter(
    (row) => row.day !== day && dayIndex(day) - dayIndex(row.day) < ACTIVITY_WINDOW,
  );
  activity.push(today);
  return {
    activity: activity.slice(-ACTIVITY_WINDOW),
    streakDays,
    longestStreakDays: Math.max(stats.longestStreakDays, streakDays),
  };
}

// The bonus is paid once a day, even if the goal changes after reaching it.
export function reachesGoal(stats: LearningStats, now: number) {
  const day = studyDay(now);
  const done = stats.lastStudyDate === day ? stats.todayReviews : 0;
  return done + 1 >= stats.dailyGoal && !stats.activity?.some((row) => row.day === day && row.goal);
}

export const streakTargets = [3, 7, 14, 30] as const;

export function changeStreakTarget(
  stats: LearningStats,
  days: number,
  now = Date.now(),
): LearningStats {
  const target = streakTargets.find((value) => days === value);
  if (!target) throw new Error('Choose a streak challenge.');
  return { ...stats, streakTarget: { days: target, updatedAt: now }, updatedAt: now };
}

export function learningProgress(stats: LearningStats, now: number = Date.now()) {
  const today = studyDay(now);
  const index = dayIndex(today);
  const monday = index - ((new Date(now).getDay() + 6) % 7);
  const activity = mergeActivity(stats);
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = dayLabel(monday + i);
    const entry = activity.find((row) => row.day === day);
    return { day, today: day === today, active: !!entry, reviews: entry?.reviews ?? 0 };
  });
  const todayReviewed = stats.lastStudyDate === today ? stats.todayReviews : 0;
  return {
    ...levelProgress(statsXp(stats)),
    streak: streakAt(stats, today),
    streakTarget: stats.streakTarget?.days ?? 3,
    bestStreak: stats.longestStreakDays,
    totalReviews: stats.totalReviews,
    correctReviews: stats.correctReviews,
    goalBonusEarned: !!activity.find((row) => row.day === today)?.goal,
    todayReviewed,
    remaining: Math.max(0, stats.dailyGoal - todayReviewed),
    week,
  };
}

export function changeDailyGoal(
  stats: LearningStats,
  goal: number,
  now = Date.now(),
): LearningStats {
  if (!Number.isInteger(goal) || goal < 1 || goal > 200) {
    throw new Error('Choose a goal from 1 to 200 reviews.');
  }
  return { ...stats, dailyGoal: goal, goalUpdatedAt: now, updatedAt: now };
}

// Older extension builds wrote the goal to settings instead of the shared stats.
export function withLegacyGoal(stats: LearningStats, legacyGoal: unknown): LearningStats {
  if (
    !stats.goalUpdatedAt &&
    stats.dailyGoal === 10 &&
    typeof legacyGoal === 'number' &&
    Number.isInteger(legacyGoal) &&
    legacyGoal >= 1 &&
    legacyGoal <= 200
  )
    return { ...stats, dailyGoal: legacyGoal };
  return stats;
}
