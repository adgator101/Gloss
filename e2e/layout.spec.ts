import { accessibilityIssues } from './accessibility.ts';
import type { Page } from '@playwright/test';
import { button, click, expect, fits, navigate, openStudio, test } from './fixtures.ts';

test('Studio fits small phones, tablets and laptops with empty and populated libraries', async ({
  page,
}) => {
  await openStudio(page);
  for (const width of [320, 375, 430, 600, 768, 950, 1024, 1440]) {
    await page.setViewportSize({ width, height: 740 });
    await fits(page);
    await expect(button(page, 'Start daily session')).toBeInViewport();
    await expect(page.getByRole('navigation')).toBeInViewport();
  }
  await click(page, 'Add all five');
  await expect(page.getByText('Recent words')).toBeVisible();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 760 });
    for (const tab of ['Wordbook', 'Progress', 'Today'] as const) {
      await navigate(page, tab);
      await fits(page);
    }
  }
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Progress');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Progress');
});

async function accessibility(page: Page) {
  const issues = await accessibilityIssues(page);
  expect.soft(issues).toEqual([]);
}

test('key Studio views and interaction states meet automated WCAG A and AA checks', async ({
  page,
}) => {
  await openStudio(page);
  await accessibility(page);
  await click(page, 'Edit daily goal');
  await accessibility(page);
  await page.keyboard.press('Escape');
  await expect(button(page, 'Edit daily goal')).toBeFocused();
  await click(page, 'Add all five');
  await expect(page.getByText('Recent words')).toBeVisible();
  await navigate(page, 'Wordbook');
  await accessibility(page);
  await click(page, 'Add word');
  await accessibility(page);
  await click(page, 'Close');
  await navigate(page, 'Progress');
  await accessibility(page);
  await navigate(page, 'Today');
  await click(page, 'Start daily session');
  await expect(page.getByRole('dialog')).toBeVisible();
  await accessibility(page);
  await click(page, 'I don’t know');
  await expect(button(page, 'Continue')).toBeFocused();
  await accessibility(page);
});

test('a narrow screen can set up a sentence for a chosen word and edit its last tag', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await openStudio(page);
  for (const [word, definition] of [
    ['lucid', 'Clear.'],
    ['amble', 'Walk slowly.'],
  ]) {
    await click(page, 'Add word');
    await page.getByLabel('Word or phrase').fill(word);
    await page.getByLabel('Definition').fill(definition);
    if (word === 'lucid') await page.getByLabel('Tags').fill('journal');
    await click(page, 'Save word');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await click(page, 'Sentence builder');
  await page.getByLabel('Choose a word').selectOption({ label: 'lucid' });
  await fits(page);
  await accessibility(page);
  await page.getByLabel('Context sentence').fill('A lucid explanation helped me.');
  await click(page, 'Save and practice');
  await expect(page.getByRole('group', { name: 'Word bank' })).toContainText('lucid');
  await fits(page);
  await click(page, 'Exit practice');
  await navigate(page, 'Wordbook');
  await page.getByLabel('Filter by tag').selectOption('journal');
  await expect(page.locator('.entry')).toHaveCount(1);
  await page.locator('.entry').click();
  await expect(page.getByLabel('Context sentence')).toHaveValue('A lucid explanation helped me.');
  await page.getByLabel('Tags').clear();
  await click(page, 'Save changes');
  await expect(page.locator('.entry')).toHaveCount(2);
});
