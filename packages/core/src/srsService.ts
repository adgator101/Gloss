import { reachesGoal, recordActivity, streakAt, studyDay } from './progress.ts';
import { GOAL_XP, statsXp, XP_PER_CORRECT } from './xp.ts';
import type {
  LearningStats,
  QuizQuestion,
  QuizQuestionType,
  SRSRating,
  SRSState,
  SavedWord,
} from './wordType.ts';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MIN_EASE = 1.3;
const MAX_EASE = 3.2;
const DEFAULT_EASE = 2.5;
const RELEARN_DELAY_MS = 10 * MINUTE_MS;

function roundEase(ease: number): number {
  return Math.round(ease * 100) / 100;
}

function clampEase(ease: number): number {
  return roundEase(Math.min(MAX_EASE, Math.max(MIN_EASE, ease)));
}

function isActiveWord(word: SavedWord): boolean {
  return word.deletedAt == null;
}

export function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildContextCloze(word: string, sentence: string): string | null {
  const cleanWord = word.trim();
  const cleanSentence = sentence.trim();
  if (!cleanWord || !cleanSentence) return null;

  const escaped = escapeRegExp(cleanWord);
  const prefix = /^[\p{L}\p{N}\p{M}_]/u.test(cleanWord) ? '(?<![\\p{L}\\p{N}\\p{M}_])' : '';
  const suffix = /[\p{L}\p{N}\p{M}_]$/u.test(cleanWord) ? '(?![\\p{L}\\p{N}\\p{M}_])' : '';
  const pattern = new RegExp(`${prefix}${escaped}${suffix}`, 'giu');

  if (!pattern.test(cleanSentence)) return null;
  pattern.lastIndex = 0;
  return cleanSentence.replace(pattern, '_____');
}

export function createInitialSRS(now: number = Date.now()): SRSState {
  return {
    ease: DEFAULT_EASE,
    interval: 0,
    repetitions: 0,
    dueAt: now,
    lapses: 0,
    status: 'new',
  };
}

export function getWordSRS(word: SavedWord, now: number = Date.now()): SRSState {
  if (!word.srs) return createInitialSRS(now);
  return {
    ...word.srs,
    ease: clampEase(Number.isFinite(word.srs.ease) ? word.srs.ease : DEFAULT_EASE),
    interval: Math.max(0, Number.isFinite(word.srs.interval) ? word.srs.interval : 0),
    repetitions: Math.max(0, Math.floor(word.srs.repetitions ?? 0)),
    lapses: Math.max(0, Math.floor(word.srs.lapses ?? 0)),
    dueAt: Number.isFinite(word.srs.dueAt) ? word.srs.dueAt : now,
  };
}

export function reviewWordSRS(
  srs: SRSState | undefined,
  rating: SRSRating,
  now: number = Date.now(),
): SRSState {
  const current = srs
    ? {
        ...srs,
        ease: clampEase(Number.isFinite(srs.ease) ? srs.ease : DEFAULT_EASE),
        interval: Math.max(0, Number.isFinite(srs.interval) ? srs.interval : 0),
        repetitions: Math.max(0, Math.floor(srs.repetitions ?? 0)),
        lapses: Math.max(0, Math.floor(srs.lapses ?? 0)),
      }
    : createInitialSRS(now);

  switch (rating) {
    case 'again': {
      return {
        ease: clampEase(current.ease - 0.2),
        interval: 0,
        repetitions: 0,
        dueAt: now + RELEARN_DELAY_MS,
        lastReviewedAt: now,
        lapses: current.lapses + 1,
        status: 'relearning',
      };
    }

    case 'hard': {
      const interval =
        current.repetitions === 0 ? 1 : Math.max(1, Math.round(current.interval * 1.2));
      const ease = clampEase(current.ease - 0.15);
      return {
        ease,
        interval,
        repetitions: current.repetitions,
        dueAt: now + interval * DAY_MS,
        lastReviewedAt: now,
        lapses: current.lapses,
        status: interval >= 7 ? 'review' : 'learning',
      };
    }

    case 'good': {
      let interval: number;
      if (current.repetitions === 0) {
        interval = 1;
      } else if (current.repetitions === 1) {
        interval = 6;
      } else {
        interval = Math.max(1, Math.round(current.interval * current.ease));
      }
      return {
        ease: current.ease,
        interval,
        repetitions: current.repetitions + 1,
        dueAt: now + interval * DAY_MS,
        lastReviewedAt: now,
        lapses: current.lapses,
        status: interval >= 21 ? 'mastered' : 'review',
      };
    }

    case 'easy': {
      const interval =
        current.repetitions === 0
          ? 4
          : Math.max(4, Math.round(current.interval * current.ease * 1.3));
      const ease = clampEase(current.ease + 0.15);
      return {
        ease,
        interval,
        repetitions: current.repetitions + 1,
        dueAt: now + interval * DAY_MS,
        lastReviewedAt: now,
        lapses: current.lapses,
        status: interval >= 21 ? 'mastered' : 'review',
      };
    }
  }
}

// A correct answer in extra practice still earns XP, but it isn't another
// spaced review. A miss always starts a short relearning interval.
export function scheduleReview(
  srs: SRSState | undefined,
  rating: SRSRating,
  now: number,
  repeatedInSession = false,
) {
  if (rating !== 'again' && srs && (repeatedInSession || srs.dueAt > now)) {
    return { ...srs, lastReviewedAt: now };
  }
  return reviewWordSRS(srs, rating, now);
}

export function isDueForReview(word: SavedWord, now: number = Date.now()): boolean {
  if (!isActiveWord(word)) return false;
  return getWordSRS(word, now).dueAt <= now;
}

// Meeting a saved word again is a chance to recall it. One saved today is still
// fresh, so leave it for the first practice round.
export function isWorthRecalling(word: SavedWord, now: number = Date.now()): boolean {
  if (!isDueForReview(word, now)) return false;
  return getWordSRS(word, now).status !== 'new' || studyDay(word.savedAt) !== studyDay(now);
}

export function getDueWords(words: SavedWord[], now: number = Date.now()): SavedWord[] {
  return words
    .filter((word) => isDueForReview(word, now))
    .sort((a, b) => {
      const dueDiff = getWordSRS(a, now).dueAt - getWordSRS(b, now).dueAt;
      if (dueDiff !== 0) return dueDiff;
      return (a.savedAt ?? 0) - (b.savedAt ?? 0);
    });
}

export function formatInterval(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return '10m';
  if (days < 1) {
    const minutes = Math.round(days * 24 * 60);
    if (minutes <= 10) return '<10m';
    if (minutes < 60) return `${minutes}m`;
    return `${Math.round(minutes / 60)}h`;
  }
  const roundedDays = Math.round(days);
  if (roundedDays < 7) return `${roundedDays}d`;
  if (roundedDays < 30) {
    if (roundedDays % 7 === 0 || roundedDays >= 14) {
      return `${Math.round(roundedDays / 7)}w`;
    }
    return `${roundedDays}d`;
  }
  if (roundedDays < 365) {
    return `${Math.max(1, Math.round(roundedDays / 30))}mo`;
  }
  const years = (roundedDays / 365).toFixed(1).replace(/\.0$/, '');
  return `${years}y`;
}

// The same interval in words, for sentences rather than buttons.
export function describeInterval(days: number): string {
  const count = (value: number, unit: string) => value + ' ' + unit + (value === 1 ? '' : 's');
  if (!Number.isFinite(days) || days < 0.5) return days > 0.04 ? 'a few hours' : '10 minutes';
  if (days < 14) return count(Math.max(1, Math.round(days)), 'day');
  if (days < 60) return count(Math.round(days / 7), 'week');
  if (days < 700) return count(Math.round(days / 30.4), 'month');
  return count(Math.round(days / 365), 'year');
}

export function pickDistinctOptions(
  correct: string,
  candidates: string[],
  maxOptions: number,
  rng: () => number,
): string[] {
  const seen = new Set<string>([correct.trim().toLowerCase()]);
  const distractors: string[] = [];

  for (const raw of shuffle(candidates, rng)) {
    const candidate = raw.trim();
    const key = candidate.toLowerCase();
    if (!candidate || seen.has(key)) continue;
    seen.add(key);
    distractors.push(candidate);
    if (distractors.length >= maxOptions - 1) break;
  }

  return shuffle([correct, ...distractors], rng);
}

export function generateQuizQuestions(
  words: SavedWord[],
  count: number = 10,
  types: QuizQuestionType[] = ['meaning', 'word', 'context'],
  rng: () => number = Math.random,
): QuizQuestion[] {
  const active = words.filter(
    (w) => isActiveWord(w) && w.word.trim().length > 0 && w.definition.trim().length > 0,
  );
  if (active.length < 2 || count <= 0) return [];

  const allowedTypes: QuizQuestionType[] =
    types.length > 0 ? types : ['meaning', 'word', 'context'];
  const targets = shuffle(active, rng).slice(0, Math.min(count, active.length));
  const allWords = active.map((w) => w.word);
  const allDefinitions = active.map((w) => w.definition);

  return targets.map((target, index) => {
    const requestedType = allowedTypes[index % allowedTypes.length];
    const cloze = target.contextSentence
      ? buildContextCloze(target.word, target.contextSentence)
      : null;

    let resolvedType: QuizQuestionType = requestedType;
    if (requestedType === 'context' && !cloze) {
      resolvedType = allowedTypes.find((t) => t !== 'context') ?? 'word';
    }

    let prompt: string;
    let correctAnswer: string;
    let options: string[];

    if (resolvedType === 'context' && cloze) {
      prompt = cloze;
      correctAnswer = target.word;
      options = pickDistinctOptions(target.word, allWords, 4, rng);
    } else if (resolvedType === 'word') {
      prompt = target.definition;
      correctAnswer = target.word;
      options = pickDistinctOptions(target.word, allWords, 4, rng);
    } else {
      prompt = target.partOfSpeech ? `${target.word} (${target.partOfSpeech})` : target.word;
      correctAnswer = target.definition;
      options = pickDistinctOptions(target.definition, allDefinitions, 4, rng);
    }

    return {
      id: `${resolvedType}:${target.word.trim().toLowerCase()}:${index}`,
      word: target.word,
      prompt,
      correctAnswer,
      options,
      type: resolvedType,
      partOfSpeech: target.partOfSpeech || undefined,
      phonetic: target.phonetic ?? null,
      example: target.example ?? target.contextSentence,
      sourceWord: target,
    };
  });
}

export function updateStatsAfterReview(
  stats: LearningStats,
  rating: SRSRating,
  now: number = Date.now(),
  // The popup has no session, so its answers use the flat rate.
  gained: { xp?: number; ms?: number } = {},
): LearningStats {
  const todayKey = studyDay(now);
  const todayReviews =
    stats.lastStudyDate === todayKey ? Math.max(0, stats.todayReviews ?? 0) + 1 : 1;
  const todayLookups = stats.lastLookupDate === todayKey ? Math.max(0, stats.todayLookups ?? 0) : 0;
  const correct = rating === 'again' ? 0 : 1;
  const goal = reachesGoal(stats, now);
  const xp = (gained.xp ?? correct * XP_PER_CORRECT) + (goal ? GOAL_XP : 0);

  return {
    ...stats,
    xp: statsXp(stats) + xp,
    totalReviews: Math.max(0, stats.totalReviews ?? 0) + 1,
    correctReviews: Math.max(0, stats.correctReviews ?? 0) + correct,
    ...recordActivity(stats, todayKey, { reviews: 1, correct, xp, ms: gained.ms, goal }),
    lastStudyDate: todayKey,
    todayReviews,
    todayLookups,
    updatedAt: now,
  };
}

export function updateStatsAfterLookup(
  stats: LearningStats,
  now: number = Date.now(),
): LearningStats {
  const todayKey = studyDay(now);
  const todayLookups =
    stats.lastLookupDate === todayKey ? Math.max(0, stats.todayLookups ?? 0) + 1 : 1;
  const todayReviews = stats.lastStudyDate === todayKey ? Math.max(0, stats.todayReviews ?? 0) : 0;

  return {
    ...stats,
    totalLookups: Math.max(0, stats.totalLookups ?? 0) + 1,
    ...recordActivity(stats, todayKey, { lookups: 1 }),
    lastLookupDate: todayKey,
    todayReviews,
    todayLookups,
    updatedAt: now,
  };
}

export function computeWordStats(
  words: SavedWord[],
  stats: LearningStats,
  now: number = Date.now(),
): {
  total: number;
  due: number;
  newCount: number;
  learning: number;
  mastered: number;
  streak: number;
  todayReviewed: number;
} {
  const active = words.filter(isActiveWord);
  let due = 0;
  let newCount = 0;
  let learning = 0;
  let mastered = 0;

  for (const word of active) {
    const srs = getWordSRS(word, now);
    if (srs.dueAt <= now) due += 1;
    if (srs.status === 'new') newCount += 1;
    else if (srs.status === 'learning' || srs.status === 'relearning') learning += 1;
    else if (srs.status === 'mastered') mastered += 1;
  }

  const todayKey = studyDay(now);
  const streak = streakAt(stats, todayKey);
  const todayReviewed = stats.lastStudyDate === todayKey ? Math.max(0, stats.todayReviews ?? 0) : 0;

  return {
    total: active.length,
    due,
    newCount,
    learning,
    mastered,
    streak,
    todayReviewed,
  };
}
