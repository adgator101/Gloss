import { accessibilityIssues } from './accessibility.ts';
import { click, expect, fits, localLibrary, navigate, openStudio, test } from './fixtures.ts';

test('a saved word progresses from a reading to independent recall on a later day', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-07T11:00:00+05:45'));
  await openStudio(page);
  expect(await localLibrary(page)).toBeUndefined();
  await click(page, 'Add all five');
  const focus = page.getByRole('region', { name: 'Word practice' });
  const result = focus.getByRole('status');
  const recall = focus.getByRole('textbox', { name: 'Type the saved word' });
  await expect(focus.getByRole('heading', { name: 'lucid', exact: true })).toBeVisible();
  await expect(focus.locator('mark')).toHaveText('lucid');
  await focus.getByRole('button', { name: 'Clear and easy to understand.' }).click();
  await expect(result).toContainText('You found the meaning.');
  await click(page, 'Try from memory');
  await expect(focus).not.toContainText(/lucid/i);
  await expect(recall).toBeFocused();
  await recall.fill('LUCID');
  await page.keyboard.press('Enter');
  await click(page, 'Use it in context');
  await page.setViewportSize({ width: 320, height: 700 });
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await focus.getByRole('button', { name: 'explanation', exact: true }).click();
  await expect(result).toContainText('+10 XP');
  await click(page, 'Write your own');
  const sentence = 'I gave a lucid explanation of <em>rain</em> today.';
  const draft = focus.getByRole('textbox');
  await draft.fill('My example.');
  await click(page, 'Compare');
  await expect(focus.getByRole('alert')).toContainText('Include “lucid”');
  await draft.fill(sentence);
  await click(page, 'Compare');
  await expect(focus).toContainText(sentence);
  await expect(focus.locator('blockquote em')).toHaveCount(0);
  await click(page, 'Revise');
  await expect(draft).toHaveValue(sentence);
  await click(page, 'Compare');
  await click(page, 'Yes, finish');
  await fits(page);
  await expect(focus).toContainText('Self-checked');
  await expect(focus.locator('li[data-result=first]')).toHaveCount(3);
  const data = await localLibrary(page);
  expect(JSON.stringify(data)).not.toContain('explanation of');
  expect(data?.practiceVault).not.toMatch(/lucid|meaning|attempts/);
  expect(data?.stats.correctReviews).toBe(3);
  expect(data?.savedWords.find((w) => w.word === 'lucid')?.srs?.repetitions).toBe(1);
  await navigate(page, 'Wordbook');
  const row = page.locator('.entry').filter({ hasText: 'lucid' });
  await expect(row.locator('[data-result=first]')).toHaveCount(3);
  await page.getByRole('button', { name: /^Need recall/ }).click();
  await expect(row).toHaveCount(0);
  await expect(page.locator('.entry')).toHaveCount(4);
  await click(page, 'Practice glean');
  await expect(focus.locator('.headword')).toHaveText('glean');
  await page.clock.setFixedTime(new Date('2026-03-08T11:10:00+05:45'));
  await page.reload();
  await expect(focus).toContainText('Due for review');
  await expect(focus.locator('li[aria-current=step]')).toContainText('Remember it later');
  await expect(focus).not.toContainText(/lucid/i);
  await expect(focus).toContainText('Clear and easy to understand.');
  await recall.fill('lucid');
  await click(page, 'Check word');
  await expect(result).toContainText('remembered it on another day');
  await expect(focus.locator('li[data-result=first]')).toHaveCount(4);
  await expect(page.getByRole('banner')).toContainText('40 XP');
  await navigate(page, 'Progress');
  const later = page.locator('.progress-group').filter({ hasText: 'Remembered on another day' });
  await expect(later).toContainText('1 of 5');
  await later.getByRole('button', { name: 'lucid' }).click();
  await expect(focus).toBeVisible();
  await expect(focus.locator('li[data-result=first]')).toHaveCount(4);
  await fits(page);
});

test('a missed word earns XP on a retry and keeps the retry distinct after reload', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Add word');
  await page.getByLabel('Word or phrase').fill('harbour');
  await page.getByLabel('Definition').fill('A harbour is shelter for boats.');
  await click(page, 'Save word');
  const focus = page.getByRole('region', { name: 'Word practice' });
  await focus.getByRole('button', { name: 'A harbour is shelter for boats.' }).click();
  await click(page, 'Try from memory');
  await expect(focus).not.toContainText(/harbour/i);
  await click(page, 'Show me the answer');
  await expect(focus.getByRole('status')).toContainText('again');
  await click(page, 'Try again');
  await focus.getByRole('textbox').fill('harbour');
  await click(page, 'Check word');
  await expect(focus.getByRole('status')).toContainText('retry');
  await click(page, 'Finish word');
  await expect(focus.locator('li[data-result=retry]')).toHaveCount(1);
  await expect(focus.locator('li[data-result=first]')).toHaveCount(1);
  await navigate(page, 'Wordbook');
  await page.reload();
  await expect(page.locator('.entry [data-result=retry]')).toHaveCount(1);
  await expect(page.getByRole('banner')).toContainText('20 XP');
  await expect(page.getByRole('button', { name: /^Need recall/ })).toContainText('1');
  expect((await localLibrary(page))?.stats.totalReviews).toBe(3);
});

test('a word edited in another tab cannot be graded against the old meaning', async ({
  page,
  context,
}) => {
  await openStudio(page);
  await click(page, 'Add all five');
  const question = page.getByRole('region', { name: 'Word practice' });
  const answer = question.getByRole('button', { name: 'Clear and easy to understand.' });
  await expect(answer).toBeVisible();
  const editor = await context.newPage();
  await openStudio(editor);
  await navigate(editor, 'Wordbook');
  await editor.locator('.entry').filter({ hasText: 'lucid' }).click();
  await editor.getByLabel('Definition').fill('Clear in thought and expression.');
  await click(editor, 'Save changes');
  await expect(editor.getByRole('dialog')).toHaveCount(0);
  await answer.click();
  await expect(question.getByRole('alert')).toContainText('word changed');
  const data = await localLibrary(page);
  expect(data?.stats.totalReviews).toBe(0);
  expect(data?.practiceVault).toBeUndefined();
  expect(data?.savedWords.find((w) => w.word === 'lucid')?.definition).toBe(
    'Clear in thought and expression.',
  );
});

test('the first visit can save just the featured word and edit its source', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openStudio(page);
  const first = page.getByRole('region', { name: 'First word' });
  await expect(first.getByRole('button', { name: 'Save and practice lucid' })).toBeInViewport();
  await expect(first.getByRole('button', { name: 'Start daily session' })).toBeInViewport();
  expect(await localLibrary(page)).toBeUndefined();
  await click(page, 'Save and practice lucid');
  await expect(page.locator('.focus-options')).toBeVisible();
  expect((await localLibrary(page))?.savedWords.map((item) => item.word)).toEqual(['lucid']);
  await click(page, 'Edit word');
  await page.getByLabel('Context sentence').fill('A lucid letter made the difference.');
  await click(page, 'Save changes');
  await expect(page.locator('.word-focus blockquote')).toContainText(
    'A lucid letter made the difference.',
  );
  await expect(page.locator('.word-focus mark')).toHaveText('lucid');
  await fits(page);
});
