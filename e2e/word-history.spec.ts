import type { Page } from '@playwright/test';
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

const meaning = 'A sheltered place for boats.';
const day = (date: number) =>
  new Date('2026-03-' + String(date).padStart(2, '0') + 'T10:00:00+05:45');

async function saveHarbour(page: Page, definition = meaning) {
  await click(page, 'Add word');
  await page.getByLabel('Word or phrase').fill('harbour');
  await page.getByLabel('Definition').fill(definition);
  await click(page, 'Save word');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('a retry becomes first-try recall on a later day and opening the history never grades the word', async ({
  page,
}) => {
  await page.clock.setFixedTime(day(7));
  await openStudio(page);
  await saveHarbour(page);
  await click(page, 'Start practice');
  const focus = page.getByRole('region', { name: 'Word practice' });
  const dialog = page.getByRole('dialog', { name: 'Word history' });
  await focus.getByRole('button', { name: meaning }).click();
  await click(page, 'Try from memory');
  await focus.getByRole('textbox').fill('harbur');
  await click(page, 'Check word');
  await click(page, 'Try again');
  await focus.getByRole('textbox').fill('harbour');
  await click(page, 'Check word');
  await click(page, 'Finish word');

  await navigate(page, 'Wordbook');
  await page.reload();
  await page.getByRole('searchbox').fill('harb');
  const saved = await localLibrary(page);
  await click(page, 'History for harbour');
  await expect(dialog).toContainText('1 practice day · 20 XP');
  await expect(dialog).toContainText('2 of 3 correct');
  await expect(dialog).toContainText('After a retry');
  await expect(dialog).not.toContainText('harbur');
  await expect(page).toHaveURL(/\/#wordbook$/);
  await page.keyboard.press('Escape');
  await expect(button(page, 'History for harbour')).toBeFocused();
  await expect(page.getByRole('searchbox')).toHaveValue('harb');
  expect(await localLibrary(page)).toEqual(saved);
  await navigate(page, 'Progress');
  await click(page, 'History for harbour');
  await expect(dialog).toContainText('After a retry');
  await click(page, 'Close');

  await page.clock.setFixedTime(day(8));
  await page.goto('/#today');
  await page.reload();
  await click(page, 'Start practice');
  await expect(focus).not.toContainText(/harbour/i);
  await focus.getByRole('textbox').fill('harbour');
  await click(page, 'Check word');
  await expect(focus.getByRole('status')).toContainText('remembered it');
  await navigate(page, 'Progress');
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator('summary').filter({ hasText: 'Recent practice' }).click();
  const recent = page.getByRole('region', { name: 'Recent practice' });
  await expect(recent).toContainText('Last time you needed a retry.');
  await expect(recent).toContainText('remembered it on your first try.');
  await expect(page.locator('.focus-list')).toContainText('No recent misses left');
  await click(page, 'History');
  await expect(page.getByRole('dialog')).toContainText('No recent misses left');
  await click(page, 'Close');
  await page.locator('summary').filter({ hasText: 'Word skills' }).click();
  await expect(page.locator('.progress-words')).toHaveCount(1);
  await page.getByRole('button', { name: /Matched the meaning/ }).click();
  await expect(page.locator('.progress-words')).toHaveCount(1);
  await expect(page.locator('.progress-words')).toContainText('harbour');
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await click(page, 'View word history');
  await expect(dialog).toContainText('2 practice days · 30 XP');
  const entries = dialog.getByRole('listitem');
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText('Remembered on a later day');
  await expect(entries.first()).toContainText('1 of 1 correct');
  await expect(entries.first()).not.toContainText('Meaning');
  await expect(entries.last().locator('time')).toHaveAttribute('datetime', '2026-03-07');
  await expect(entries.last()).toContainText('After a retry');
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await click(page, 'Practice early');
  await expect(dialog).toHaveCount(0);
  await expect(focus.getByRole('textbox')).toBeVisible();
  const latest = await localLibrary(page);
  expect(latest?.stats.totalReviews).toBe(4);
  expect(latest?.stats.correctReviews).toBe(3);
  expect(JSON.stringify(latest)).not.toContain('harbur');
});

test('recent practice includes partial rounds and keeps each word and example separate', async ({
  page,
}) => {
  await page.clock.setFixedTime(day(7));
  await openStudio(page);
  await click(page, 'Add all five');
  await click(page, 'Start practice');
  const focus = page.getByRole('region', { name: 'Word practice' });
  await focus.getByRole('button', { name: 'Clear and easy to understand.' }).click();
  await click(page, 'Try from memory');
  await page.clock.setFixedTime(new Date(day(7).getTime() + 60_000));
  await page.reload();
  await navigate(page, 'Wordbook');
  await click(page, 'Practice glean');
  await focus.getByRole('button', { name: 'To gather information a little at a time.' }).click();
  await click(page, 'Try from memory');
  await navigate(page, 'Progress');
  await page.locator('summary').filter({ hasText: 'Recent practice' }).click();
  const recent = page.getByRole('region', { name: 'Recent practice' });
  await expect(recent.getByRole('heading')).toHaveText('glean');
  await click(page, 'Next practiced word');
  await expect(recent.getByRole('heading')).toHaveText('lucid');
  await click(page, 'View word history');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('mark')).toHaveText('lucid');
  await expect(dialog).toContainText('1 practice day · 10 XP');
  await expect(dialog).not.toContainText('glean');
  await click(page, 'Close');
  await click(page, 'Previous practiced word');
  await expect(recent.getByRole('heading')).toHaveText('glean');
});

test('removing and re-saving a word leaves no previous misses in its history or practice suggestions', async ({
  page,
}) => {
  await page.clock.setFixedTime(day(7));
  await openStudio(page);
  await saveHarbour(page);
  await click(page, 'Start practice');
  const focus = page.getByRole('region', { name: 'Word practice' });
  await focus.getByRole('button', { name: meaning }).click();
  await click(page, 'Try from memory');
  await click(page, 'Show me the answer');
  await expect(button(page, 'Try again')).toBeVisible();
  await navigate(page, 'Wordbook');
  await page.locator('.entry').click();
  await click(page, 'Remove');
  await click(page, 'Confirm removal');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.clock.setFixedTime(day(8));
  const literal = 'To protect <em>someone</em>.';
  await saveHarbour(page, literal);
  await click(page, 'History for harbour');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(literal);
  await expect(dialog.locator('em')).toHaveCount(0);
  await expect(dialog).toContainText('No recorded exercises');
  await expect(dialog.getByRole('listitem')).toHaveCount(0);
  await click(page, 'Practice word');
  await expect(focus.locator('.headword')).toHaveText('harbour');
  await navigate(page, 'Progress');
  await expect(page.getByRole('region', { name: 'Recent practice' })).toHaveCount(0);
  await expect(page.locator('.focus-list')).toContainText('No recent misses left');
  await click(page, 'History');
  await expect(dialog).toContainText('No recent misses left');
  await expect(dialog).toContainText('Partial');
});

test('longer histories expand on a phone without losing the day a later recall needed a retry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.clock.setFixedTime(day(7));
  await openStudio(page);
  await saveHarbour(page);
  await click(page, 'Start practice');
  const focus = page.getByRole('region', { name: 'Word practice' });
  await focus.getByRole('button', { name: meaning }).click();
  await click(page, 'Try from memory');
  await focus.getByRole('textbox').fill('harbour');
  await click(page, 'Check word');
  await click(page, 'Finish word');
  for (const date of [8, 10, 20]) {
    await page.clock.setFixedTime(day(date));
    await page.reload();
    await click(page, 'Start practice');
    await expect(focus).toContainText('Due for review');
    if (date === 8) {
      await click(page, 'Show me the answer');
      await click(page, 'Try again');
    }
    await focus.getByRole('textbox').fill('harbour');
    await click(page, 'Check word');
    await expect(focus.getByRole('status')).toContainText('+10 XP');
  }
  await navigate(page, 'Wordbook');
  await click(page, 'History for harbour');
  const dialog = page.getByRole('dialog');
  const rows = dialog.getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.last()).toContainText('After a retry');
  await expect(rows.last()).toContainText('Missed the first recall of the day');
  await click(page, 'Show all 4 days');
  await expect(rows).toHaveCount(4);
  await expect(rows.last().locator('time')).toHaveAttribute('datetime', '2026-03-07');
  await fits(page);
  await click(page, 'Show fewer days');
  await expect(rows).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(button(page, 'History for harbour')).toBeFocused();
});
