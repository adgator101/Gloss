import { startPractice, type Drill } from '../packages/core/src/index.ts';
import { samples } from '../apps/web/src/library.ts';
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

async function answer(page: Page, question: Drill) {
  if (question.kind === 'typing' || question.kind === 'context') {
    await page
      .getByRole('textbox', { name: 'Your answer' })
      .fill(' ' + question.answer.toUpperCase() + ' ');
  } else if (question.kind === 'builder') {
    for (const tile of question.answer.split(' ')) {
      await page
        .getByRole('group', { name: 'Word bank' })
        .getByRole('button', { name: tile, exact: true, disabled: false })
        .first()
        .click();
    }
  } else {
    await page
      .locator('.choices button')
      .filter({ has: page.getByText(question.answer, { exact: true }) })
      .click();
  }
  await click(page, 'Check answer');
}

test('a first session includes every drill, recovers a missed word and keeps XP and history across reloads', async ({
  page,
}) => {
  await openStudio(page);
  await expect(page.getByText('0 XP', { exact: true })).toBeVisible();
  await click(page, 'Edit daily goal');
  await page.getByLabel('Reviews per day').fill('9');
  await click(page, 'Save goal');
  await click(page, 'Start daily session');
  const plan = startPractice(samples).questions;
  // The first eight questions cover the local starter set. Choices and tile
  // positions are shuffled, so interact by content rather than assuming order.
  const questions = [...plan, plan[0]];
  for (const [index, question] of questions.entries()) {
    if (index === 2) await page.setViewportSize({ width: 390, height: 790 });
    if (index === 5) await page.setViewportSize({ width: 320, height: 640 });
    const exercise = page.getByRole('region', { name: 'Exercise ' + (index + 1) });
    await expect(exercise).toBeVisible();
    await fits(page);
    if (!index) await click(page, 'I don’t know');
    else await answer(page, question);
    const feedback = page.getByRole('dialog').getByRole('status');
    await expect(feedback).toBeVisible();
    if (question.tip) await expect(feedback).toContainText(question.tip);
    if (index > 0) await expect(feedback).toContainText(index === 8 ? 'retry' : 'Correct');
    if (index > 0) await expect(page.locator('.gains')).toContainText('XP');
    await fits(page);
    await click(page, index === questions.length - 1 ? 'See results' : 'Continue');
  }
  const summary = page.getByRole('dialog');
  await expect(summary).toContainText('Session complete');
  await expect(summary).toContainText('8 of 9 correct');
  await expect(summary).toContainText('Recovered');
  await fits(page);
  await click(page, 'Exit practice');
  await page.reload();
  const xp = (await localLibrary(page))!.stats.xp!;
  expect(xp).toBeGreaterThan(80);
  await expect(page.getByRole('banner').getByText(xp + ' XP', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Your level' }).getByText('1-day streak'),
  ).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
    'value',
    '9',
  );
  await click(page, 'History');
  await expect(page.getByRole('dialog')).toContainText('1 of 1 missed');
  await click(page, 'Close');
  await click(page, 'Typing recall');
  await click(page, 'I don’t know');
  await expect(page.getByRole('dialog').getByRole('status')).toBeVisible();
  await click(page, 'Exit practice');
  await page.reload();
  await navigate(page, 'Progress');
  await click(page, 'History');
  await expect(page.getByRole('dialog')).toContainText('partial');
  await click(page, 'Close');
  await click(page, 'Practice missed words');
  await expect(page.getByRole('dialog')).toBeVisible();
  const saved = await localLibrary(page);
  expect(saved?.stats.totalReviews).toBe(10);
  expect(saved?.stats.correctReviews).toBe(8);
  expect(JSON.parse(saved!.practiceVault!).format).toBe('gloss-practice');
  expect(saved?.practiceVault).not.toMatch(/lucid|glean|session|attempts/);
});

test('flashcards and typing share progress and roll over at local midnight', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-07T23:59:00+05:45'));
  await openStudio(page);
  await click(page, 'Add all five');
  await expect(page.getByText('Recent words')).toBeVisible();
  await click(page, 'Flashcards');
  await click(page, 'Reveal meaning');
  await page.getByRole('button', { name: /good/i }).click();
  await expect(page.getByRole('dialog')).toContainText('2 of 5');
  await click(page, 'Exit practice');
  await expect(page.getByText('5 XP', { exact: true })).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-03-08T00:01:00+05:45'));
  await page.reload();
  await expect(page.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
    'value',
    '0',
  );
  await click(page, 'Typing recall');
  const prompt = await page.locator('.drill-prompt p').innerText();
  const word = samples.find((sample) => sample.definition === prompt)!;
  await page.getByLabel('Your answer').fill(word.word);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Correct');
  await click(page, 'Exit practice');
  await expect(
    page.getByRole('region', { name: 'Your level' }).getByText('2-day streak'),
  ).toBeVisible();
  // 15 for typing it, and 5 for remembering it since yesterday or for a new word.
  await expect(page.getByText(/^(20|25) XP$/)).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-03-10T00:01:00+05:45'));
  await page.reload();
  await expect(
    page.getByRole('region', { name: 'Your level' }).getByText('0-day streak'),
  ).toBeVisible();
  await navigate(page, 'Progress');
  await expect(page.locator('.records')).toContainText('2 days');
});

test('sentence builder uses a real saved sentence including repeated tokens', async ({ page }) => {
  await openStudio(page);
  await click(page, 'Add word');
  await page.getByLabel('Word or phrase').fill('lucid');
  await page.getByLabel('Definition').fill('Easy to understand.');
  await click(page, 'Save word');
  await click(page, 'Sentence builder');
  await page.getByLabel('Context sentence').fill('A different word.');
  await click(page, 'Save and practice');
  await expect(page.getByRole('alert')).toContainText('Use “lucid”');
  await expect(page.getByLabel('Context sentence')).toBeFocused();
  await page.getByLabel('Context sentence').fill('That lucid note was very very clear.');
  await click(page, 'Save and practice');
  const bank = page.getByRole('group', { name: 'Word bank' });
  await bank.getByText('That', { exact: true }).click();
  await click(page, 'Start over');
  await expect(button(page, 'Check answer')).toBeDisabled();
  for (const tile of 'That lucid note was very very clear.'.split(' ')) {
    await bank.getByRole('button', { name: tile, exact: true, disabled: false }).first().click();
  }
  await click(page, 'Check answer');
  await click(page, 'See results');
  await expect(page.getByRole('dialog')).toContainText('1 of 1 correct');
  await click(page, 'Exit practice');
  await click(page, 'History');
  await expect(page.getByRole('dialog')).toContainText('Sentence builder');
});

test('a perfect session explains its XP, and the goal bonus is paid exactly once', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Start daily session');
  const plan = startPractice(samples).questions;
  const dialog = page.getByRole('dialog');
  for (const [i, question] of plan.entries()) {
    await answer(page, question);
    await expect(page.locator('.gains')).toContainText(/\+\d+ XP/);
    if (i >= 2) await expect(page.locator('.gains')).toContainText(i + 1 + ' in a row');
    await click(page, i === plan.length - 1 ? 'See results' : 'Continue');
  }
  await expect(dialog).toContainText('A perfect round');
  await expect(dialog).toContainText('Bronze · Page turner');
  await expect(dialog).toContainText('Bronze · Sharp eye');
  await expect(dialog).toContainText('Level 2 unlocked!');
  await expect(dialog).toContainText('2 more reviews');
  const first = (await localLibrary(page))!.stats;
  expect(first.xp).toBeGreaterThan(100);
  await expect(page.locator('.xp-total')).toContainText('+' + first.xp);
  await click(page, 'Finish daily goal');
  for (let i = 0; i < 2; i++) {
    const prompt = await page.locator('.drill-prompt p').innerText();
    const word = samples.find((item) => item.definition === prompt)!;
    await page.getByLabel('Your answer').fill(word.word);
    await click(page, 'Check answer');
    if (i === 1) await expect(page.locator('.gains')).toContainText('Daily goal 20');
    await click(page, i === 1 ? 'See results' : 'Continue');
  }
  await expect(dialog).toContainText('Daily goal reached!');
  await expect(dialog).not.toContainText('Medal earned');
  await click(page, 'Done');
  await click(page, 'Typing recall');
  await click(page, 'I don’t know');
  await expect(page.locator('.gains')).toHaveCount(0);
  await click(page, 'Exit practice');
  const { xp, activity } = (await localLibrary(page))!.stats;
  expect(activity!.at(-1)).toMatchObject({ reviews: 11, correct: 10, xp, goal: true });
  await expect(page.getByRole('banner').getByText(xp + ' XP', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('banner')).toContainText('Level 2');
  await navigate(page, 'Progress');
  await expect(page.getByRole('heading', { name: 'Level 2', exact: true })).toBeVisible();
});

test('Match pairs words with meanings, forgives a mismatch and keeps the time', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openStudio(page);
  await click(page, 'Add all five');
  await click(page, 'Match');
  const words = page.getByRole('group', { name: 'Words', exact: true });
  const meanings = page.getByRole('group', { name: 'Meanings', exact: true });
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await words.getByRole('button', { name: 'lucid' }).click();
  await meanings.getByRole('button', { name: samples[1].definition }).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Not a pair');
  expect((await localLibrary(page))!.stats.totalReviews).toBe(0);
  for (const { word, definition } of samples) {
    await words.getByRole('button', { name: word }).click();
    await meanings.getByRole('button', { name: definition }).click();
  }
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('All matched');
  await expect(dialog).toContainText('5 of 6 correct');
  await expect(dialog).toContainText('Recovered');
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await click(page, 'Done');
  expect((await localLibrary(page))!.stats).toMatchObject({ totalReviews: 6, correctReviews: 5 });
  await click(page, 'History');
  await expect(dialog).toContainText('Match');
});

test('sentence tiles can be dragged, typed and moved by keyboard, and sound can be muted', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Add all five');
  await click(page, 'Sentence builder');
  const line = page.getByRole('group', { name: 'Your sentence' });
  const bank = page.getByRole('group', { name: 'Word bank' });
  await page.keyboard.press('h');
  await expect(line.getByRole('button')).toHaveText(['Her']);
  const tile = bank.getByRole('button', { name: 'lucid', exact: true });
  const from = (await tile.boundingBox())!;
  const to = (await line.getByRole('button').boundingBox())!;
  await page.mouse.move(from.x + 12, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(to.x + 4, to.y + 14, { steps: 5 });
  await page.mouse.up();
  await expect(line.getByRole('button')).toHaveText(['lucid', 'Her']);
  await line.getByRole('button', { name: 'lucid' }).press('ArrowRight');
  await expect(line.getByRole('button')).toHaveText(['Her', 'lucid']);
  await page.keyboard.press('Backspace');
  await expect(line.getByRole('button')).toHaveText(['Her']);
  const sounds = page.getByRole('button', { name: 'Practice sounds' });
  await expect(sounds).toHaveAttribute('aria-pressed', 'true');
  await sounds.click();
  await expect(sounds).toHaveAttribute('aria-pressed', 'false');
  expect((await localLibrary(page))!.stats.muted).toBe(true);
  expect((await localLibrary(page))!.stats.totalReviews).toBe(0);
});

test('flashcards are fully keyboard operable and distinguish missed and recalled cards', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openStudio(page);
  await click(page, 'Flashcards');
  const dialog = page.getByRole('dialog');
  for (let i = 0; i < 5; i++) {
    await expect(dialog).toContainText(i + 1 + ' of 5');
    await page.keyboard.press('Space');
    await expect(dialog).toContainText('How well did you remember it?');
    await fits(page);
    await page.keyboard.press(i === 0 ? '1' : '3');
  }
  await expect(dialog).toContainText('Session complete');
  // An honest “Again” pays the same as any other rating.
  await expect(page.locator('.xp-total')).toContainText('+25');
  await expect(page.locator('.deck-stats')).toContainText('1 again');
  await click(page, 'Done');
  await expect(page.getByText('25 XP', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
    'value',
    '5',
  );
  await click(page, 'Finish your goal');
  await expect(dialog).toContainText('Typing recall');
  await expect(page.getByLabel('Your answer')).toBeVisible();
  await click(page, 'Exit practice');
  await click(page, 'Sentence builder');
  await click(page, 'I don’t know');
  await expect(dialog.getByRole('status')).toContainText('You’ll see this one again');
});

test('streak targets change independently of earned days and medals', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-01T11:00:00+05:45'));
  await page.setViewportSize({ width: 320, height: 680 });
  await openStudio(page);
  await page.getByRole('button', { name: /^Edit streak challenge/ }).click();
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /7 days/ }).click();
  await click(page, 'Save challenge');
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByText('7-day challenge')).toBeVisible();
  await expect(page.getByText('No streak yet')).toBeVisible();
  await click(page, 'Add all five');
  for (const day of [1, 2, 3]) {
    await page.clock.setFixedTime(new Date('2026-03-0' + day + 'T11:00:00+05:45'));
    await page.reload();
    await click(page, 'Flashcards');
    await click(page, 'Reveal meaning');
    await page.getByRole('button', { name: /^Good/i }).click();
    await expect(dialog).toContainText(/2 of [1-5]/);
    await click(page, 'Exit practice');
  }
  await expect(page.getByText('3-day streak', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: /^Edit streak challenge/ }).click();
  await expect(dialog).toContainText('3 / 7 days');
  await expect(dialog).toContainText('Earned');
  await click(page, 'Close');
  await page.clock.setFixedTime(new Date('2026-03-05T11:00:00+05:45'));
  await page.reload();
  await navigate(page, 'Progress');
  await expect(page.getByRole('region', { name: 'Medals' })).toContainText(
    'Bronze · 3 days in a row',
  );
  await expect(page.getByRole('region', { name: 'Your level' })).toContainText('0-day streak');
  await fits(page);
});
