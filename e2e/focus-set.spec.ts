import type { Page } from '@playwright/test';
import { samples } from '../apps/web/src/library.ts';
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

async function finishStarter(page: Page, index: number, miss = false) {
  const word = samples[index];
  const focus = page.getByRole('region', { name: 'Word practice' });
  await expect(focus.locator('.headword')).toHaveText(word.word);
  await focus.getByRole('button', { name: word.definition }).click();
  await click(page, 'Try from memory');
  await expect(focus).not.toContainText(word.word);
  await focus.getByRole('textbox').fill(miss ? 'incorrect spelling' : word.word);
  await click(page, 'Check word');
  await click(page, 'Use it in context');
  if (!index) expect(await accessibilityIssues(page)).toEqual([]);
  await focus
    .getByRole('button', { name: ['explanation', 'from', 'of', 'flick', 'in'][index], exact: true })
    .click();
  if (miss) {
    await click(page, 'Try again');
    await focus.getByRole('textbox').fill(word.word);
    await click(page, 'Check word');
    await expect(focus.getByRole('status')).toContainText('retry');
  }
}

test('focus sets end with a precise recap and never cycle through future reviews', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-07T11:00:00+05:45'));
  await openStudio(page);
  await click(page, 'Add all five');
  await click(page, 'Start practice');
  await click(page, 'Focus');
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(button(page, 'Start daily session')).toHaveCount(0);
  const recap = page.getByRole('region', { name: 'Focus results' });
  for (let i = 0; i < 3; i++) {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Word ' + (i + 1) + ' of 3');
    await finishStarter(page, i, i === 1);
    await click(page, i === 2 ? 'See recap' : 'Next word');
  }
  await expect(recap).toContainText('3 words practiced');
  await expect(recap).toContainText('8 of 9 right on the first try');
  await expect(recap).toContainText('+121 XP');
  await expect(recap.getByRole('listitem').filter({ hasText: 'glean' })).toContainText(
    'Recall on retry',
  );
  await expect(recap).not.toContainText('incorrect spelling');
  await expect(recap).not.toContainText('linger');
  expect((await localLibrary(page))?.stats.totalReviews).toBe(10);
  for (const width of [1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    await fits(page);
  }
  expect(await accessibilityIssues(page)).toEqual([]);
  await click(page, 'Start next set');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 2');
  await finishStarter(page, 3);
  await click(page, 'Next word');
  await finishStarter(page, 4);
  await click(page, 'See recap');
  await expect(recap).toContainText('2 words practiced');
  await expect(recap).toContainText('+76 XP');
  await expect(button(page, 'Start next set')).toHaveCount(0);
  await click(page, 'Back to Today');
  await expect(page.getByRole('banner')).toContainText('197 XP');
  const schedule = page.getByRole('region', { name: 'Review schedule' });
  await expect(page.getByRole('region', { name: 'Review schedule' })).toContainText(
    '5 words practiced today',
  );
  await expect(schedule).toContainText('Next review today');
  await expect(schedule.locator('time')).toHaveAttribute(
    'datetime',
    new Date('2026-03-07T11:10:00+05:45').toISOString(),
  );
  await expect(page.getByRole('region', { name: 'Word practice' })).toHaveCount(0);
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await page.reload();
  await expect(schedule).toBeVisible();
  await click(page, 'Practice early');
  await expect(page.locator('.word-focus')).toContainText('Recall');
  await expect(page.locator('.word-focus')).not.toContainText('Due for review');
  const after = await localLibrary(page);
  expect(after?.stats.totalReviews).toBe(16);
  expect(after?.savedWords.find((w) => w.word === 'glean')?.srs?.dueAt).toEqual(
    Date.parse('2026-03-07T11:10:00+05:45'),
  );
  await page.clock.setFixedTime(new Date('2026-03-07T11:11:00+05:45'));
  await page.reload();
  await expect(page.getByRole('main')).not.toContainText(/glean/i);
  await click(page, 'Start practice');
  await expect(page.locator('.word-focus')).toContainText('Due for review');
  await click(page, 'Focus');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 1');
  await expect(page.getByRole('main')).not.toContainText(/glean/i);
  await page.getByRole('textbox').fill('glean');
  await click(page, 'Check word');
  await click(page, 'See recap');
  await expect(recap).toContainText('1 of 1 right on the first try');
  await expect(recap).toContainText('+15 XP');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('banner')).toContainText('212 XP');
});

test('a learner can switch views without losing a typed answer or a private draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 710 });
  await openStudio(page);
  await click(page, 'Save and practice lucid');
  const focus = page.getByRole('region', { name: 'Word practice' });
  await focus.getByRole('button', { name: samples[0].definition }).click();
  await click(page, 'Try from memory');
  await focus.getByRole('textbox').fill('luci');
  await click(page, 'Focus');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 1');
  await expect(focus.getByRole('textbox')).toHaveValue('luci');
  await expect(focus.getByRole('textbox')).toBeFocused();
  await fits(page);
  await page.keyboard.press('d');
  await page.keyboard.press('Escape');
  await expect(focus.getByRole('textbox')).toHaveValue('lucid');
  await click(page, 'Check word');
  await click(page, 'Use it in context');
  await focus.getByRole('button', { name: 'explanation', exact: true }).click();
  await click(page, 'Write your own');
  const draft = 'My colleague gave a lucid account.';
  await focus.getByRole('textbox').fill(draft);
  await click(page, 'Focus');
  await expect(focus.getByRole('textbox')).toHaveValue(draft);
  await click(page, 'Compare');
  await click(page, 'Yes, finish');
  await expect(focus).toContainText(draft);
  await click(page, 'Practice my sentence');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page, 'Exit focus')).toBeVisible();
  await click(page, 'See recap');
  await expect(page.getByRole('region', { name: 'Focus results' })).toContainText('3 of 3');
  expect(JSON.stringify(await localLibrary(page))).not.toContain(draft);
  await page.getByRole('link', { name: 'See progress' }).click();
  await expect(page.locator('h1')).toHaveText('Progress');
  await navigate(page, 'Today');
  await expect(page.getByRole('region', { name: 'Review schedule' })).toContainText('Next review');
  await expect(page.getByRole('region', { name: 'Review schedule' })).toContainText(
    '1 word practiced today',
  );
  expect((await localLibrary(page))?.stats.totalReviews).toBe(3);
});

test('saving an optional sentence leads back to the set recap after the builder closes', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Save and practice lucid');
  await click(page, 'Focus');
  await finishStarter(page, 0);
  await click(page, 'Write your own');
  const draft = 'We need a lucid report.';
  await page.getByRole('textbox').fill(draft);
  await click(page, 'Compare');
  await click(page, 'Yes, finish');
  await click(page, 'Practice my sentence');
  await expect(page.getByLabel('Context sentence')).toHaveValue(draft);
  await click(page, 'Save and practice');
  await expect(page.getByRole('group', { name: 'Word bank' })).toBeVisible();
  await click(page, 'Exit practice');
  await expect(page.getByRole('region', { name: 'Focus results' })).toContainText(
    '1 word practiced',
  );
  await click(page, 'Back to Today');
  await expect(page.getByRole('region', { name: 'Review schedule' })).toBeVisible();
  const data = await localLibrary(page);
  expect(data?.savedWords[0].contextSentence).toBe(draft);
  expect(data?.stats.totalReviews).toBe(3);
});

test('opening Focus directly leaves an empty library alone and hides the next-day answer', async ({
  page,
}) => {
  const date = new Date('2026-03-07T11:00:00+05:45');
  await page.clock.setFixedTime(date);
  await page.goto('/focus');
  await expect(button(page, 'Add word')).toBeVisible();
  await expect(button(page, 'Save and practice lucid')).toBeHidden();
  expect(await localLibrary(page)).toBeUndefined();
  await click(page, 'Save and practice lucid');
  await finishStarter(page, 0);
  await click(page, 'Finish word');
  await page.clock.setFixedTime(new Date(date.getTime() + 86400000 + 300000));
  // Focus consumes the one-shot route and replaces it with /. Reloading here races that transition.
  await page.goto('/focus');
  await expect(page.locator('h1')).toHaveText('Word 1 of 1');
  await expect(page.getByRole('main')).not.toContainText(/lucid/i);
  await expect(page.getByRole('textbox')).toBeFocused();
  await expect(page.locator('li[aria-current=step]')).toContainText('Remember it later');
  expect(new URL(page.url()).pathname).toBe('/');
  await page.keyboard.type('lucid');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('remembered it on another day');
  await click(page, 'See recap');
  await expect(page.getByRole('region', { name: 'Focus results' })).toContainText('1 of 1');
  await expect(page.getByRole('region', { name: 'Focus results' })).toContainText('+20 XP');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('banner')).toContainText('58 XP');
});
