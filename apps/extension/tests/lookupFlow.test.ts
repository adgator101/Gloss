import { it } from 'node:test';
import assert from 'node:assert/strict';
import type { ExtensionMessage, FetchWordResponse, SavedWord } from '@gloss/core';
import { entryToSavedWord, upsertSavedWords } from '../src/services/wordService.ts';
import { resolveTtsLang } from '../src/services/ttsService.ts';

it('records one lookup per request, including after a popup restarts, without caching an accent preference', async (t) => {
  let receive: (
    message: ExtensionMessage,
    sender: { id: string },
    reply: (result: FetchWordResponse) => void,
  ) => void;
  const stored: Record<string, unknown> = {};
  const event = { addListener() {} };
  const id = 'test-extension';
  Object.assign(globalThis, {
    chrome: {
      runtime: {
        id,
        onInstalled: event,
        getURL: (path: string) => 'moz-extension://test/' + path,
        onMessage: {
          addListener(listener: typeof receive) {
            receive = listener;
          },
        },
      },
      contextMenus: { onClicked: event },
      commands: { onCommand: event },
      tabs: {},
      storage: {
        local: {
          async get() {
            return structuredClone(stored);
          },
          async set(patch: Record<string, unknown>) {
            Object.assign(stored, structuredClone(patch));
          },
        },
      },
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'chrome'));
  const api = t.mock.method(globalThis, 'fetch', async () =>
    Response.json([
      {
        word: 'schedule',
        phonetic: '/default/',
        phonetics: ['uk', 'us', 'au'].map((accent) => ({
          text: '/' + accent + '/',
          audio: 'https://example.org/schedule-' + accent + '.mp3',
        })),
        meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'a plan' }] }],
      },
    ]),
  );
  const { canSend } = await import('../src/services/background.ts');
  const studio = {
    id,
    tab: { id: 4 },
    frameId: 0,
    url: 'moz-extension://test/studio/index.html#sync',
  } as chrome.runtime.MessageSender;
  for (const action of ['auth_sign_in', 'auth_get_state', 'sync_now', 'sync_inspect']) {
    assert.ok(canSend(action, studio));
    for (const sender of [
      { id },
      { ...studio, id: 'foreign' },
      { ...studio, url: 'https://site.example/' },
      { ...studio, frameId: 1 },
      { ...studio, url: studio.url!.split('#')[0] + '.other' },
    ]) {
      assert.ok(!canSend(action, sender));
    }
  }
  assert.ok(!canSend('cache_clear', studio));
  assert.ok(canSend('cache_clear', { id, url: 'moz-extension://test/index.html' }));
  assert.ok(!canSend('sync_inspect', { id, url: 'moz-extension://test/index.html' }));
  const fetchWord = (requestId: number, preferredAccent: 'uk' | 'us' | 'au' | 'any') =>
    new Promise<FetchWordResponse>((resolve) =>
      receive(
        { action: 'fetch_word', requestId, text: 'schedule', preferredAccent },
        { id },
        resolve,
      ),
    );
  const us = await fetchWord(8, 'us');
  assert.equal(us.cached, false);
  assert.ok(Array.isArray(us.data));
  assert.equal(us.data[0].phonetic, '/us/');
  assert.equal(entryToSavedWord(us.data[0]).audioUrl, 'https://example.org/schedule-us.mp3');
  const au = await fetchWord(1, 'au');
  assert.ok(au.cached && Array.isArray(au.data));
  assert.equal(entryToSavedWord(au.data[0]).accent, 'au');
  assert.equal(resolveTtsLang('au'), 'en-AU');
  assert.equal((stored.glossLearningStats as { totalLookups: number }).totalLookups, 2);
  const [history] = stored.glossHistoryEntries as { count: number; phonetic: string }[];
  assert.equal(history.count, 2);
  assert.equal(history.phonetic, '/au/');
  const any = await fetchWord(2, 'any');
  assert.ok(Array.isArray(any.data));
  assert.equal(any.data[0].phonetic, '/default/');
  assert.equal(any.data[0].phonetics[0].accent, 'uk');
  assert.equal(api.mock.callCount(), 1);

  api.mock.mockImplementation(async () => Response.json([], { status: 404 }));
  const missing = await new Promise<FetchWordResponse>((resolve) =>
    receive(
      { action: 'fetch_word', text: 'zzzznothing', contextSentence: 'An unknown zzzznothing.' },
      { id },
      resolve,
    ),
  );
  assert.equal(missing.ok, true);
  assert.ok(!Array.isArray(missing.data));
  assert.equal((stored.glossLearningStats as { totalLookups: number }).totalLookups, 3);
  assert.equal((stored.glossHistoryEntries as unknown[]).length, 1);

  const word = entryToSavedWord(any.data[0]);
  stored.savedWords = [word];
  const tooMany: SavedWord[] = Array.from({ length: 500 }, (_, i) => ({
    ...word,
    word: String(i),
  }));
  await assert.rejects(upsertSavedWords(tooMany), /500-word limit/);
  assert.deepEqual(stored.savedWords, [word]);
  const deletedAt = Date.now();
  stored.savedWords = [{ ...word, deletedAt, updatedAt: deletedAt }];
  const [restored] = await upsertSavedWords([word]);
  assert.equal(restored.deletedAt, undefined);
  assert.ok(restored.updatedAt! > deletedAt);
});

it('respects the context preference on bookmarks, right-click saves, history and re-saves', async (t) => {
  const { wordService } = await import('../src/services/wordService.ts');
  const stored: Record<string, unknown> = { settings: { saveContextSentence: false } };
  let settingsUnavailable = false;
  Object.assign(globalThis, {
    chrome: {
      runtime: { id: 'test' },
      storage: {
        local: {
          async get(key: string) {
            if (settingsUnavailable && key === 'settings') throw new Error('Unavailable');
            return structuredClone(stored);
          },
          async set(patch: Record<string, unknown>) {
            Object.assign(stored, structuredClone(patch));
          },
        },
      },
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'chrome'));
  const entry = { word: 'crescent', phonetics: [], meanings: [] };
  const meta = {
    sourceTitle: 'Reading list',
    sourceUrl: 'https://example.org/reading?session=private#details',
    contextSentence: 'A crescent moon rose.',
  };
  // A stale tab or context menu may still supply metadata.
  await wordService.recordLookup(entry.word, meta, { bookmark: entry });
  assert.equal((await wordService.getLearningStats()).totalLookups, 1);
  assert.equal((await wordService.getSavedWords()).length, 1);
  for (const item of [
    ...(await wordService.getSavedWords()),
    ...(await wordService.getLookupHistoryEntries()),
  ]) {
    assert.ok(!('sourceTitle' in item));
    assert.ok(!('sourceUrl' in item));
    assert.ok(!('contextSentence' in item));
  }
  await wordService.toggleSavedWord(entry);
  stored.settings = { saveContextSentence: true };
  const saved = await wordService.toggleSavedWord(entry, meta);
  assert.equal(saved.list[0].contextSentence, meta.contextSentence);
  assert.equal(saved.list[0].sourceUrl, 'https://example.org/reading');
  await wordService.recordLookup(entry.word, meta);
  assert.equal(
    (await wordService.getLookupHistoryEntries())[0].sourceUrl,
    'https://example.org/reading',
  );
  assert.equal(saved.list[0].sourceTitle, meta.sourceTitle);
  await wordService.toggleSavedWord(entry);
  settingsUnavailable = true;
  const revived = await wordService.toggleSavedWord(entry, meta);
  assert.equal(revived.list[0].sourceTitle, undefined);
  assert.equal(revived.list[0].contextSentence, undefined);
  assert.equal(revived.list[0].sourceUrl, undefined);
  const savedAt = revived.list[0].savedAt;
  await assert.rejects(wordService.removeSavedWord(entry.word, savedAt - 1), /changed/);
  assert.equal((await wordService.getSavedWords())[0].savedAt, savedAt);
  assert.deepEqual(await wordService.removeSavedWord(entry.word, savedAt), []);
  settingsUnavailable = false;
  await wordService.recordLookup('private', {
    sourceUrl: 'https://name:fixture@example.org/',
  });
  assert.equal((await wordService.getLookupHistoryEntries())[0].sourceUrl, undefined);
});
