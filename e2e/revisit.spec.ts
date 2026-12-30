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
  openWord,
  test,
} from './fixtures.ts';

const meaning = 'A sheltered place for boats.';

async function saveWord(page: Page) {
  await openStudio(page);
  await click(page, 'Add word');
  await page.getByLabel('Word or phrase').fill('harbour');
  await page.getByLabel('Definition').fill(meaning);
  await click(page, 'Save word');
  await expect(page.getByRole('button', { name: 'Practice harbour' })).toBeVisible();
}

test('the follow-up only tests missed recall and a later-day miss waits for a new study day', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-07T11:00:00+05:45'));
  await saveWord(page);
  await click(page, 'Start practice');
  const focus = page.locator('.word-focus');
  await focus.getByRole('button', { name: meaning }).click();
  await click(page, 'Try from memory');
  await focus.getByRole('textbox').fill('harbour');
  await click(page, 'Check word');
  await click(page, 'Finish word');

  await page.clock.setFixedTime(new Date('2026-03-08T11:05:00+05:45'));
  await page.reload();
  await click(page, 'Start practice');
  await expect(focus).toContainText('Due for review');
  await focus.getByRole('textbox').fill('harbur');
  await click(page, 'Check word');
  await click(page, 'Try again');
  await focus.getByRole('textbox').fill('harbour');
  await click(page, 'Check word');
  await expect(focus.getByRole('status')).toContainText('retry');
  const before = await localLibrary(page);
  await page.clock.setFixedTime(new Date('2026-03-08T11:06:00+05:45'));
  await navigate(page, 'Progress');
  await page.setViewportSize({ width: 320, height: 670 });
  const list = page.locator('.focus-list');
  await expect(list).toContainText('1 exercise');
  await expect(list).toContainText('Type from memory');
  await expect(list).toContainText('try tomorrow');
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await click(page, 'Practice missed words');
  const review = page.getByRole('dialog', { name: 'Missed words' });
  await expect(review).toContainText('1 of 1');
  await expect(review).not.toContainText(/harbour/i);
  await expect(review.getByRole('textbox')).toBeFocused();
  expect(await localLibrary(page)).toEqual(before);
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await review.getByRole('textbox').fill('harbour');
  await page.keyboard.press('Enter');
  // It was already typed correctly today, so this is extra practice.
  await expect(review.locator('.gains')).toContainText('+3 XP');
  await click(page, 'See results');
  await expect(review).toContainText('1 of 1 on the first try');
  await expect(review).toContainText('Come back tomorrow');
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await click(page, 'Done');
  await expect(list).toContainText('try tomorrow');
  await expect(button(page, 'Practice missed words')).toHaveCount(0);
  const after = await localLibrary(page);
  expect(after!.stats.totalReviews).toBe(before!.stats.totalReviews + 1);
  expect(after!.stats.correctReviews).toBe(before!.stats.correctReviews + 1);
  expect(after!.savedWords[0].srs?.dueAt).toBe(before!.savedWords[0].srs?.dueAt);
  expect(JSON.stringify(after)).not.toContain('harbur');
  expect(after!.practiceVault).not.toMatch(/harbour|typing|attempts/);

  await page.clock.setFixedTime(new Date('2026-03-09T11:05:00+05:45'));
  await page.reload();
  await click(page, 'History');
  await page
    .getByRole('dialog', { name: 'Practice history' })
    .getByRole('button', { name: 'Practice missed words' })
    .click();
  await expect(review).not.toContainText(/harbour/i);
  await review.getByRole('textbox').fill('harbour');
  await click(page, 'Check answer');
  await click(page, 'See results');
  await expect(review).not.toContainText('Come back tomorrow');
  await click(page, 'Done');
  await expect(list).toContainText('No recent misses left');
  await expect(
    page.locator('.progress-group').filter({ hasText: 'Remembered on another day' }),
  ).toContainText('1 of 1');
});

test('session results lead directly back to the missed drill and give a retry just once', async ({
  page,
}) => {
  await saveWord(page);
  await click(page, 'Typing recall');
  await click(page, 'I don’t know');
  await click(page, 'Continue');
  await page.getByLabel('Your answer').fill('harbour');
  await click(page, 'Check answer');
  await click(page, 'See results');
  await click(page, 'Practice missed words');
  const review = page.getByRole('dialog', { name: 'Missed words' });
  await expect(review).toContainText('1 of 1');
  await expect(review).toContainText(meaning);
  await click(page, 'I don’t know');
  await click(page, 'Continue');
  await expect(review).toContainText('2 of 2');
  await expect(review).toContainText('Second try');
  await review.getByRole('textbox').fill('harbour');
  await click(page, 'Check answer');
  await click(page, 'See results');
  await expect(review).toContainText('0 of 1 on the first try');
  await expect(review).toContainText('Recall on retry');
  await click(page, 'Done');
  await navigate(page, 'Wordbook');
  await openWord(page, 'harbour');
  await click(page, 'Practice recall');
  await expect(review).toContainText('1 of 1');
  await page.keyboard.press('Escape');
  await expect(review).toHaveCount(0);
  expect((await localLibrary(page))!.stats.totalReviews).toBe(4);
});

test('a missed phrase reopens as a phrase and an edit in another tab prevents stale grading', async ({
  page,
  context,
}) => {
  await openStudio(page);
  await click(page, 'Add all five');
  await click(page, 'Start practice');
  const focus = page.locator('.word-focus');
  await focus.getByRole('button', { name: 'Clear and easy to understand.' }).click();
  await click(page, 'Try from memory');
  await focus.getByRole('textbox').fill('lucid');
  await click(page, 'Check word');
  await click(page, 'Use it in context');
  await click(page, 'Show me the answer');
  await click(page, 'Try again');
  await focus.getByRole('button', { name: 'explanation', exact: true }).click();
  await expect(focus.getByRole('status')).toContainText('retry');
  await navigate(page, 'Wordbook');
  await openWord(page, 'lucid');
  await click(page, 'Use in context');
  const review = page.getByRole('dialog', { name: 'Missed words' });
  await expect(review).toContainText('Which word completes the phrase?');
  await expect(review).toContainText('1 of 1');
  const before = await localLibrary(page);
  const editor = await context.newPage();
  await openStudio(editor);
  await navigate(editor, 'Wordbook');
  await openWord(editor, 'lucid');
  await click(editor, 'Edit word');
  await editor.getByLabel('Definition').fill('Clearly expressed.');
  await click(editor, 'Save changes');
  await expect(editor.getByRole('dialog')).toHaveCount(0);
  await review.getByText('explanation', { exact: true }).click();
  await click(page, 'Check answer');
  await expect(review.getByRole('alert')).toContainText('word changed');
  const after = await localLibrary(page);
  expect(after?.practiceVault).toBe(before?.practiceVault);
  expect(after?.stats).toEqual(before?.stats);
});
