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
  await import('../src/services/background.ts');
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
