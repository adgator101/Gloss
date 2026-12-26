import { resolve } from 'node:path';
import test from 'node:test';
import type { SavedWord } from '@gloss/core';
import { chromium, expect } from '@playwright/test';
import { accessibilityIssues } from './accessibility.ts';

test(
  'Chromium MV3 shares progress with Studio and keeps sign-in in session storage',
  { timeout: 45_000 },
  async () => {
    const extension = resolve('apps/extension/dist');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      chromiumSandbox: !process.env.CI,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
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
      await expect(studio.getByText('crescent', { exact: true })).toBeVisible();
      await expect(studio.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
        'aria-valuemax',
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

      await studio.getByRole('button', { name: 'Edit daily goal' }).click();
      await studio.getByLabel('Reviews per day').fill('15');
      await studio.getByRole('button', { name: 'Save goal' }).click();
      await popup.bringToFront();
      await popup.getByRole('tab', { name: /^Study/ }).click();
      await expect(popup.getByText(/15 reviews today/)).toBeVisible();
      expect(await accessibilityIssues(popup)).toEqual([]);
      const practicePage = context.waitForEvent('page');
      await popup.getByRole('button', { name: 'Typing recall', exact: true }).click();
      const typing = await practicePage;
      await typing.getByLabel('Your answer').fill('crescent');
      await typing.getByRole('button', { name: 'Check answer' }).click();
      await expect(typing.getByRole('dialog').getByRole('status')).toContainText('+10 XP');
      await typing.getByRole('button', { name: 'See results' }).click();
      await typing.getByRole('button', { name: 'Done' }).click();
      await expect(studio.getByRole('banner')).toContainText('10 XP');
      await popup.bringToFront();
      await popup.getByRole('tab', { name: 'Stats', exact: true }).click();
      await expect(popup.getByText('10 XP', { exact: true })).toBeVisible();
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
      await expect(studio.getByRole('banner')).toContainText('30 XP');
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
      await expect(studio.getByRole('banner')).toContainText('40 XP');
      await expect(studio.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
        'aria-valuenow',
        '5',
      );

      await popup.getByRole('button', { name: 'Toggle color theme' }).click();
      await popup.getByRole('tab', { name: 'Stats', exact: true }).click();
      await expect(popup.getByRole('banner')).toContainText('40 XP');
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
