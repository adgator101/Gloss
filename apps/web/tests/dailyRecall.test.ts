import assert from 'node:assert/strict';
import test from 'node:test';
import { type PracticeSession, type SavedWord } from '@gloss/core';
import { dailyRecall } from '../src/dailyRecall.ts';

const now = new Date(2026, 11, 28, 12).getTime();
const day = 86_400_000;
const words = ['arc', 'breeze', 'cedar', 'dawn'].map(
  (word): SavedWord => ({
    word,
    savedAt: now - 3 * day,
    phonetic: null,
    definition: word,
    partOfSpeech: 'noun',
  }),
);
const attempts: PracticeSession['attempts'] = [
  { word: 'arc', correct: true, kind: 'typing', retry: false },
  { word: 'ARC', correct: true, kind: 'typing', retry: false },
  { word: 'breeze', correct: false, kind: 'context', retry: false },
  { word: 'breeze', correct: true, kind: 'context', retry: true },
  { word: 'cedar', correct: true, kind: 'meaning', retry: false },
  { word: 'dawn', correct: false, kind: 'typing', retry: false },
];
const saved: PracticeSession = { id: 'fixture', mode: 'daily', startedAt: now - 10, attempts };

test('daily stars count distinct recalls from lessons and retries without awarding recognition', () => {
  const board = dailyRecall(words, [saved], now);
  assert.deepEqual(board, { earned: 2, goal: 3, remaining: [words[2]] });
  assert.equal(dailyRecall(words, [saved], now + day).earned, 0);
  assert.equal(dailyRecall(words.slice(0, 2), [saved], now).remaining.length, 0);
});

test('a removed word and a previous version of a saved word cannot earn stars', () => {
  const revised = [
    { ...words[0], deletedAt: now - 1 },
    { ...words[1], savedAt: now - 1 },
  ];
  assert.deepEqual(dailyRecall(revised, [saved], now), {
    goal: 1,
    earned: 0,
    remaining: [revised[1]],
  });
  assert.deepEqual(dailyRecall([], [], now), { goal: 0, earned: 0, remaining: [] });
});

test('an answer after local midnight belongs to the new day, even in an open session', () => {
  const session = {
    ...saved,
    startedAt: now - day,
    attempts: [{ ...attempts[0], at: now }, attempts[1]],
  };
  assert.equal(dailyRecall(words, [session], now).earned, 1);
  assert.equal(dailyRecall(words, [session], now - day).earned, 1);
});
