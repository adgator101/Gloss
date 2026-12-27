import { accessibilityIssues } from './accessibility.ts';
import { button, click, expect, fits, test } from './fixtures.ts';

test.use({ baseURL: 'http://127.0.0.1:4398' });

test('a visitor can try a word through recall and usage without creating a library', async ({
  page,
}) => {
  await page.goto('/');
  await expect(button(page, 'Save and practice')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1280, 960, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 780 });
    await fits(page);
  }
  expect(await accessibilityIssues(page)).toEqual([]);
  await click(page, 'Look up lucid');
  await expect(page.getByRole('dialog')).toContainText('Clear and easy to understand');
  await page.keyboard.press('Escape');
  await click(page, 'Save and practice');
  await expect(button(page, 'Wordbook, 1 saved')).toBeVisible();
  const field = page.getByRole('textbox');
  await expect(field).toBeFocused();
  await expect(page.locator('.sample')).not.toContainText(/lucid/i);
  await field.fill('ludic');
  await field.press('Enter');
  await expect(page.locator('.sample')).toContainText('five letters');
  await field.fill('  LuCid ');
  await field.press('Enter');
  await click(page, 'explain');
  await expect(page.locator('.sample')).toContainText('describes a noun');
  await fits(page);
  await click(page, 'explanation');
  await expect(page.getByRole('heading', { name: 'Lesson complete' })).toBeVisible();
  await click(page, 'Repeat lesson');
  await click(page, 'Practice again');
  await expect(button(page, 'Wordbook, 1 saved')).toBeVisible();
  await expect(page.locator('.study h3')).toHaveText('lucid');
  await click(page, 'Show answer');
  await page.keyboard.press('3');
  await expect(page.locator('.study')).toContainText('Review “lucid”');
  await fits(page);
  await page.reload();
  await expect(button(page, 'Wordbook, 0 saved')).toBeVisible();
  expect(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
    ]),
  ).toEqual([0, 0, 0]);
});

test('sample subtitles, wordbook, privacy and install guides are reachable on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  await click(page, 'twilight');
  await expect(page.getByRole('dialog')).toContainText('twilight');
  await click(page, 'Save to wordbook');
  await page.keyboard.press('Escape');
  await click(page, 'Wordbook, 1 saved');
  await expect(page.getByRole('dialog')).toContainText('twilight');
  await page.keyboard.press('Escape');
  await click(page, 'Privacy');
  await expect(page.getByRole('dialog')).toContainText('browser');
  await page.keyboard.press('Escape');
  for (const name of ['Chrome', 'Firefox']) {
    await page
      .locator('.hero')
      .getByRole('button', { name: 'Add to ' + name })
      .click();
    await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
    await fits(page);
    await page.keyboard.press('Escape');
  }
});
