import { tooltip } from './tooltip.ts';
import { resolve } from 'node:path';
import test from 'node:test';
import type { SavedWord } from '@gloss/core';
import { chromium, expect } from '@playwright/test';
import { accessibilityIssues } from './accessibility.ts';

function extensionContext() {
  const extension = resolve('apps/extension/dist');
  return chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    chromiumSandbox: !process.env.CI,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
}

test(
  'Chromium MV3 shares progress with the app and keeps sign-in in session storage',
  { timeout: 45_000 },
  async () => {
    const context = await extensionContext();
    try {
      context.setDefaultTimeout(6_000);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const origin = new URL(worker.url()).host;
      const popup = await context.newPage();
      await popup.emulateMedia({ reducedMotion: 'reduce' });
      const errors: string[] = [];
      context.on('weberror', (event) => errors.push(event.error().message));
      await popup.setViewportSize({ width: 400, height: 600 });
      await popup.goto(`chrome-extension://${origin}/index.html`);
      await popup.getByTitle('Open Gloss', { exact: true }).waitFor();
      await expect(popup.getByRole('heading', { name: 'Pick a word on any page' })).toBeVisible();
      expect(await accessibilityIssues(popup)).toEqual([]);
      const opened = context.waitForEvent('page');
      await popup.getByTitle('Open Gloss', { exact: true }).click();
      const studio = await opened;
      await expect(studio.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
      await worker.evaluate(() =>
        chrome.storage.local.set({
          savedWords: [
            {
              word: 'crescent',
              definition: 'A curved shape.',
              phonetic: null,
              partOfSpeech: 'noun',
              savedAt: Date.now(),
              contextSentence: 'A crescent moon rose.',
            },
          ],
          settings: { dailyReviewGoal: 5 },
        }),
      );
      await expect(studio.getByRole('button', { name: 'Practice crescent' })).toBeVisible();
      await studio.getByRole('button', { name: 'Start practice' }).click();
      await expect(studio.getByRole('heading', { name: 'crescent', exact: true })).toBeVisible();
      await expect(studio.locator('.word-focus mark')).toHaveText('crescent');
      const launcher = popup.getByRole('region', { name: 'Practice', exact: true });
      await expect(launcher.getByRole('heading')).toHaveText('1 new word');
      const launched = context.waitForEvent('page');
      await launcher.getByRole('button', { name: 'Start practice' }).click();
      const focused = await launched;
      await expect(focused.getByRole('heading', { name: 'crescent', exact: true })).toBeVisible();
      await expect(focused.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 1');
      await expect(focused.getByRole('navigation')).toHaveCount(0);
      expect(focused.url()).not.toContain('crescent');
      await focused.keyboard.press('Escape');
      await expect(focused.getByRole('heading', { level: 1 })).toHaveText('Practice');
      await focused.close();
      await expect(studio.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
        'max',
        '5',
      );
      await studio.getByRole('button', { name: 'Drive sync' }).click();
      await expect(studio.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
      await studio.getByRole('button', { name: 'Close', exact: true }).click();

      // Verify that bundled Studio is allowed to read account status but cannot
      // perform popup-only operations, even when both are open as normal tabs.
      const denied = await studio.evaluate(async () => {
        try {
          return await chrome.runtime.sendMessage({ action: 'get_stats' });
        } catch {
          return undefined;
        }
      });
      expect(denied).toBeFalsy();
      const allowed = await popup.evaluate(() =>
        chrome.runtime.sendMessage({ action: 'get_stats' }),
      );
      expect(allowed.ok).toBe(true);

      await studio.locator('nav a[href="#today"]').click();
      await studio.getByRole('button', { name: 'Edit daily goal' }).click();
      await studio.getByLabel('Reviews per day').fill('15');
      await studio.getByRole('button', { name: 'Save goal' }).click();
      await popup.bringToFront();
      await expect(launcher).toContainText('0 of 15 reviews today');
      expect(await accessibilityIssues(popup)).toEqual([]);
      const typing = await context.newPage();
      await typing.goto(`chrome-extension://${origin}/studio/index.html#typing`);
      await typing.getByLabel('Your answer').fill('crescent');
      await typing.getByRole('button', { name: 'Check answer' }).click();
      await expect(typing.getByRole('dialog').getByRole('status')).toContainText('+15 XP');
      await typing.getByRole('button', { name: 'See results' }).click();
      await typing.getByRole('button', { name: 'Done' }).click();
      await expect(studio.getByRole('banner')).toContainText('15 XP');
      await popup.bringToFront();
      await expect(launcher.getByRole('heading')).toHaveText('You’re caught up');
      const extra = context.waitForEvent('page');
      await launcher.getByRole('button', { name: 'Practice early' }).click();
      const early = await extra;
      await expect(early.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 1');
      expect(early.url()).not.toContain('crescent');
      await early.close();
      await popup.bringToFront();
      await expect(popup.getByRole('banner')).toContainText('15 XP');
      await expect(launcher).toContainText('1 of 15 reviews today');
      const local = await worker.evaluate(() =>
        chrome.storage.local.get(['glossLearningStats', 'glossPracticeVault', 'savedWords']),
      );
      expect(local.glossLearningStats).toMatchObject({
        totalReviews: 1,
        correctReviews: 1,
        dailyGoal: 15,
      });
      expect(local.glossPracticeVault).not.toContain('crescent');

      // A word that has come due is counted but never printed.
      await worker.evaluate(async () => {
        const { savedWords } = await chrome.storage.local.get('savedWords');
        await chrome.storage.local.set({
          savedWords: (savedWords as SavedWord[]).map((word) => ({
            ...word,
            srs: { ...word.srs!, dueAt: Date.now() - 1000 },
          })),
        });
      });
      await expect(launcher.getByRole('heading')).toHaveText('1 word to recall');
      await expect(popup.getByRole('main')).not.toContainText('crescent');

      await popup.getByRole('button', { name: 'Settings' }).click();
      expect(await accessibilityIssues(popup)).toEqual([]);
      await popup.getByText('Dark', { exact: true }).click();
      await expect(popup.locator('.popup')).toHaveAttribute('data-theme', 'dark');
      expect(await accessibilityIssues(popup)).toEqual([]);
      await popup.getByRole('button', { name: 'Back', exact: true }).click();
      expect(await accessibilityIssues(popup)).toEqual([]);

      await worker.evaluate(() =>
        chrome.storage.session.set({
          glossAuthToken: {
            accessToken: 'temporary-fixture-token',
            expiresAt: Date.now() + 600_000,
          },
          glossAuthState: {
            status: 'signed_in',
            user: { id: 'fixture', email: 'fixture@example.org' },
          },
        }),
      );
      await studio.bringToFront();
      await studio.getByRole('button', { name: 'Drive sync' }).click();
      await expect(studio.getByText('fixture@example.org')).toBeVisible();
      expect(
        await worker.evaluate(() => chrome.storage.local.get(['glossAuthState', 'glossAuthToken'])),
      ).toEqual({});
      await studio.getByRole('button', { name: 'Close', exact: true }).click();
      await worker.evaluate(() => chrome.storage.session.clear());
      await studio.getByRole('button', { name: 'Drive sync' }).click();
      await expect(studio.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  },
);

test(
  'a selected word travels from a page to the app, and private captures omit context',
  { timeout: 30_000 },
  async () => {
    const context = await extensionContext();
    try {
      context.setDefaultTimeout(6_000);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const origin = 'chrome-extension://' + new URL(worker.url()).host;
      // Use the production content script, messaging, normalizer and storage.
      // Substitute only a local document and a deterministic dictionary response.
      await context.route('https://reader.example/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>Evening notes</title>
      <p style="margin: 120px;font-size:24px">A <span>crescent</span> moon rose.</p>
      <p style="margin: 120px;font-size:24px">It cast a <span>sliver</span> of light.</p>`,
        }),
      );
      await worker.evaluate(() => {
        globalThis.fetch = async (input) => {
          const url = String(input);
          if (
            !/^https:\/\/api\.dictionaryapi\.dev\/api\/v2\/entries\/en\/(crescent|sliver)$/.test(
              url,
            )
          ) {
            throw new Error('Only the selected word should reach the dictionary');
          }
          const word = url.split('/').at(-1);
          return Response.json([
            {
              word,
              meanings: [
                {
                  partOfSpeech: 'noun',
                  definitions: [
                    { definition: word === 'crescent' ? 'A curved shape.' : 'A thin slice.' },
                  ],
                },
              ],
            },
          ]);
        };
      });
      const reader = await context.newPage();
      const popup = await context.newPage();
      const studio = await context.newPage();
      await popup.goto(origin + '/index.html');
      await studio.goto(origin + '/studio/index.html');
      await reader.goto('https://reader.example/chapter');
      await reader.locator('#gloss-extension-host').waitFor({ state: 'attached' });
      async function saveSelection(word: string) {
        await reader.bringToFront();
        await reader.getByText(word, { exact: true }).dblclick();
        const press = await tooltip(reader);
        await press('Explain selected text with Gloss');
        await press('Save word', false);
        await reader.evaluate(() =>
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })),
        );
        await press('Save word');
        await press('Remove', false);
        await press('Close');
        await studio.getByRole('button', { name: 'Practice ' + word }).click();
        await expect(studio.getByRole('heading', { name: word, exact: true })).toBeVisible();
      }
      await saveSelection('crescent');
      await studio.bringToFront();
      await expect(studio.locator('.word-focus blockquote')).toContainText('A crescent moon rose.');
      await expect(studio.locator('.word-focus .word-origin')).not.toContainText('Evening notes');
      await studio.getByRole('button', { name: 'Edit word', exact: true }).click();
      await expect(studio.getByLabel('Context sentence')).toHaveValue('A crescent moon rose.');
      await expect(studio.getByRole('link', { name: 'Evening notes' })).toHaveAttribute(
        'href',
        'https://reader.example/chapter',
      );
      await studio.getByRole('button', { name: 'Close', exact: true }).click();
      await popup.bringToFront();
      await popup.getByRole('button', { name: 'Settings' }).click();
      const capture = popup.getByRole('switch', { name: 'Save the sentence with the word' });
      await capture.click();
      await expect(capture).not.toBeChecked();
      await studio.locator('nav a[href="#today"]').click();
      await saveSelection('sliver');
      await expect(studio.locator('.word-focus .word-origin')).not.toContainText('Evening notes');
      await expect(studio.locator('.word-focus blockquote')).toHaveCount(0);
      const storage = await worker.evaluate(() =>
        chrome.storage.local.get(['savedWords', 'glossLearningStats', 'glossHistoryEntries']),
      );
      expect(storage.glossLearningStats).toMatchObject({
        totalLookups: 2,
        streakDays: 1,
        totalReviews: 0,
      });
      for (const list of [storage.savedWords, storage.glossHistoryEntries]) {
        const records = list as SavedWord[];
        expect(records).toHaveLength(2);
        const privateWord = records.find((item) => item.word === 'sliver');
        expect(privateWord).toBeDefined();
        for (const key of ['sourceTitle', 'sourceUrl', 'contextSentence'])
          expect(privateWord).not.toHaveProperty(key);
        expect(records.find((item) => item.word === 'crescent')?.sourceTitle).toBe('Evening notes');
      }
    } finally {
      await context.close();
    }
  },
);

test(
  'the second of two equal words keeps its own sentence and the chosen meaning',
  { timeout: 30_000 },
  async () => {
    const context = await extensionContext();
    try {
      context.setDefaultTimeout(6_000);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      await context.route('https://reader.example/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>Two bats</title><p style="margin:120px;font-size:24px">She
            watched the bat take <em>flight</em>. He swung the <b id="second">bat</b> and hit the ball.</p>`,
        }),
      );
      await worker.evaluate(() => {
        globalThis.fetch = async () =>
          Response.json([
            {
              word: 'bat',
              meanings: [
                {
                  partOfSpeech: 'noun',
                  definitions: [
                    { definition: 'A flying mammal.' },
                    { definition: 'A club for hitting a ball.' },
                  ],
                },
              ],
            },
          ]);
      });
      const reader = await context.newPage();
      await reader.goto('https://reader.example/bats?session=private');
      await reader.locator('#gloss-extension-host').waitFor({ state: 'attached' });
      await reader.locator('#second').dblclick();
      const press = await tooltip(reader);
      await press('Explain selected text with Gloss');
      await press('Save word', false);
      await press('A club for hitting a ball.', true, 'radio');
      await press('Save word');
      await press('Remove', false);
      const saved = () =>
        worker.evaluate(
          async () =>
            (await chrome.storage.local.get('savedWords')).savedWords as unknown as SavedWord[],
        );
      expect((await saved())[0]).toMatchObject({
        word: 'bat',
        definition: 'A club for hitting a ball.',
        contextSentence: 'He swung the bat and hit the ball.',
        sourceUrl: 'https://reader.example/bats',
      });
      // The right-click save asks the page for the same sentence.
      const [tab] = await worker.evaluate(() =>
        chrome.tabs.query({ url: 'https://reader.example/*' }).catch(() => []),
      );
      const reply = await worker.evaluate(async (id) => {
        const tabs = await chrome.tabs.query({});
        for (const target of id ? [{ id }] : tabs) {
          const found = await chrome.tabs
            .sendMessage(target.id!, { action: 'capture_context', text: 'bat' })
            .catch(() => undefined);
          if (found) return found;
        }
      }, tab?.id);
      expect(reply.contextSentence).toBe('He swung the bat and hit the ball.');
    } finally {
      await context.close();
    }
  },
);
