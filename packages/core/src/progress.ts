import type { LearningStats } from './wordType.ts';

export const XP_PER_CORRECT = 10;
export const XP_PER_LEVEL = 100;
export const ACTIVITY_WINDOW = 14;

export function levelProgress(correct: number) {
  // Reuse the existing counter so reviews from older libraries count, and
  // importing the same backup cannot award the same XP twice.
  const xp = correct * XP_PER_CORRECT;
  const xpInLevel = xp % XP_PER_LEVEL;
  return {
    xp,
    level: 1 + Math.floor(xp / XP_PER_LEVEL),
    xpInLevel,
    xpToNext: XP_PER_LEVEL - xpInLevel,
  };
}

// Days are local calendar dates. Do arithmetic on date labels so 23- and
// 25-hour days still count as one step in a streak.
export function studyDay(timestamp: number) {
  const date = new Date(timestamp);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n, i) => String(n).padStart(i ? 2 : 4, '0'))
    .join('-');
}

const dayMs = 86_400_000;
const dayIndex = (key: string) => Date.parse(key + 'T00:00:00Z') / dayMs;
const dayLabel = (index: number) => new Date(index * dayMs).toISOString().slice(0, 10);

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

export function mergeActivity(...sources: LearningStats[]) {
  const days = new Map<string, number>();
  for (const stats of sources) {
    for (const { day, reviews } of stats.activity ?? []) {
      days.set(day, Math.max(days.get(day) ?? 0, reviews));
    }
    // Older records have two known dates and a contiguous active streak.
    // Only assign review counts to dates with a recorded number.
    if (stats.lastStudyDate) {
      days.set(
        stats.lastStudyDate,
        Math.max(days.get(stats.lastStudyDate) ?? 0, stats.todayReviews),
      );
    }
    if (stats.lastLookupDate && !days.has(stats.lastLookupDate)) days.set(stats.lastLookupDate, 0);
    const last = lastActive(stats);
    if (!last) continue;
    const end = dayIndex(last);
    if (!Number.isFinite(end)) continue;
    for (let i = 0; i < Math.min(stats.streakDays, ACTIVITY_WINDOW); i++) {
      const day = dayLabel(end - i);
      if (!days.has(day)) days.set(day, 0);
    }
  }
  const keys = [...days.keys()].sort();
  const newest = keys.at(-1);
  if (!newest) return [];
  return keys
    .filter((day) => dayIndex(newest) - dayIndex(day) < ACTIVITY_WINDOW)
    .map((day) => ({ day, reviews: days.get(day)! }));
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

export function recordActivity(stats: LearningStats, day: string, reviews: number) {
  const last = lastActive(stats);
  const delta = last ? dayIndex(day) - dayIndex(last) : Infinity;
  const streakDays =
    delta === 0 ? Math.max(1, stats.streakDays) : delta === 1 ? stats.streakDays + 1 : 1;
  const activity = mergeActivity(stats)
    .filter((row) => row.day !== day && dayIndex(day) - dayIndex(row.day) < ACTIVITY_WINDOW)
    .slice(1 - ACTIVITY_WINDOW);
  activity.push({ day, reviews });
  return {
    activity,
    streakDays,
    longestStreakDays: Math.max(stats.longestStreakDays, streakDays),
  };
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
    ...levelProgress(stats.correctReviews),
    streak: streakAt(stats, today),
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
