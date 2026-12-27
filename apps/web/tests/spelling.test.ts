import assert from 'node:assert/strict';
import test from 'node:test';
import { spellingChange } from '../src/spelling.ts';

test('spelling feedback shows the changed part of a nearby spelling', () => {
  for (const [typed, expected, removed, added] of [
    ['gleen', 'glean', 'e', 'a'],
    ['harbur', 'harbour', '', 'o'],
    ['FRIENDD', 'friend', 'D', ''],
    ['freind', 'friend', 'ei', 'ie'],
    ['  cafe\u0301   au let ', 'café au lait', 'e', 'ai'],
    ['cant', 'can’t', '', '’'],
  ]) {
    const change = spellingChange(typed, expected)!;
    assert.equal(change.typed.change, removed);
    assert.equal(change.expected.change, added);
    const { before, after } = change.expected;
    assert.equal(before + added + after, expected);
  }
});

test('spelling feedback skips unrelated answers and differences already accepted by grading', () => {
  assert.equal(spellingChange('   ', 'glean'), undefined);
  assert.equal(spellingChange('people', 'glean'), undefined);
  assert.equal(spellingChange('conventional', 'confident'), undefined);
  assert.equal(spellingChange('cafe\u0301', 'café'), undefined);
  assert.equal(spellingChange('CAN’T', "can't"), undefined);
  assert.equal(spellingChange('a'.repeat(201), 'a'.repeat(200)), undefined);
});
