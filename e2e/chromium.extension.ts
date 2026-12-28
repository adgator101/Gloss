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
  'Chromium MV3 shares progress with Studio and keeps sign-in in session storage',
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
      await popup.getByTitle('Open Gloss Studio', { exact: true }).waitFor();
      await expect(popup.getByRole('button', { name: 'Explore Studio' })).toBeVisible();
      expect(await accessibilityIssues(popup)).toEqual([]);
      const opened = context.waitForEvent('page');
      await popup.getByTitle('Open Gloss Studio', { exact: true }).click();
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
      const launcher = popup.getByRole('region', { name: 'Practice in Studio' });
      await expect(launcher.getByRole('heading')).toHaveText('crescent');
      const launched = context.waitForEvent('page');
      await launcher.getByRole('button', { name: 'Practice word' }).click();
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
      await popup.getByRole('tab', { name: /^Study/ }).click();
      await expect(popup.getByText(/15 reviews today/)).toBeVisible();
      await expect(launcher).not.toContainText('crescent');
      expect(await accessibilityIssues(popup)).toEqual([]);
      const practicePage = context.waitForEvent('page');
      await popup.getByRole('button', { name: 'Typing recall', exact: true }).click();
      const typing = await practicePage;
      await typing.getByLabel('Your answer').fill('crescent');
      await typing.getByRole('button', { name: 'Check answer' }).click();
      await expect(typing.getByRole('dialog').getByRole('status')).toContainText('+15 XP');
      await typing.getByRole('button', { name: 'See results' }).click();
      await typing.getByRole('button', { name: 'Done' }).click();
      await expect(studio.getByRole('banner')).toContainText('15 XP');
      await popup.bringToFront();
      await popup.getByRole('tab', { name: 'Lookup', exact: true }).click();
      await expect(launcher.getByRole('heading')).toHaveText('No reviews due');
      await expect(launcher).not.toContainText('crescent');
      const extra = context.waitForEvent('page');
      await launcher.getByRole('button', { name: 'Practice early' }).click();
      const early = await extra;
      await expect(early.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 1');
      expect(early.url()).not.toContain('crescent');
      await early.close();
      await popup.bringToFront();
      await popup.getByRole('tab', { name: 'Stats', exact: true }).click();
      await expect(popup.getByText('15 XP', { exact: true })).toBeVisible();
      await expect(popup.getByText(/15 reviews today/)).toBeVisible();
      const local = await worker.evaluate(() =>
        chrome.storage.local.get(['glossLearningStats', 'glossPracticeVault', 'savedWords']),
      );
      expect(local.glossLearningStats).toMatchObject({
        totalReviews: 1,
        correctReviews: 1,
        dailyGoal: 15,
      });
      expect(local.glossPracticeVault).not.toContain('crescent');

      // A correct popup quiz answer adds XP without rescheduling a future review.
      await worker.evaluate(async () => {
        const { savedWords } = await chrome.storage.local.get('savedWords');
        await chrome.storage.local.set({
          savedWords: [
            ...(savedWords as SavedWord[]),
            {
              word: 'sliver',
              definition: 'A thin slice.',
              phonetic: null,
              partOfSpeech: 'noun',
              savedAt: Date.now(),
            },
          ],
        });
      });
      await popup.getByRole('tab', { name: /^Study/ }).click();
      await popup.getByRole('tab', { name: 'Quiz' }).click();
      await expect(popup.getByText('Choose the meaning')).toBeVisible();
      const crescentFirst = await popup.getByText('crescent (noun)').isVisible();
      await popup
        .getByRole('button', { name: crescentFirst ? 'A curved shape.' : 'A thin slice.' })
        .click();
      await expect(popup.getByRole('status')).toContainText('+10 XP');
      await popup.getByRole('button', { name: 'Next question' }).click();
      await popup
        .getByRole('button', { name: crescentFirst ? 'sliver' : 'crescent', exact: true })
        .click();
      await popup.getByRole('button', { name: 'See results' }).click();
      await expect(popup.getByText('2/2 · +20 XP')).toBeVisible();
      await expect(studio.getByRole('banner')).toContainText('35 XP');
      const quiz = await worker.evaluate(() =>
        chrome.storage.local.get(['glossLearningStats', 'savedWords']),
      );
      expect(quiz.glossLearningStats).toMatchObject({
        totalReviews: 3,
        correctReviews: 3,
        todayReviews: 3,
      });
      const previous = (local.savedWords as SavedWord[])[0].srs?.dueAt;
      expect(previous).toBeGreaterThan(Date.now());
      expect(
        (quiz.savedWords as SavedWord[]).find((word) => word.word === 'crescent')?.srs?.dueAt,
      ).toBe(previous);

      await popup.getByRole('tab', { name: /^Flashcards/ }).click();
      await popup.getByRole('button', { name: 'Practice all (2)' }).click();
      const flashcard = popup.getByRole('button', { name: /Click or press Space/ });
      const first = await flashcard.innerText();
      await popup.getByRole('button', { name: 'Show answer' }).click();
      expect(await accessibilityIssues(popup)).toEqual([]);
      await popup.getByRole('button', { name: 'Good On time · 3' }).click();
      await expect(flashcard).not.toHaveText(first);
      await popup.getByRole('button', { name: 'Show answer' }).click();
      await popup.getByRole('button', { name: 'Again 10m · 1' }).click();
      await expect(popup.getByText('You reviewed 2 words this session.')).toBeVisible();
      // Both ratings earn the same, so “Again” is never a costly answer.
      await expect(studio.getByRole('banner')).toContainText('45 XP');
      await expect(studio.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
        'value',
        '5',
      );

      await popup.getByRole('button', { name: 'Toggle color theme' }).click();
      await popup.getByRole('tab', { name: 'Stats', exact: true }).click();
      await expect(popup.getByRole('banner')).toContainText('45 XP');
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
  'a selected word travels from a page to Studio, and private captures omit context',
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
        await press('Save to Wordbook', false);
        await reader.evaluate(() =>
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })),
        );
        await press('Save to Wordbook');
        await press('Remove from Wordbook', false);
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
      await popup.getByRole('tab', { name: 'Settings' }).click();
      const capture = popup.getByRole('switch', { name: 'Save context sentence' });
      await capture.click();
      await expect(capture).toHaveAttribute('aria-checked', 'false');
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
