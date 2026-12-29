import { practiceKey } from './practiceLog.ts';
import { getWordSRS } from './srsService.ts';
import { focusWord } from './wordProgress.ts';
import type { SavedWord } from './wordType.ts';

// The home screens only need a handful of entries. Keep the best in order,
// preserving the input order for ties, without sorting the entire wordbook.
type Order = (a: SavedWord, b: SavedWord) => number;
function offer(result: SavedWord[], word: SavedWord, limit: number, compare: Order) {
  const index = result.findIndex((item) => compare(word, item) < 0);
  if (index === -1) {
    if (result.length < limit) result.push(word);
  } else {
    result.splice(index, 0, word);
    if (result.length > limit) result.pop();
  }
}

export function firstWords(
  words: Iterable<SavedWord>,
  limit: number,
  compare: Order,
  include: (word: SavedWord) => boolean = () => true,
) {
  const result: SavedWord[] = [];
  for (const word of words) {
    if (!word.deletedAt && include(word)) offer(result, word, limit, compare);
  }
  return result;
}

const newest: Order = (a, b) => b.savedAt - a.savedAt;

export function studyPlan(words: SavedWord[], now: number, answers: SavedWord[] = []) {
  const hidden = new Set(answers.map((item) => practiceKey(item.word)));
  let due = 0;
  let fresh = 0;
  let practiced = 0;
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const recent: SavedWord[] = [];
  for (const item of words) {
    if (item.deletedAt) continue;
    const srs = getWordSRS(item, now);
    if (
      srs.lastReviewedAt !== undefined &&
      srs.lastReviewedAt >= midnight &&
      srs.lastReviewedAt <= now
    )
      practiced++;
    if (srs.status === 'new') fresh++;
    else if (srs.dueAt <= now) {
      due++;
      continue;
    }
    if (!hidden.size || !hidden.has(practiceKey(item.word))) offer(recent, item, 4, newest);
  }
  return { due, fresh, practiced, recent, next: focusWord(words, now) };
}
