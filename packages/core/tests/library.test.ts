import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  createSyncKey,
  DEFAULT_LEARNING_STATS,
  openLibrary,
  openSyncPayload,
  prepareLibraryWrite,
  sealSyncPayload,
  sealLibraryValue,
  updateStatsAfterLookup,
  type SyncPayload,
} from '@gloss/core';

const owner = crypto.randomUUID();
const word = {
  word: 'lantern',
  phonetic: null,
  definition: 'A portable light',
  partOfSpeech: 'noun',
  savedAt: 12,
};
const data: SyncPayload = {
  displayName: 'Juniper',
  savedWords: [word, { ...word, word: 'lamp' }],
  stats: updateStatsAfterLookup(DEFAULT_LEARNING_STATS, 1000),
  practice: [
    {
      id: 's1',
      mode: 'cards',
      startedAt: 55,
      attempts: [{ word: 'lamp', kind: 'card', correct: true, retry: false }],
    },
  ],
  meta: { schemaVersion: 1, deviceId: 'studio', lastModifiedAt: 1000, strategy: 'lww' },
};
const passphrase = 'an example passphrase';

it('converts a legacy library, restores by recovery key, then applies a partial response in index order', async () => {
  const { key, recoveryKey } = await createSyncKey(owner, passphrase);
  const old = await openSyncPayload(await sealSyncPayload(data, key), owner, { passphrase });
  const first = await prepareLibraryWrite(old.data, old.key, 2);
  assert.deepEqual(first.patch.insert.map((r) => r.kind).sort(), [
    'day',
    'session',
    'stats',
    'word',
    'word',
  ]);
  const index = JSON.stringify(first.envelope);
  assert.doesNotMatch(
    JSON.stringify({ index, patch: first.patch }),
    /Juniper|lantern|portable light/,
  );
  const opened = await openLibrary(index, first.patch.insert.toReversed(), 2, owner, {
    recoveryKey,
  });
  assert.deepEqual(opened.data, data);
  const next = {
    ...data,
    savedWords: data.savedWords.toReversed(),
    stats: updateStatsAfterLookup(data.stats!, 2000),
  };
  const edit = await prepareLibraryWrite(next, opened.key, 3, opened.baseline);
  for (const changes of [edit.patch.insert, edit.patch.remove])
    assert.deepEqual(changes.map((r) => r.kind).sort(), ['day', 'stats']);
  const changed = await openLibrary(
    JSON.stringify(edit.envelope),
    edit.patch.insert,
    3,
    owner,
    key,
    opened.baseline,
  );
  assert.deepEqual(changed.data, next);
  const unchanged = await prepareLibraryWrite(next, key, 4, changed.baseline);
  assert.deepEqual(unchanged.patch, { insert: [], remove: [] });
});

it('rejects missing, extra, duplicated, misclassified or damaged rows and an incorrect account or revision', async () => {
  const { key } = await createSyncKey(owner, passphrase);
  const { envelope, patch } = await prepareLibraryWrite(data, key, 1);
  const [first, ...rest] = patch.insert;
  const read = (rows = patch.insert, version = 1, id = owner) =>
    openLibrary(JSON.stringify(envelope), rows, version, id, key);
  await assert.rejects(read(rest));
  await assert.rejects(read([...rest, first, first]));
  await assert.rejects(read([...patch.insert, { ...first, iv: 'a'.repeat(16) }]));
  await assert.rejects(read([{ ...first, kind: 'day' }, ...rest]));
  await assert.rejects(read([{ ...first, ciphertext: 'a'.repeat(24) }, ...rest]));
  await assert.rejects(read(undefined, 2));
  await assert.rejects(read(undefined, 1, crypto.randomUUID()));
});

it('a lookup in a 10,000 word collection reuses word pages and only writes history, day and totals', async () => {
  const { key } = await createSyncKey(owner, passphrase);
  const stamp = Date.UTC(2026, 11, 28, 12);
  const stats = updateStatsAfterLookup(DEFAULT_LEARNING_STATS, stamp);
  const full: SyncPayload = {
    savedWords: Array.from({ length: 10_000 }, (_, i) => ({
      ...word,
      word: 'word' + i,
      savedAt: stamp,
    })),
    stats,
    meta: { schemaVersion: 1, deviceId: 'studio', lastModifiedAt: stamp, strategy: 'lww' },
  };
  const first = await prepareLibraryWrite(full, key, 1);
  const next = {
    ...full,
    stats: updateStatsAfterLookup(stats, stamp + 1000),
    history: [{ word: 'lantern', count: 1, lookedUpAt: stamp + 1000 }],
    meta: { ...full.meta, lastModifiedAt: stamp + 1000 },
  };
  const changed = await prepareLibraryWrite(
    { ...next, savedWords: first.data.savedWords },
    key,
    2,
    first.baseline,
  );
  const { patch, request } = changed;
  assert.equal(changed.baseline.sections.word, first.baseline.sections.word);
  assert.doesNotMatch(JSON.stringify(request), /passphraseWrap|recoveryWrap|kdf|lantern/);
  assert.deepEqual(patch.insert.map((r) => r.kind).sort(), ['day', 'history', 'stats']);
  assert.equal(patch.remove.length, 2);
  // Include the encrypted index in the total transferred, not just the changed rows.
  const bytes = (body: unknown) => Buffer.byteLength(JSON.stringify(body));
  const before = bytes({
    expectedVersion: 1,
    envelope: JSON.parse(await sealSyncPayload(next, key)),
  });
  const after = bytes(request);
  assert.ok(after < 5000);
  console.log('Lookup PUT bytes', { before, after, records: bytes(patch) });
  assert.ok(bytes(patch) < 2000);
  assert.ok(after < before / 5, `lookup PUT was ${after} bytes, legacy PUT was ${before}`);
});

it('reuses untouched pages for a prepend and an edit, then restores without a local cache', async () => {
  const { key, recoveryKey } = await createSyncKey(owner, passphrase);
  const words = Array.from({ length: 400 }, (_, i) => ({ ...word, word: 'item' + i }));
  const first = await prepareLibraryWrite({ ...data, savedWords: words }, key, 1);
  const savedWords = [word, ...first.data.savedWords];
  savedWords[210] = { ...savedWords[210], notes: 'a small change' };
  const edit = await prepareLibraryWrite({ ...data, savedWords }, key, 2, first.baseline);
  assert.deepEqual(edit.patch.insert.map((r) => r.kind).sort(), ['page', 'page', 'word', 'word']);
  assert.equal(edit.patch.remove.filter((r) => r.kind === 'page').length, 2);
  const encrypted = JSON.stringify(edit.envelope);
  const delta = await openLibrary(encrypted, edit.patch.insert, 2, owner, key, first.baseline);
  assert.deepEqual(delta.data.savedWords, savedWords);
  const removed = new Set(edit.patch.remove.map((r) => r.iv));
  const all = [...first.patch.insert.filter((r) => !removed.has(r.iv)), ...edit.patch.insert];
  const restored = await openLibrary(encrypted, all.toReversed(), 2, owner, { recoveryKey });
  assert.deepEqual(restored.data, delta.data);
  await assert.rejects(
    openLibrary(
      encrypted,
      all.filter((r) => r.kind !== 'page'),
      2,
      owner,
      key,
    ),
  );
  await assert.rejects(
    openLibrary(
      encrypted,
      edit.patch.insert.filter((r) => r.kind !== 'page'),
      2,
      owner,
      key,
      first.baseline,
    ),
  );
  await assert.rejects(prepareLibraryWrite(delta.data, key, 4, delta.baseline));
  assert.throws(() => {
    delta.data.savedWords[0].word = 'wrong';
  }, TypeError);
  const deleted = await prepareLibraryWrite(
    { ...delta.data, savedWords: [] },
    key,
    3,
    delta.baseline,
  );
  assert.equal(deleted.patch.remove.filter((r) => r.kind === 'page').length, 4);
  assert.deepEqual(
    (await openLibrary(JSON.stringify(deleted.envelope), [], 3, owner, key, delta.baseline)).data
      .savedWords,
    [],
  );
});

it('upgrades a flat index with inline history without rewriting its word rows', async () => {
  const { key } = await createSyncKey(owner, passphrase);
  const savedWords = Array.from({ length: 256 }, (_, i) => ({ ...word, word: 'legacy' + i }));
  const history = [{ word: 'lamp', count: 1, lookedUpAt: 1000 }];
  const first = await prepareLibraryWrite({ meta: data.meta, savedWords }, key, 1);
  const flat = {
    version: 1,
    profile: { meta: data.meta, history },
    word: first.baseline.sections.word.rows.map((r) => r.iv),
  };
  const payload = await sealLibraryValue(key, 'library-index', JSON.stringify(flat));
  const words = first.patch.insert.filter((r) => r.kind === 'word');
  const old = await openLibrary(
    JSON.stringify({ ...first.envelope, payload }),
    words,
    1,
    owner,
    key,
  );
  const next = await prepareLibraryWrite(old.data, key, 2, old.baseline);
  assert.deepEqual(next.patch.insert.map((r) => r.kind).sort(), ['history', 'page', 'page']);
  assert.deepEqual(next.patch.remove, []);
  const restored = await openLibrary(
    JSON.stringify(next.envelope),
    [...words, ...next.patch.insert],
    2,
    owner,
    { passphrase },
  );
  assert.deepEqual(restored.data, { meta: data.meta, savedWords, history });
});
