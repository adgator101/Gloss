import type { Page } from '@playwright/test';
import { createInitialSRS, DEFAULT_LEARNING_STATS } from '@gloss/core';
import { starterCollection, type Library } from '../apps/web/src/library.ts';
import { accessibilityIssues } from './accessibility.ts';
import {
  button,
  click,
  expect,
  fits,
  localLibrary,
  navigate,
  openStudio,
  test,
} from './fixtures.ts';

const now = Date.parse('2026-03-07T11:00:00+05:45');
const yesterday = now - 86_400_000;

async function reviewDay(page: Page, long = false) {
  await page.clock.setFixedTime(new Date(now));
  await openStudio(page);
  const savedWords = starterCollection(yesterday);
  if (long) {
    savedWords[0].definition =
      'A description that unpacks a complicated idea in a way that a reader can understand, even without expert knowledge, using well-chosen examples and familiar words to make every step clear.';
  }
  for (const [i, item] of savedWords.entries()) {
    item.srs = {
      ...createInitialSRS(yesterday),
      status: 'relearning',
      lapses: 1,
      lastReviewedAt: yesterday,
      dueAt: now + (i - 2) * 600_000,
    };
  }
  const data: Library = {
    savedWords,
    revision: 1,
    stats: {
      ...DEFAULT_LEARNING_STATS,
      totalReviews: 7,
      todayReviews: 7,
      lastStudyDate: '2026-03-07',
      streakDays: 1,
      longestStreakDays: 1,
      activity: [{ day: '2026-03-07', reviews: 7, correct: 0, xp: 0 }],
    },
  };
  await page.evaluate(
    (library) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('gloss-studio');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('library', 'readwrite');
          tx.objectStore('library').put(library, 'local');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    data,
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: '3 words to recall' })).toBeVisible();
}

test('Today protects upcoming answers and launches the same three due words in Focus', async ({
  page,
}) => {
  await reviewDay(page);
  const main = page.getByRole('main');
  await expect(main).not.toContainText(/lucid|glean|nuance/i);
  await expect(main).toContainText('3 more reviews to reach your goal');
  await expect(main).toContainText('7 of 10 reviews today');
  await expect(button(page, 'Practice deft')).toBeVisible();
  await expect(button(page, 'Practice linger')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your level' })).toContainText('1-day streak');
  const start = button(page, 'Focus · 3 words');
  for (const width of [320, 390, 768, 950, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    await expect(page.locator('.reading-nook .pip')).toBeInViewport();
    await expect(start).toBeInViewport();
    await fits(page);
  }
  await page.setViewportSize({ width: 390, height: 820 });
  expect(await accessibilityIssues(page)).toEqual([]);
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 3');
  await expect(page.getByRole('textbox')).toBeFocused();
  await expect(main).not.toContainText(/lucid|glean|nuance/i);
  await page.goBack();
  await expect(start).toBeVisible();
  expect((await localLibrary(page))?.stats.totalReviews).toBe(7);
});

test('long daily clues expand on a phone without losing the guess or granting XP', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await reviewDay(page, true);
  const input = page.getByLabel('Daily guess');
  await expect(input).toHaveAccessibleDescription(/5 letters.*well-chosen examples/);
  await input.fill('lu');
  await click(page, 'Show full clue');
  await expect(button(page, 'Shorten clue')).toHaveAttribute('aria-expanded', 'true');
  await fits(page);
  await click(page, 'Shorten clue');
  await expect(input).toHaveValue('lu');
  await fits(page);
  expect((await localLibrary(page))?.stats.totalReviews).toBe(7);
});

test('a two-word Focus set keeps both pending answers out of the dashboard', async ({ page }) => {
  await openStudio(page);
  for (const [word, definition] of [
    ['cedar', 'A forest tree.'],
    ['sundial', 'It tells time by a shadow.'],
  ]) {
    await click(page, 'Add word');
    await page.getByLabel('Word or phrase').fill(word);
    await page.getByLabel('Definition').fill(definition);
    await click(page, 'Save word');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    if (word === 'cedar') await expect(button(page, 'Practice cedar')).toBeVisible();
  }
  await expect(button(page, 'Focus · 2 words')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/cedar|sundial/i);
  await click(page, 'Focus · 2 words');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 2');
});

test('Progress separates records from practice patterns and opens the difficult word', async ({
  page,
}) => {
  await reviewDay(page);
  await navigate(page, 'Progress');
  const records = page.locator('.records');
  await expect(records.locator('.record-wins')).toContainText('7 reviews');
  await expect(records.locator('.record-wins')).toContainText('1 day');
  await expect(records.locator('.record-patterns')).toContainText('Toughest word');
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 780 });
    await fits(page);
    const last = await records.locator('.record-patterns > div:last-child').boundingBox();
    const full = await records.locator('.record-patterns').boundingBox();
    expect(last!.x + last!.width).toBeCloseTo(full!.x + full!.width, 0);
  }
  const word = records.locator('.record-word');
  const name = await word.innerText();
  await word.click();
  await expect(page.getByRole('dialog', { name })).toBeVisible();
});
