import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSyncKey,
  openSyncPayload,
  importEncryptedVault,
  prepareSync,
  readDrive,
  sealSyncPayload,
  writeDrive,
  mergeImport,
  mergeSyncPayloads,
  DEFAULT_LEARNING_STATS,
  DEFAULT_SETTINGS,
  type SyncPayload,
  type DriveSnapshot,
} from '../src/index.ts';

const owner = 'user-1';
const passphrase = 'a private garden';
const { key, recoveryKey } = await createSyncKey(owner, passphrase);
const word = {
  word: 'verdant',
  phonetic: null,
  partOfSpeech: 'adjective',
  definition: 'green',
  savedAt: 10,
  contextSentence: 'Her private garden',
  sourceUrl: 'https://private.example',
  notes: 'Personal thoughts',
};
const payload: SyncPayload = {
  meta: { deviceId: 'private-device', schemaVersion: 1, strategy: 'lww', lastModifiedAt: 22 },
  savedWords: [
    word,
    {
      word: 'deleted-name',
      savedAt: 10,
      phonetic: null,
      partOfSpeech: '',
      definition: 'Removed',
      deletedAt: 22,
      updatedAt: 22,
    },
  ],
  history: [{ word: 'looked-up', lookedUpAt: 12 }],
  settings: { ...DEFAULT_SETTINGS, theme: 'dark' },
  stats: { ...DEFAULT_LEARNING_STATS, totalReviews: 8 },
};
const content = await sealSyncPayload(payload, key);
const snapshot: DriveSnapshot = { version: 'file:11', format: 'encrypted', content };
const legacy: DriveSnapshot = {
  version: 'file:10',
  format: 'legacy',
  content: JSON.stringify(payload),
};
const fresh: DriveSnapshot = { version: 'new', format: 'new' };
const binding = { ownerId: owner, key };

test('Drive protects the entire sync record and returns non-extractable device keys', async () => {
  assert.doesNotMatch(
    content,
    /private|verdant|Personal|deleted-name|looked-up|totalReviews|theme|savedWords/,
  );
  assert.ok(!content.includes(recoveryKey));
  assert.equal(key.dek.extractable, false);
  for (const access of [{ passphrase }, { recoveryKey }, structuredClone(key)]) {
    const opened = await openSyncPayload(content, owner, access);
    assert.deepEqual(opened.data, payload);
    assert.equal(opened.key.dek.extractable, false);
  }
  const second = JSON.parse(await sealSyncPayload(payload, key));
  assert.notEqual(second.payload.iv, JSON.parse(content).payload.iv);
  assert.deepEqual(second.recoveryWrap, JSON.parse(content).recoveryWrap);
});

test('Drive rejects wrong credentials, another account, modified data and backup cross-use', async () => {
  await assert.rejects(createSyncKey(owner, 'too short'));
  await assert.rejects(openSyncPayload(content, owner, { passphrase: 'different secret' }));
  await assert.rejects(openSyncPayload(content, 'user-2', key));
  const bad = JSON.parse(content);
  const bytes = Buffer.from(bad.payload.ciphertext, 'base64');
  bytes[0] ^= 1;
  bad.payload.ciphertext = bytes.toString('base64');
  await assert.rejects(openSyncPayload(JSON.stringify(bad), owner, key));
  await assert.rejects(importEncryptedVault(content, { recoveryKey }));
  await assert.rejects(
    importEncryptedVault(content.replace('gloss-sync-vault', 'gloss-vault'), { recoveryKey }),
  );
  await assert.rejects(
    sealSyncPayload({ ...payload, savedWords: [{ ...word, definition: '' }] }, key),
  );
});

test('new vault creation and legacy migration require explicit setup for the current revision', async () => {
  const created = await prepareSync(payload, fresh, owner, { ...binding, setupVersion: 'new' });
  assert.equal(created.mode, 'encrypted');
  assert.equal((await openSyncPayload(created.content!, owner, key)).data.savedWords.length, 2);
  const local = { meta: payload.meta, savedWords: [{ ...word, word: 'local' }] };
  const migrated = await prepareSync(
    local,
    legacy,
    owner,
    { ...binding, setupVersion: 'file:10' },
    'push',
  );
  assert.equal(migrated.mode, 'migrate');
  const { data } = await openSyncPayload(migrated.content!, owner, { recoveryKey });
  assert.deepEqual(
    data.savedWords.map((w) => w.word),
    ['local', 'verdant', 'deleted-name'],
  );
  assert.deepEqual(data.history, payload.history);
  await assert.rejects(prepareSync(payload, legacy, owner, { ...binding, setupVersion: 'file:9' }));
  for (const source of [legacy, fresh]) {
    await assert.rejects(prepareSync(payload, source, owner, undefined, 'push'), /Unlock/);
    await assert.rejects(prepareSync(payload, source, owner, undefined, 'both'), /Unlock/);
  }
});

test('locked, missing, replaced and foreign vaults fail closed even for a forced push', async () => {
  for (const direction of ['push', 'both', 'pull'] as const) {
    await assert.rejects(prepareSync(payload, snapshot, owner, undefined, direction), /Unlock/);
    await assert.rejects(
      prepareSync(payload, legacy, owner, { ownerId: owner }, direction),
      /Unlock/,
    );
    await assert.rejects(prepareSync(payload, legacy, owner, binding, direction), /changed/);
    await assert.rejects(prepareSync(payload, fresh, owner, binding, direction), /changed/);
    await assert.rejects(prepareSync(payload, snapshot, 'user-2', binding, direction), /account/);
  }
});

test('Studio merges edits and deletions, preserves extension data and avoids redundant uploads', async () => {
  const local = { meta: payload.meta, savedWords: [], stats: DEFAULT_LEARNING_STATS };
  const initial = await prepareSync(local, snapshot, owner, binding);
  assert.equal(initial.added, 1);
  assert.equal(initial.content, undefined);
  assert.deepEqual(initial.payload.settings, payload.settings);
  assert.deepEqual(initial.payload.history, payload.history);
  const updated = { ...local, savedWords: [{ ...word, deletedAt: 55 }] };
  const result = await prepareSync(updated, snapshot, owner, binding);
  const { data } = await openSyncPayload(result.content!, owner, key);
  assert.equal(data.savedWords[0].deletedAt, 55);
  assert.equal(data.settings?.theme, 'dark');
  assert.equal(data.stats?.totalReviews, 8);
  assert.equal((await prepareSync(updated, snapshot, owner, binding, 'pull')).content, undefined);
  assert.equal(mergeImport(data.savedWords, [word]).merged[0].deletedAt, undefined);
  const crowded = Array.from({ length: 500 }, (_, i) => ({ ...word, word: 'local' + i }));
  await assert.rejects(
    prepareSync({ ...local, savedWords: crowded }, snapshot, owner, binding),
    /500/,
  );
});

test('Drive stops on stale versions, duplicates, unknown markers and plaintext downgrades', async (t) => {
  const file = { id: 'file', version: '11', appProperties: { glossVault: '1' } };
  let files: unknown[] = [file];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.method, undefined);
    assert.match(url, /spaces=appDataFolder/);
    return Response.json({ files });
  });
  await assert.rejects(writeDrive('test', owner, 'file:10', content), /changed/);
  await assert.rejects(writeDrive('test', owner, 'file:11', legacy.content!, 'legacy'), /Unlock/);
  files = [file, file];
  await assert.rejects(readDrive('test', owner), /one Drive/);
  files = [{ ...file, appProperties: { glossVault: '9' } }];
  await assert.rejects(readDrive('test', owner), /version/);
  files = [{ id: 'file', version: '10' }];
  assert.deepEqual(await readDrive('test', owner), { version: 'file:10', format: 'legacy' });
  await assert.rejects(writeDrive('test', owner, 'file:10', content), /extension/);
});

test('extension can migrate the current file and hosted reads can then retrieve it', async (t) => {
  let migrated = false;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.includes('alt=media')) return new Response(migrated ? content : legacy.content);
    if (url.includes('/upload/')) {
      assert.equal(init.method, 'PATCH');
      assert.match(String(init.body), /"glossVault":"1"/);
      assert.doesNotMatch(String(init.body), /verdant|Personal|private/);
      migrated = true;
      return Response.json({ id: 'file', version: '11' });
    }
    const file = migrated
      ? { id: 'file', version: '11', appProperties: { glossVault: '1' } }
      : { id: 'file', version: '10' };
    return Response.json({ files: [file] });
  });
  assert.deepEqual(await readDrive('test', owner, true), legacy);
  await writeDrive('test', owner, 'file:10', content, 'migrate');
  assert.deepEqual(await readDrive('test', owner), snapshot);
});
test('removed words lose private fields and clearing lookup history survives a merge', () => {
  const empty = {
    ...payload,
    meta: { ...payload.meta, historyClearedAt: 1000 },
    history: [],
    savedWords: [{ ...word, deletedAt: 1000, updatedAt: 1000 }],
  };
  const remote = {
    ...payload,
    savedWords: [word],
    history: [
      { word: 'private', lookedUpAt: 900 },
      { word: 'new', lookedUpAt: 1100 },
    ],
  };
  for (const [a, b] of [
    [empty, remote],
    [remote, empty],
  ]) {
    const { payload: merged } = mergeSyncPayloads(a, b);
    assert.deepEqual(
      merged.history?.map((item) => item.word),
      ['new'],
    );
    assert.equal(merged.savedWords[0].deletedAt, 1000);
    assert.doesNotMatch(JSON.stringify(merged.savedWords), /private|Personal/);
  }
});
