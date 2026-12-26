import AxeBuilder from '@axe-core/playwright';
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
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const issues = result.violations.flatMap((rule) =>
    rule.nodes.map((node) => ({
      id: rule.id,
      target: node.target,
      problem: node.failureSummary,
    })),
  );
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
