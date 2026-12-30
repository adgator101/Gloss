import {
  createSyncKey,
  DEFAULT_LEARNING_STATS,
  openLibrary,
  prepareLibraryWrite,
  updateStatsAfterLookup,
} from '@gloss/core';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { ApiStore } from '../apps/api/src/store.ts';
import { startFixture } from '../apps/api/tests/suite.ts';

export async function syncLookups(store: ApiStore, t: TestContext) {
  const fixture = await startFixture(store);
  try {
    const Cookie = await fixture.signIn('sync-test', 'sync@example.test');
    const user = await store.upsertGoogleUser('sync-test', 'sync@example.test');
    const headers = {
      Cookie,
      Origin: 'https://studio.example.com',
      'Content-Type': 'application/json',
    };
    const url = fixture.base + '/v1/library';
    const { key } = await createSyncKey(user.id, 'test passphrase only');
    const stamp = Date.UTC(2026, 11, 28, 12);
    const first = await prepareLibraryWrite(
      {
        savedWords: Array.from({ length: 10000 }, (_, i) => ({
          word: 'word' + i,
          phonetic: null,
          definition: 'A portable light',
          partOfSpeech: 'noun',
          savedAt: stamp,
        })),
        stats: updateStatsAfterLookup(DEFAULT_LEARNING_STATS, stamp),
        meta: { schemaVersion: 1, deviceId: 'studio', lastModifiedAt: stamp, strategy: 'lww' },
      },
      key,
      1,
    );
    async function put(body: string) {
      const response = await fetch(url, { method: 'PUT', headers, body });
      assert.equal(response.status, 200);
      return response.json();
    }
    assert.deepEqual(await put(JSON.stringify(first.request)), { version: 1 });
    let last = first;
    const timings: number[] = [];
    for (let count = 1; count <= 10; count++) {
      const start = performance.now();
      const now = stamp + 1000 * count;
      const data = last.data;
      last = await prepareLibraryWrite(
        {
          ...data,
          history: [{ word: 'lantern', count, lookedUpAt: now }],
          stats: updateStatsAfterLookup(data.stats!, now),
          meta: { ...data.meta, lastModifiedAt: now },
        },
        key,
        count + 1,
        last.baseline,
      );
      const body = JSON.stringify(last.request);
      assert.ok(Buffer.byteLength(body) < 5000);
      assert.deepEqual(await put(body), { version: count + 1 });
      timings.push(performance.now() - start);
    }
    timings.sort((a, b) => a - b);
    t.diagnostic(
      'Local lookup preparation through PUT response, 10 runs, median ' +
        ((timings[4] + timings[5]) / 2).toFixed(1) +
        ' ms',
    );
    const changes = await store.getLibrary(user.id, 1);
    assert.deepEqual(changes?.records?.map((r) => r.kind).sort(), ['day', 'history', 'stats']);
    const restored = await openLibrary(
      changes!.envelope,
      changes!.records!,
      11,
      user.id,
      key,
      first.baseline,
    );
    assert.equal(restored.data.savedWords, first.data.savedWords);
    assert.deepEqual(restored.data, last.data);
  } finally {
    await fixture.close();
  }
}
