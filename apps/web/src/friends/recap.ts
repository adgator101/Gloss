import {
  dayIndex,
  dayLabel,
  mergeActivity,
  studyDay,
  practiceKey,
  type LearningStats,
  type PracticeSession,
} from '@gloss/core';
import type { Period, Poster } from '@gloss/core/social';
import { medalTiers } from '../trophies.ts';

export const periodNames = { today: 'Today', week: 'Week', month: 'Month', trophies: 'Trophies' };

function start(period: Exclude<Period, 'trophies'>, end: string) {
  if (period === 'month') return end.slice(0, 7) + '-01';
  if (period === 'week') return dayLabel(dayIndex(end) - ((dayIndex(end) + 3) % 7));
  return end;
}

export function makeRecap(
  stats: LearningStats,
  log: PracticeSession[],
  now: number,
  period: Period,
  previous: boolean,
): Poster {
  if (period === 'trophies') return { period, tiers: medalTiers(stats) };
  const today = studyDay(now);
  const through = previous ? dayLabel(dayIndex(start(period, today)) - 1) : today;
  const from = start(period, through);
  const days = mergeActivity(stats).filter((row) => row.day >= from && row.day <= through);
  const reviews = days.reduce((n, d) => n + d.reviews, 0);
  const recalled = new Set<string>();
  let attempts = 0;
  for (const session of log)
    for (const attempt of session.attempts) {
      const day = studyDay(attempt.at ?? session.startedAt);
      if (day < from || day > through) continue;
      attempts++;
      if (attempt.kind !== 'card' && attempt.correct) recalled.add(practiceKey(attempt.word));
    }
  return {
    period,
    through,
    recalled: recalled.size,
    // Daily totals can outlive the underlying sessions.
    ...(recalled.size && attempts < reviews ? { partialRecall: true as const } : {}),
    reviews,
    xp: days.reduce((n, d) => n + (d.xp ?? 0), 0),
  };
}

export function dateRange(card: Poster) {
  if (card.period === 'trophies') return 'All time';
  const from = start(card.period, card.through);
  const fmt = (day: string, year: boolean) =>
    new Date(day + 'T12:00:00').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: year ? 'numeric' : undefined,
    });
  return (card.through === from ? '' : fmt(from, false) + ' – ') + fmt(card.through, true);
}
export function recapHeadline(card: Poster) {
  if (card.period === 'trophies') {
    const total = card.tiers.reduce((a, b) => a + b, 0);
    return {
      kind: 'trophies',
      value: String(total),
      label: total === 1 ? 'trophy earned' : 'trophies earned',
    };
  }
  if (!card.recalled && card.reviews)
    return {
      kind: 'reviews',
      value: String(card.reviews),
      label: card.reviews === 1 ? 'review completed' : 'reviews completed',
    };
  return {
    kind: 'recall',
    value: card.recalled + (card.partialRecall ? '+' : ''),
    label: card.recalled === 1 && !card.partialRecall ? 'word recalled' : 'words recalled',
  };
}

export function hasHighlights(card: Poster) {
  return card.period === 'trophies'
    ? card.tiers.some(Boolean)
    : card.reviews > 0 || card.recalled > 0 || card.xp > 0;
}

export function describeCard(card: Poster) {
  const headline = recapHeadline(card);
  if (card.period === 'trophies') return headline.value + ' of 12 trophies earned';
  const summary = [];
  if (headline.kind === 'recall') {
    const words = card.recalled === 1 ? 'word' : 'words';
    summary.push(
      (card.partialRecall ? 'At least ' : '') + card.recalled + ' ' + words + ' recalled',
    );
  }
  summary.push(card.reviews + (card.reviews === 1 ? ' review' : ' reviews'));
  summary.push(card.xp ? card.xp + ' XP' : '0 XP recorded');
  return summary.join(' · ');
}

const choices = {
  today: { period: 'today', previous: false },
  week: { period: 'week', previous: false },
  'last-week': { period: 'week', previous: true },
  'last-month': { period: 'month', previous: true },
  trophies: { period: 'trophies', previous: false },
} as const;
export type RecapChoice = keyof typeof choices;

export function initialCard(fragment: string) {
  const key = new URLSearchParams(fragment.replace(/^#(friends\?)?/, '')).get('recap');
  return key && Object.hasOwn(choices, key) ? choices[key as RecapChoice] : choices.today;
}

export function recapSuggestion(stats: LearningStats, log: PracticeSession[], now: number) {
  const date = new Date(now);
  const candidates: RecapChoice[] = [];
  if (date.getDate() <= 3) candidates.push('last-month');
  if ([1, 2].includes(date.getDay())) candidates.push('last-week');
  if (stats.lastStudyDate === studyDay(now) && stats.todayReviews >= stats.dailyGoal)
    candidates.push('today');
  for (const choice of candidates) {
    const { period, previous } = choices[choice];
    const card = makeRecap(stats, log, now, period, previous);
    if (card.period !== 'trophies' && card.reviews > 0) return { choice, card };
  }
}
