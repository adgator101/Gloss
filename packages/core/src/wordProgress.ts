import {
  activePracticeStats,
  practiceKey,
  type DrillKind,
  type PracticeSession,
} from './practiceLog.ts';
import { studyDay } from './progress.ts';
import { getWordSRS } from './srsService.ts';
import { attemptXp } from './xp.ts';
import type { SavedWord } from './wordType.ts';

export const wordSkills = ['meaning', 'recall', 'usage', 'later'] as const;
export type WordSkill = (typeof wordSkills)[number];
export type SkillResult = 'first' | 'retry' | 'miss';
export type WordProgress = Partial<Record<WordSkill, SkillResult>> & { readyForLater?: true };
export interface WordPracticeDay {
  day: string;
  lastSessionAt: number;
  skills: WordProgress;
  attempts: number;
  correct: number;
  xp: number;
}

export function drillSkill(kind: DrillKind): Exclude<WordSkill, 'later'> {
  if (kind === 'meaning' || kind === 'word') return 'meaning';
  if (kind === 'typing' || kind === 'context' || kind === 'card') return 'recall';
  return 'usage';
}

// Use the events we can actually observe. Flashcard ratings, lookups and
// aggregate XP cannot tell us what a learner typed or when they saw a prompt.
export function wordProgress(words: SavedWord[], sessions: PracticeSession[], now: number) {
  return wordActivity(words, sessions, now).skills;
}

// Use one chronological pass for both the current state and the timeline.
// Daily results only describe skills practiced that day. Previous results
// carry forward on the word, never into the next day's entry.
export function wordActivity(words: SavedWord[], sessions: PracticeSession[], now: number) {
  const saved = new Map(
    words.filter((w) => !w.deletedAt).map((w) => [practiceKey(w.word), w.savedAt]),
  );
  const skills = new Map<string, WordProgress>();
  const history = new Map<string, WordPracticeDay[]>();
  const learned = new Set<string>();
  const ordered = sessions
    .filter((session) => session.mode !== 'cards')
    .toSorted((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));
  // A retry still needs an independent success. Count missed skills only
  // within the recommendation window, while using older days for retention.
  // Keep the actual drill so a missed word form can be practiced as a word
  // form again, even though all usage drills share one skill.
  const pending = new Map<string, Partial<Record<WordSkill, DrillKind>>>();
  const recent = ordered.slice(-10);
  for (const [index, session] of ordered.entries()) {
    for (const attempt of session.attempts) {
      const at = attempt.at ?? session.startedAt;
      const day = studyDay(at);
      const key = practiceKey(attempt.word);
      const savedAt = saved.get(key);
      // A removed and re-saved word starts fresh.
      if (savedAt === undefined || savedAt > session.startedAt) continue;
      const state = skills.get(key) ?? {};
      const days = history.get(key) ?? [];
      let entry = days.at(-1);
      const firstToday = entry?.day !== day;
      if (!entry || firstToday) {
        entry = {
          day,
          lastSessionAt: at,
          skills: {},
          attempts: 0,
          correct: 0,
          xp: 0,
        };
        days.push(entry);
        history.set(key, days);
      }
      entry.lastSessionAt = at;
      entry.attempts++;
      entry.xp += attemptXp(attempt);
      const skill = drillSkill(attempt.kind);
      const result = !attempt.correct ? 'miss' : attempt.retry ? 'retry' : 'first';
      state[skill] = result;
      entry.skills[skill] = result;
      // Only the first encounter of a later local day can show retention.
      // If a meaning question revealed the word first, this is ordinary recall.
      const later = skill === 'recall' && !attempt.retry && learned.has(key) && firstToday;
      if (later) {
        state.later = result;
        entry.skills.later = result;
      }
      if (index >= ordered.length - recent.length && !attempt.retry) {
        const missed = pending.get(key) ?? {};
        if (attempt.correct) {
          delete missed[skill];
          if (later) delete missed.later;
        } else {
          missed[skill] = attempt.kind;
          if (later) missed.later = attempt.kind;
        }
        pending.set(key, missed);
      }
      if (attempt.correct) {
        entry.correct++;
        learned.add(key);
      }
      skills.set(key, state);
    }
  }
  const today = studyDay(now);
  for (const key of learned) {
    if (history.get(key)!.at(-1)!.day < today) skills.get(key)!.readyForLater = true;
  }
  const revisit = activePracticeStats(recent.reverse(), words).flatMap((row) => {
    const key = practiceKey(row.word);
    const missed = pending.get(key);
    return missed && Object.keys(missed).length
      ? [{ ...row, missed, readyForLater: !!skills.get(key)?.readyForLater }]
      : [];
  });
  return { skills, history, revisit };
}

// Opening Studio can offer an early review. Advancing from a finished word
// should stop once there are no new or due words left.
export function focusWord(
  words: SavedWord[],
  now = Date.now(),
  previous?: string | ReadonlySet<string>,
): SavedWord | undefined {
  const seen = typeof previous === 'string' ? new Set([previous]) : previous;
  let next: SavedWord | undefined;
  let rank = Infinity;
  let time = Infinity;
  for (const item of words) {
    if (item.deletedAt || seen?.has(practiceKey(item.word))) continue;
    const srs = getWordSRS(item, now);
    const priority = srs.status === 'new' ? 1 : srs.dueAt <= now ? 0 : 2;
    if (seen && priority === 2) continue;
    const ordered = priority === 1 ? -item.savedAt : srs.dueAt;
    if (priority < rank || (priority === rank && ordered < time)) {
      rank = priority;
      time = ordered;
      next = item;
    }
  }
  return next;
}

export const MAX_FOCUS_WORDS = 3;

// Keep the current exercise, even if grading its first question already
// moved the review date. Never fill a short set with future reviews.
export function focusSet(words: SavedWord[], current: SavedWord, now: number) {
  const set = [current];
  const seen = new Set([practiceKey(current.word)]);
  while (set.length < MAX_FOCUS_WORDS) {
    const next = focusWord(words, now, seen);
    if (!next) break;
    set.push(next);
    seen.add(practiceKey(next.word));
  }
  return set;
}
