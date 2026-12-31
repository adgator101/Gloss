import { accounts } from '../../../packages/account/src/account.ts';
import { getWordSRS, isDueForReview, type SavedWord } from '@gloss/core';

const cloths = ['noun', 'verb', 'adjective', 'adverb'] as const;
export type Cloth = (typeof cloths)[number] | 'other';
export function clothFor(item: Pick<SavedWord, 'partOfSpeech'>): Cloth {
  const part = item.partOfSpeech.trim().toLowerCase();
  // “Pronoun” and “proverb” are not a noun and a verb.
  return cloths.find((name) => part === name || part.startsWith(name + ' ')) ?? 'other';
}

export const wordKey = (item: SavedWord) => item.word.trim().toLowerCase();

export const isDue = (item: SavedWord, now: number) =>
  getWordSRS(item, now).status !== 'new' && isDueForReview(item, now);

// Height is how long the word should stay in memory, on a log scale from one
// day to half a year. Thickness is how often it has been practiced.
export function bookSize(item: SavedWord, reviews?: number) {
  const srs = item.srs;
  const memory = Math.min(1, Math.log1p(srs?.interval ?? 0) / Math.log1p(180));
  const count = Math.max(reviews ?? 0, srs ? srs.repetitions + srs.lapses : 0);
  return {
    height: Math.round(136 + 104 * memory),
    width: Math.round(42 + Math.min(24, count * 2)),
  };
}

// The same two measures for a book lying on its side: length for how long the
// word should last, thickness for how much it has been practiced.
export function flatSize(item: SavedWord, reviews?: number) {
  const { height, width } = bookSize(item, reviews);
  return { part: (height - 136) / 104, thick: 46 + (width - 42) / 2 };
}

export function minutes(ms: number) {
  const total = Math.round(ms / 60_000);
  if (total < 1) return ms ? 'under a minute' : '0 min';
  return total < 60 ? total + ' min' : Math.floor(total / 60) + ' h ' + (total % 60) + ' min';
}

export const pages = [
  { id: 'today', title: 'Today' },
  { id: 'wordbook', title: 'Wordbook' },
  { id: 'progress', title: 'Progress' },
  ...(accounts ? [{ id: 'friends', title: 'Friends' } as const] : []),
] as const;
