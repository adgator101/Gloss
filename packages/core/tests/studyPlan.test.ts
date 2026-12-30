import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSRS, firstWords, studyPlan, type SavedWord } from '../src/index.ts';

const now = 1000;
function word(name: string, savedAt: number, dueAt?: number): SavedWord {
  return {
    word: name,
    phonetic: null,
    definition: 'a word',
    partOfSpeech: 'noun',
    savedAt,
    srs: dueAt === undefined ? undefined : { ...createInitialSRS(now), status: 'review', dueAt },
  };
}
test('a practice plan prioritizes due words and never prints the answer as a recent capture', () => {
  const overdue = word('overdue', 1, 100);
  const newer = word('another', 9, 999);
  const fresh = word('new', 12);
  const later = word('later', 4, 2000);
  const deleted = { ...word('gone', 50), deletedAt: 500 };
  assert.deepEqual(
    studyPlan([newer, deleted, fresh, overdue, later], now, [{ ...fresh, word: 'NEW' }]),
    {
      due: 2,
      fresh: 1,
      practiced: 0,
      next: overdue,
      recent: [later],
    },
  );
  assert.equal(studyPlan([fresh, later], now).next, fresh);
  assert.equal(studyPlan([later], now).next, later);
  assert.equal(studyPlan([deleted], now).next, undefined);
});
test('the short list matches a stable full sort for a 10,000-word library', () => {
  const words = Array.from({ length: 10000 }, (_, i) =>
    word('word' + i, (i * 17) % 257, i % 2 ? 200 : 1500),
  );
  const available = words.filter((w) => w.srs!.dueAt > now);
  const sorted = available.toSorted((a, b) => b.savedAt - a.savedAt);
  const plan = studyPlan(words, now);
  assert.equal(plan.due, 5000);
  assert.deepEqual(plan.recent, sorted.slice(0, 4));
  assert.deepEqual(
    firstWords(words, 0, () => 0),
    [],
  );
});
