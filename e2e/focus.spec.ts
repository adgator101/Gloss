import { accessibilityIssues } from './accessibility.ts';
import {
  click,
  expect,
  fits,
  localLibrary,
  navigate,
  openStudio,
  openWord,
  test,
} from './fixtures.ts';

test('a saved word progresses from a reading to independent recall on a later day', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-07T11:00:00+05:45'));
  await openStudio(page);
  expect(await localLibrary(page)).toBeUndefined();
  await click(page, 'Add all five');
  await click(page, 'Start practice');
  const focus = page.getByRole('region', { name: 'Word practice' });
  const result = focus.getByRole('status');
  const recall = focus.getByRole('textbox', { name: 'Type the saved word' });
  await expect(focus.getByRole('heading', { name: 'lucid', exact: true })).toBeVisible();
  await expect(focus.locator('mark')).toHaveText('lucid');
  await focus.getByRole('button', { name: 'Clear and easy to understand.' }).click();
  await expect(result).toContainText('You found the meaning.');
  await expect(result).toContainText('Your streak has started');
  await expect(page.getByRole('banner')).toContainText('90 XP to go');
  await expect(page.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
    'value',
    '1',
  );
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
  await expect(result).toContainText('+13 XP');
  await expect(result).toContainText('3 in a row');
  await expect(result).toContainText('“Lucid” describes a noun.');
  await expect(result).not.toContainText('Your streak has started');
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
  await expect(focus).toContainText('You wrote');
  await expect(focus).toContainText('3 of 3 correct, +38 XP');
  await expect(focus.locator('time')).toHaveAttribute(
    'datetime',
    new Date('2026-03-08T11:00:00+05:45').toISOString(),
  );
  await expect(focus.locator('li[data-result=first]')).toHaveCount(3);
  const data = await localLibrary(page);
  expect(JSON.stringify(data)).not.toContain('explanation of');
  expect(data?.practiceVault).not.toMatch(/lucid|meaning|attempts/);
  expect(data?.stats.correctReviews).toBe(3);
  expect(data?.savedWords.find((w) => w.word === 'lucid')?.srs?.repetitions).toBe(1);
  await click(page, 'Practice my sentence');
  await page.getByLabel('Context sentence').fill('A different word.');
  await click(page, 'Save and practice');
  await expect(page.getByRole('alert')).toContainText('Use “lucid”');
  await click(page, 'Close');
  expect(
    (await localLibrary(page))?.savedWords.find((w) => w.word === 'lucid')?.contextSentence,
  ).toBeUndefined();
  await navigate(page, 'Wordbook');
  const row = page.locator('.entry').filter({ hasText: 'lucid' });
  await click(page, 'Card view');
  await expect(row.locator('[data-result=first]')).toHaveCount(3);
  await page.getByRole('button', { name: /^Need recall/ }).click();
  await expect(row).toHaveCount(0);
  await expect(page.locator('.entry')).toHaveCount(4);
  await click(page, 'Practice glean');
  await expect(focus.locator('.headword')).toHaveText('glean');
  await page.clock.setFixedTime(new Date('2026-03-08T11:10:00+05:45'));
  await page.reload();
  await expect(page.getByRole('main')).not.toContainText(/lucid/i);
  await click(page, 'Start practice');
  await expect(focus).toContainText('Due for review');
  await expect(recall).toBeFocused();
  await expect(focus.locator('li[aria-current=step]')).toContainText('Remember it later');
  await expect(focus).not.toContainText(/lucid/i);
  await expect(focus).toContainText('Clear and easy to understand.');
  await recall.fill('lucid');
  await click(page, 'Check word');
  await expect(result).toContainText('remembered it on another day');
  await expect(result).toContainText('2 days in a row');
  await expect(result).toContainText('Remembered after 1 day');
  await expect(focus.locator('li[data-result=first]')).toHaveCount(4);
  await expect(page.getByRole('banner')).toContainText('58 XP');
  await navigate(page, 'Progress');
  const later = page.locator('.progress-group').filter({ hasText: 'Remembered on another day' });
  await expect(page.locator('.skill-summary')).toContainText('From your last 2 sessions.');
  await expect(later).toContainText('1 of 5');
  await expect(page.locator('.records')).toContainText('You recalled lucid');
  await expect(page.locator('.forecast time')).toHaveAttribute(
    'datetime',
    new Date(
      (await localLibrary(page))!.savedWords.find((w) => w.word === 'lucid')!.srs!.dueAt,
    ).toISOString(),
  );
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
  await click(page, 'Start practice');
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
  await click(page, 'List view');
  await expect(page.locator('.entry [data-result=retry]')).toHaveCount(1);
  await expect(page.getByRole('banner')).toContainText('15 XP');
  await expect(page.getByRole('button', { name: /^Need recall/ })).toContainText('1');
  expect((await localLibrary(page))?.stats.totalReviews).toBe(3);
});

test('a word edited in another tab cannot be graded against the old meaning', async ({
  page,
  context,
}) => {
  await openStudio(page);
  await click(page, 'Add all five');
  await click(page, 'Start practice');
  const question = page.getByRole('region', { name: 'Word practice' });
  const answer = question.getByRole('button', { name: 'Clear and easy to understand.' });
  await expect(answer).toBeVisible();
  const editor = await context.newPage();
  await openStudio(editor);
  await navigate(editor, 'Wordbook');
  await openWord(editor, 'lucid');
  await click(editor, 'Edit word');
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
  await expect(page.getByText('Start a streak')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add word' })).toBeInViewport();
  const extra = page.getByText('More practice', { exact: true });
  const typing = page.getByRole('button', { name: /^Typing recall/ });
  const sample = page.getByRole('button', { name: 'Save and practice lucid' });
  await expect(typing).toBeVisible();
  await expect(sample).toBeHidden();
  await extra.press('Enter');
  await expect(typing).toBeVisible();
  await expect(sample).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start daily session' })).toBeVisible();
  await fits(page);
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

test('a private draft can be reviewed, cancelled and explicitly saved for sentence practice', async ({
  page,
}) => {
  const sentence = 'We took a walk along the coast.';
  await openStudio(page);
  await click(page, 'Edit daily goal');
  await page.getByLabel('Reviews per day').fill('2');
  await click(page, 'Save goal');
  await click(page, 'Add word');
  await page.getByLabel('Word or phrase').fill('coast');
  await page.getByLabel('Definition').fill('The land near the sea.');
  await click(page, 'Save word');
  await click(page, 'Start practice');
  const focus = page.getByRole('region', { name: 'Word practice' });
  await focus.getByRole('button', { name: 'The land near the sea.' }).click();
  await click(page, 'Try from memory');
  await focus.getByRole('textbox').fill('coast');
  await click(page, 'Check word');
  await expect(focus.getByRole('status')).toContainText('Daily goal reached');
  await click(page, 'Write your own');
  await focus.getByRole('textbox').fill(sentence);
  await click(page, 'Compare');
  await click(page, 'Yes, finish');
  expect(JSON.stringify(await localLibrary(page))).not.toContain(sentence);
  await click(page, 'Practice my sentence');
  await expect(page.getByLabel('Context sentence')).toHaveValue(sentence);
  await click(page, 'Close');
  expect(JSON.stringify(await localLibrary(page))).not.toContain(sentence);
  await click(page, 'Practice my sentence');
  await click(page, 'Save and practice');
  const bank = page.getByRole('dialog').getByRole('group', { name: 'Word bank' });
  await expect(bank).toBeVisible();
  expect((await localLibrary(page))?.savedWords[0].contextSentence).toBe(sentence);
  for (const tile of sentence.split(' ')) {
    await bank.getByRole('button', { name: tile, exact: true }).click();
  }
  await click(page, 'Check answer');
  await click(page, 'See results');
  await click(page, 'Exit practice');
  await navigate(page, 'Wordbook');
  await click(page, 'Card view');
  await expect(page.locator('.entry [data-result=first]')).toHaveCount(3);
});

test('rebuilding a saved sentence on Today preserves the original after writing', async ({
  page,
}) => {
  const sentence = 'We took a walk along the coast.';
  await page.setViewportSize({ width: 320, height: 740 });
  await openStudio(page);
  await click(page, 'Add word');
  await page.getByLabel('Word or phrase').fill('coast');
  await page.getByLabel('Definition').fill('The land near the sea.');
  await page.getByLabel('Context sentence').fill(sentence);
  await click(page, 'Save word');
  await click(page, 'Start practice');
  const focus = page.getByRole('region', { name: 'Word practice' });
  await focus.getByRole('button', { name: 'The land near the sea.' }).click();
  await click(page, 'Try from memory');
  await focus.getByRole('textbox').fill('coast');
  await click(page, 'Check word');
  await click(page, 'Use it in context');
  const bank = focus.getByRole('group', { name: 'Word bank' });
  await expect(bank).toBeVisible();
  await fits(page);
  for (const tile of sentence.split(' ')) {
    await bank.getByRole('button', { name: tile, exact: true }).click();
  }
  expect(await accessibilityIssues(page)).toEqual([]);
  await click(page, 'Check sentence');
  await expect(focus.getByRole('status')).toContainText('+18 XP');
  await click(page, 'Write your own');
  const draft = 'I love the coast in summer.';
  await focus.getByRole('textbox').fill(draft);
  await click(page, 'Compare');
  await click(page, 'Yes, finish');
  await expect(focus).toContainText(draft);
  await expect(focus.getByRole('button', { name: 'Practice my sentence' })).toHaveCount(0);
  const data = await localLibrary(page);
  expect(data?.savedWords[0].contextSentence).toBe(sentence);
  expect(JSON.stringify(data)).not.toContain(draft);
  await fits(page);
});

test('editing a chosen word keeps it in focus and shortcuts stay inside the exercise', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Add all five');
  await navigate(page, 'Wordbook');
  await openWord(page, 'glean');
  await click(page, 'Practice word');
  const focus = page.getByRole('region', { name: 'Word practice' });
  await expect(focus.locator('.headword')).toHaveText('glean');
  await click(page, 'Edit word');
  const definition = 'To collect small amounts of information.';
  await page.getByLabel('Definition').fill(definition);
  await page.getByLabel('Notes').pressSequentially('123');
  expect((await localLibrary(page))?.stats.totalReviews).toBe(0);
  await click(page, 'Save changes');
  await expect(focus.locator('.headword')).toHaveText('glean');
  const answer = focus.getByRole('button', { name: definition });
  await expect(answer).toBeVisible();
  const key = await answer.getAttribute('aria-keyshortcuts');
  expect(key).toMatch(/^[1-3]$/);
  await page.keyboard.press(key!);
  await expect(focus.getByRole('status')).toContainText('You found the meaning.');
  await page.keyboard.press('Enter');
  const input = focus.getByRole('textbox');
  await expect(input).toBeFocused();
  await input.fill('gleen');
  await page.keyboard.press('Enter');
  await expect(focus.getByRole('status')).toContainText('You typed “gleen”.');
  await expect(focus.locator('.headword')).toHaveText('glean');
  expect(JSON.stringify(await localLibrary(page))).not.toContain('gleen');
  await page.keyboard.press('Enter');
  await expect(focus).not.toContainText('gleen');
  await expect(focus.getByRole('button', { name: 'from', exact: true })).toBeVisible();
});
