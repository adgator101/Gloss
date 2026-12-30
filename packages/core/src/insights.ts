import { mergeActivity, dayIndex, dayLabel, studyDay, type ActivityDay } from './progress.ts';
import { practiceKey, type PracticeSession } from './practiceLog.ts';
import { getWordSRS } from './srsService.ts';
import { attemptXp } from './xp.ts';
import type { LearningStats, SavedWord, SRSState } from './wordType.ts';

// Everything here is derived on the device from the learner's own library.
const DAY = 86_400_000;
const live = (words: SavedWord[]) => words.filter((w) => !w.deletedAt);

// A review interval is chosen so that roughly nine in ten words are still
// remembered when it ends. Reading the curve backwards gives an estimate for
// any moment. It is a guide to what is fading, not a measurement.
export function recallChance(srs: SRSState | undefined, now: number) {
  if (!srs?.lastReviewedAt || srs.status === 'new') return undefined;
  const elapsed = Math.max(0, now - srs.lastReviewedAt) / DAY;
  // A missed word is relearned in minutes and forgotten within a day or so.
  const interval = Math.max(0.25, srs.interval);
  return 0.9 ** (elapsed / interval);
}

export type WordStage = 'new' | 'learning' | 'growing' | 'strong' | 'mastered';
export function wordStage(item: SavedWord): WordStage {
  const { srs } = item;
  if (!srs || srs.status === 'new') return 'new';
  if (srs.status === 'mastered') return 'mastered';
  if (srs.interval >= 7) return 'strong';
  return srs.interval >= 3 ? 'growing' : 'learning';
}

export interface WordReview {
  at: number;
  kind: PracticeSession['attempts'][number]['kind'];
  correct: boolean;
  retry: boolean;
  ms?: number;
  days?: number;
  xp: number;
}

// Unlike the skill history, this also includes flashcards.
export function reviewLog(words: SavedWord[], sessions: PracticeSession[]) {
  const saved = new Map(live(words).map((w) => [practiceKey(w.word), w.savedAt]));
  const log = new Map<string, WordReview[]>();
  for (const session of sessions.toSorted((a, b) => a.startedAt - b.startedAt)) {
    for (const attempt of session.attempts) {
      const key = practiceKey(attempt.word);
      const since = saved.get(key);
      if (since === undefined || since > session.startedAt) continue;
      const rows = log.get(key) ?? [];
      const { kind, correct, retry, ms, days, at = session.startedAt } = attempt;
      rows.push({ at, kind, correct, retry, ms, days, xp: attemptXp(attempt) });
      log.set(key, rows);
    }
  }
  return log;
}

export type CalendarDay = ActivityDay & { active: boolean; added: number; future: boolean };

// Whole weeks from Monday, ending with the current one.
export function studyCalendar(
  stats: LearningStats,
  words: SavedWord[],
  now: number,
  weeks = 53,
): CalendarDay[] {
  const known = new Map(mergeActivity(stats).map((row) => [row.day, row]));
  const added = new Map<string, number>();
  for (const word of live(words)) {
    const day = studyDay(word.savedAt);
    added.set(day, (added.get(day) ?? 0) + 1);
  }
  const today = dayIndex(studyDay(now));
  const monday = today - ((new Date(now).getDay() + 6) % 7);
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const index = monday - (weeks - 1) * 7 + i;
    const day = dayLabel(index);
    const row = known.get(day);
    return {
      ...(row ?? { day, reviews: 0 }),
      active: !!row,
      added: added.get(day) ?? 0,
      future: index > today,
    };
  });
}

// Reviews that will come up if nothing else is studied before then.
export function reviewForecast(words: SavedWord[], now: number, days = 14) {
  const today = dayIndex(studyDay(now));
  const rows = Array.from({ length: days }, (_, i) => ({
    day: dayLabel(today + i),
    words: [] as SavedWord[],
  }));
  for (const word of live(words)) {
    const srs = getWordSRS(word, now);
    if (srs.status === 'new') continue;
    const index = Math.max(0, dayIndex(studyDay(srs.dueAt)) - today);
    rows[index]?.words.push(word);
  }
  return rows;
}

export function collectionGrowth(words: SavedWord[], now: number) {
  const days = live(words)
    .map((w) => dayIndex(studyDay(w.savedAt)))
    .filter((d) => d > 0)
    .sort((a, b) => a - b);
  if (!days.length) return [];
  const end = dayIndex(studyDay(now));
  const start = Math.min(days[0], end - 6);
  const step = Math.max(1, Math.ceil((end - start) / 48));
  const points: { day: string; total: number }[] = [];
  let total = 0;
  for (let day = end - Math.ceil((end - start) / step) * step; day <= end; day += step) {
    while (total < days.length && days[total] <= day) total++;
    points.push({ day: dayLabel(day), total });
  }
  return points;
}

export function wordSources(words: SavedWord[]) {
  const sources = new Map<string, { host: string; words: SavedWord[]; title?: string }>();
  for (const word of live(words)) {
    if (!word.sourceUrl || !URL.canParse(word.sourceUrl)) continue;
    const host = new URL(word.sourceUrl).hostname.replace(/^www\./, '');
    const row = sources.get(host) ?? { host, words: [], title: word.sourceTitle };
    row.words.push(word);
    sources.set(host, row);
  }
  return [...sources.values()].sort(
    (a, b) => b.words.length - a.words.length || a.host.localeCompare(b.host),
  );
}

export function alphabet(words: SavedWord[]) {
  const letters = new Map(
    Array.from('abcdefghijklmnopqrstuvwxyz', (letter) => [letter, [] as SavedWord[]]),
  );
  for (const word of live(words)) {
    const first = word.word.trim().normalize('NFD')[0]?.toLowerCase();
    letters.get(first)?.push(word);
  }
  return [...letters].map(([letter, words]) => ({ letter, words }));
}

const total = (days: ActivityDay[], key: 'reviews' | 'correct' | 'xp' | 'ms') =>
  days.reduce((sum, day) => sum + (day[key] ?? 0), 0);

// This week against the same number of days last week, so a Tuesday is never
// compared with a finished week. Before the first review of a new week, look
// back at the whole of the last one instead of showing a row of zeros.
export function weekRecap(
  words: SavedWord[],
  stats: LearningStats,
  sessions: PracticeSession[],
  now: number,
) {
  const days = studyCalendar(stats, words, now, 3);
  const busy = (rows: CalendarDay[]) => rows.some((d) => d.reviews || d.added);
  const past = !busy(days.slice(14)) && busy(days.slice(7, 14));
  const elapsed = past ? 6 : (new Date(now).getDay() + 6) % 7;
  const from = past ? 7 : 14;
  const current = days.slice(from, from + 7);
  const before = days.slice(from - 7, from - 7 + elapsed + 1);
  const start = current[0].day;
  const end = current[6].day;
  const remembered = new Set<string>();
  let longest: { word: string; days: number } | undefined;
  const saved = new Set(live(words).map((w) => practiceKey(w.word)));
  for (const session of sessions) {
    for (const attempt of session.attempts) {
      const day = studyDay(attempt.at ?? session.startedAt);
      if (day < start || day > end || !attempt.correct || attempt.retry || attempt.kind === 'card')
        continue;
      if (!saved.has(practiceKey(attempt.word)) || !attempt.days) continue;
      remembered.add(practiceKey(attempt.word));
      if (attempt.days > (longest?.days ?? 0)) longest = { word: attempt.word, days: attempt.days };
    }
  }
  const measure = (rows: CalendarDay[]) => ({
    reviews: total(rows, 'reviews'),
    correct: total(rows, 'correct'),
    xp: total(rows, 'xp'),
    ms: total(rows, 'ms'),
    added: rows.reduce((sum, day) => sum + day.added, 0),
    active: rows.filter((day) => day.active).length,
  });
  return {
    past,
    days: current,
    now: measure(current),
    before: measure(before),
    remembered: remembered.size,
    longest,
  };
}

export function records(words: SavedWord[], stats: LearningStats, sessions: PracticeSession[]) {
  const saved = new Map(live(words).map((w) => [practiceKey(w.word), w]));
  const days = mergeActivity(stats);
  const best = days.reduce<ActivityDay | undefined>(
    (top, day) => (day.reviews > (top?.reviews ?? 0) ? day : top),
    undefined,
  );
  let memory: { word: SavedWord; days: number } | undefined;
  let fastest: { word: SavedWord; ms: number } | undefined;
  let match: { ms: number; pairs: number; at: number } | undefined;
  const hours = Array.from({ length: 24 }, () => 0);
  for (const session of sessions) {
    if (session.mode === 'match' && session.ms) {
      const pairs = session.attempts.filter((a) => !a.retry).length;
      if (pairs === 6 && session.ms < (match?.ms ?? Infinity))
        match = { ms: session.ms, pairs, at: session.startedAt };
    }
    for (const attempt of session.attempts) {
      hours[new Date(attempt.at ?? session.startedAt).getHours()]++;
      const word = saved.get(practiceKey(attempt.word));
      if (!word || !attempt.correct || attempt.retry || attempt.kind === 'card') continue;
      if ((attempt.days ?? 0) > (memory?.days ?? 0)) memory = { word, days: attempt.days! };
      const typed = attempt.kind === 'typing' || attempt.kind === 'context';
      if (typed && attempt.ms && !attempt.hint && attempt.ms < (fastest?.ms ?? Infinity))
        fastest = { word, ms: attempt.ms };
    }
  }
  const lapses = [...saved.values()].reduce<SavedWord | undefined>(
    (top, word) => ((word.srs?.lapses ?? 0) > (top?.srs?.lapses ?? 0) ? word : top),
    undefined,
  );
  const answers = hours.reduce((a, b) => a + b, 0);
  return {
    best,
    memory,
    fastest,
    match,
    toughest: lapses,
    // Two answers don't make a habit.
    hour: answers >= 20 ? hours.indexOf(Math.max(...hours)) : undefined,
    hours,
    ms: total(days, 'ms'),
  };
}

// The estimated memory of one word from its first review until the next one is
// due. Intervals between past reviews are read from the dates themselves.
export function memoryCurve(item: SavedWord, reviews: WordReview[], now: number) {
  const { srs } = item;
  const seen = reviews.filter((r) => !r.retry);
  if (!srs?.lastReviewedAt || !seen.length) return [];
  const end = Math.max(now, srs.dueAt);
  const points: { at: number; chance: number }[] = [];
  for (const [i, review] of seen.entries()) {
    const last = i === seen.length - 1;
    const until = last ? end : seen[i + 1].at;
    const gap = Math.max((until - review.at) / DAY, 0.02);
    // Past gaps ended in a success or a miss, which tells us how far it fell.
    const interval = last
      ? Math.max(0.25, srs.interval)
      : seen[i + 1].correct
        ? Math.max(gap, 0.25)
        : Math.max(gap / 6, 0.05);
    for (let step = 0; step <= 12; step++) {
      const at = review.at + ((until - review.at) * step) / 12;
      points.push({ at, chance: 0.9 ** ((at - review.at) / DAY / interval) });
    }
  }
  return points;
}
