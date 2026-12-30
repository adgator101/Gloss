import { streakTargets, type LearningStats } from '@gloss/core';
export const goals = {
  bestStreak: streakTargets,
  totalReviews: [5, 25, 100, 500],
  correctReviews: [5, 20, 75, 300],
} as const;
export const metals = ['Bronze', 'Silver', 'Gold', 'Platinum'];
export function medalTiers(stats: LearningStats): [number, number, number] {
  return [
    goals.bestStreak.filter((goal) => stats.longestStreakDays >= goal).length,
    goals.totalReviews.filter((goal) => stats.totalReviews >= goal).length,
    goals.correctReviews.filter((goal) => stats.correctReviews >= goal).length,
  ];
}
