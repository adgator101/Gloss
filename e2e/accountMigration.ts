import { chromium, expect } from '@playwright/test';
import {
  createSyncKey,
  DEFAULT_LEARNING_STATS,
  prepareLibraryWrite,
  sealSyncPayload,
  SYNC_SCHEMA_VERSION,
  type SyncPayload,
} from '@gloss/core';
import type { ApiStore } from '../apps/api/src/store.ts';
import { click, expectReady, testStudio } from './accountFixture.ts';

export async function accountMigration(store: ApiStore) {
  const browser = await chromium.launch({ channel: 'chromium', chromiumSandbox: !process.env.CI });
  const cleanup: Array<() => Promise<unknown>> = [() => browser.close()];
  try {
    const { login, errors } = await testStudio(store, cleanup, 'old-library');
    for (const partitioned of [true, false]) {
      const subject = partitioned ? 'old-records' : 'old-snapshot';
      const user = await store.upsertGoogleUser(subject, 'learner@example.com');
      const phrase = 'river snowy woods summer noon';
      const { key, recoveryKey } = await createSyncKey(user.id, phrase);
      const data: SyncPayload = {
        displayName: 'Juniper',
        savedWords: [
          {
            word: 'lantern',
            phonetic: null,
            definition: 'A portable light',
            partOfSpeech: 'noun',
            savedAt: 12,
          },
        ],
        stats: DEFAULT_LEARNING_STATS,
        meta: {
          schemaVersion: SYNC_SCHEMA_VERSION,
          deviceId: 'studio',
          strategy: 'lww',
          lastModifiedAt: Date.now(),
        },
      };
      if (partitioned) {
        const { envelope, patch } = await prepareLibraryWrite(data, key, 1);
        const { payload, ...header } = envelope;
        await store.putLibrary(
          user.id,
          0,
          { index: payload, header: JSON.stringify(header) },
          patch,
        );
      } else {
        await store.putLibrary(user.id, 0, await sealSyncPayload(data, key));
      }
      const before = await store.getLibrary(user.id);
      const page = await browser.newPage();
      const sent: string[] = [];
      page.on('request', (req) => {
        if (req.postData()) sent.push(req.postData()!);
      });
      await login(page, subject, '/account');
      await expect(page.getByRole('heading', { name: 'Update your wordbook' })).toBeVisible();
      await page.getByLabel('Passphrase', { exact: true }).fill('wrong password');
      await click(page, 'Update and continue');
      await expect(page.getByRole('alert')).toContainText('Could not open');
      expect(await store.getLibrary(user.id)).toEqual(before);
      if (partitioned) await page.getByLabel('Passphrase', { exact: true }).fill(phrase);
      else {
        await click(page, 'Use recovery key');
        await page.getByLabel('Recovery key', { exact: true }).fill(recoveryKey);
      }
      await click(page, 'Update and continue');
      await expectReady(page);
      await expect(page.getByRole('heading', { name: 'Juniper' })).toBeVisible();
      const migrated = await store.getLibrary(user.id);
      expect(migrated?.version).toBe(2);
      expect(migrated?.records?.filter(({ kind }) => kind === 'word')).toHaveLength(1);
      expect(JSON.stringify(migrated)).not.toMatch(/Juniper|lantern|passphraseWrap|recoveryWrap/);
      expect(sent.some((body) => body.includes(phrase) || body.includes(recoveryKey))).toBe(false);
      await page.close();
      const fresh = await browser.newPage();
      await login(fresh, subject, '/account');
      await expectReady(fresh);
      await expect(fresh.getByRole('heading', { name: 'Juniper' })).toBeVisible();
      await fresh.close();
    }
    expect(errors).toEqual([]);
  } finally {
    for (const close of cleanup.reverse()) await close();
  }
}
