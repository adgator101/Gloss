import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LEARNING_STATS,
  DEFAULT_SETTINGS,
  normalizeDatamuse,
  normalizeFreeDictionary,
  normalizeWiktionary,
  parseSyncPayload,
  mergeSavedWords,
  parseImportedWords,
} from '@gloss/core';

it('validates nested sync data and rejects unsupported versions', () => {
  const saved = {
    word: 'dawn',
    phonetic: null,
    definition: 'daybreak',
    partOfSpeech: 'noun',
    savedAt: 42,
  };
  const payload = {
    savedWords: [saved],
    stats: DEFAULT_LEARNING_STATS,
    settings: DEFAULT_SETTINGS,
    meta: { schemaVersion: 1, deviceId: 'local', strategy: 'lww', lastModifiedAt: 42 },
  };
  assert.deepEqual(parseSyncPayload(payload), payload);
  for (const patch of [
    { meta: { ...payload.meta, schemaVersion: 2 } },
    { savedWords: [{ ...saved, tags: [1] }] },
    { savedWords: [{ ...saved, srs: { status: 'unrecognized' } }] },
    { history: [null] },
    { settings: { ...DEFAULT_SETTINGS, autoSync: 'true' } },
    { stats: { ...DEFAULT_LEARNING_STATS, totalReviews: -3 } },
  ])
    assert.equal(parseSyncPayload({ ...payload, ...patch }), null);
  assert.equal(parseImportedWords(JSON.stringify([{ ...saved, savedAt: 1e28 }])).words.length, 0);
  const deleted = { ...saved, deletedAt: 50 };
  assert.deepEqual(mergeSavedWords([deleted], [saved]).merged, [
    { ...deleted, definition: 'Removed', partOfSpeech: '', updatedAt: 50 },
  ]);
  const newer = { ...saved, updatedAt: 51 };
  assert.deepEqual(mergeSavedWords([deleted], [newer]).merged, [newer]);
});

it('normalizes each dictionary source and rejects unusable response shapes', () => {
  const lookup = normalizeFreeDictionary('sun', [
    {
      word: 'sun',
      phonetics: [{ audio: 'javascript:alert(1)' }],
      meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'a star' }] }],
    },
  ]);
  assert.equal(lookup.status, 'found');
  assert.equal(lookup.entries[0].phonetics[0].audio, undefined);
  const wiki = normalizeWiktionary('sun', {
    en: [
      {
        partOfSpeech: 'Noun',
        definitions: [{ definition: 'a <b>star</b>', examples: ['the &quot;sun&quot;'] }],
      },
    ],
  });
  assert.equal(wiki?.[0].meanings[0].definitions[0].example, 'the "sun"');
  const dm = normalizeDatamuse('sun', [
    { word: 'sun', defs: ['n\ta star'] },
    { word: 'son' },
    { word: 'Son' },
  ]);
  assert.deepEqual(dm.suggestions, ['son']);
  assert.equal(dm.entries?.[0].meanings[0].partOfSpeech, 'noun');
  assert.throws(() => normalizeFreeDictionary('sun', [null]));
  assert.throws(() => normalizeWiktionary('sun', { en: 'not an array' }));
  assert.throws(() => normalizeDatamuse('sun', [{ word: 'sun', defs: [5] }]));
});
