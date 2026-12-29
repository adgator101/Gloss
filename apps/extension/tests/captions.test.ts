import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  captionWords,
  choose,
  LineClock,
  phraseIn,
  spanOf,
} from '../src/services/captionService.ts';

test('two words in a caption select the phrase between them', () => {
  const words = captionWords('- Well, let’s break the ice, shall we? ♪');
  assert.equal(words.length, 7);
  let span = spanOf(words, 'ice');
  assert.deepEqual(span, [4, 4]);
  span = choose(span, 2);
  assert.equal(phraseIn(words, span), 'break the ice');
  // A word inside the phrase starts again from there.
  assert.deepEqual(choose(span, 3), [3, 3]);
  // A repeated word is ambiguous, so the reader picks both ends.
  assert.equal(spanOf(captionWords('the cat and the dog'), 'the'), undefined);
  // Too far away to be one phrase.
  assert.deepEqual(choose([0, 0], 9), [9, 9]);
});

test('a line keeps the time it appeared while it grows and scrolls up', () => {
  const clock = new LineClock();
  clock.update([], 10);
  clock.update([], 11);
  clock.update(['I had to'], 12);
  clock.update(['I had to put up'], 12.25);
  clock.update(['I had to put up with it', 'for'], 13.5);
  assert.deepEqual(clock.visible, [
    { text: 'I had to put up with it', start: 12 },
    { text: 'for', start: 13.5 },
  ]);
  clock.update(['for a year'], 14.5);
  assert.deepEqual(clock.visible, [{ text: 'for a year', start: 13.5 }]);
});

test('a line met halfway after a seek has no start, and one heard before does', () => {
  const clock = new LineClock();
  clock.update([], 1);
  clock.update([], 2);
  clock.update(['We broke the ice.'], 3);
  clock.update([], 5);
  // Jump into the middle of a line that was never seen starting.
  clock.update([], 60);
  clock.update(['Somewhere else.'], 60.2);
  assert.equal(clock.visible[0].start, undefined);
  clock.update(['Somewhere else.'], 61.4);
  assert.equal(clock.visible[0].start, undefined);
  // Jump back to the first line.
  clock.update(['We broke the ice.'], 3.4);
  assert.equal(clock.visible[0].start, 3);
});
