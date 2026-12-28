import { click, expect, fits, openStudio, test, localLibrary } from './fixtures.ts';
import { accessibilityIssues } from './accessibility.ts';
test('daily stars survive a pause, a miss and recovery, then reset for a new study day', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-07T11:00:00+05:45'));
  await openStudio(page);
  await click(page, 'Add all five');
  const home = page.getByRole('region', { name: 'Daily recall' });
  await expect(home.getByRole('img')).toHaveAccessibleName('0 of 3 stars');
  await click(page, 'Play now');
  const game = page.getByRole('dialog', { name: 'Daily recall' });
  const input = game.getByRole('textbox', { name: 'Your answer' });
  await expect(input).toBeFocused();
  await expect(game).not.toContainText(/lucid/i);
  await click(page, 'First letter');
  await expect(game).toContainText('Starts with “L”');
  await expect(input).toBeFocused();
  await input.pressSequentially('luced');
  await game.locator('.letter').nth(3).click();
  await page.keyboard.type('i');
  await expect(input).toHaveValue('lucid');
  await page.keyboard.press('Enter');
  // The first letter was a hint, so this pays the same as choosing an answer.
  await expect(game.locator('.gains')).toContainText('+10 XP');
  await expect(game.getByRole('img')).toHaveAccessibleName('1 of 3 stars');
  await click(page, 'Exit practice');
  await page.reload();
  await expect(home.getByRole('img')).toHaveAccessibleName('1 of 3 stars');
  await page.setViewportSize({ width: 320, height: 650 });
  await fits(page);
  await click(page, 'Continue recall');
  await expect(game).toContainText('To gather information');
  await fits(page);
  expect(await accessibilityIssues(page)).toEqual([]);
  await input.fill('gleem');
  await click(page, 'Check answer');
  await expect(game.getByRole('status')).toContainText('You’ll see this one again');
  await expect(game.locator('.letter.changed')).toHaveCount(2);
  await expect(game.getByRole('img')).toHaveAccessibleName('1 of 3 stars');
  await click(page, 'Continue');
  await input.fill('nuance');
  await click(page, 'Check answer');
  await expect(game.getByRole('img')).toHaveAccessibleName('2 of 3 stars');
  await click(page, 'Continue');
  await input.fill('glean');
  await click(page, 'Check answer');
  await expect(game.getByRole('status')).toContainText('retry');
  await click(page, 'See results');
  await expect(game.getByRole('heading', { name: 'Daily recall complete!' })).toBeVisible();
  await click(page, 'Done');
  await expect(home.getByRole('img')).toHaveAccessibleName('3 of 3 stars');
  await expect(home).toContainText('Come back tomorrow');
  expect((await localLibrary(page))?.stats.correctReviews).toBe(3);
  await page.clock.setFixedTime(new Date('2026-03-08T11:00:00+05:45'));
  await page.reload();
  await expect(home.getByRole('img')).toHaveAccessibleName('0 of 3 stars');
  await expect(home.getByRole('button', { name: 'Play now' })).toBeVisible();
});

test('an empty wordbook offers an explicit game and never adds words just by opening Today', async ({
  page,
}) => {
  await openStudio(page);
  expect(await localLibrary(page)).toBeUndefined();
  await click(page, 'Save 3 starter words and play');
  const game = page.getByRole('dialog', { name: 'Daily recall' });
  await expect(game.getByRole('textbox', { name: 'Your answer' })).toBeFocused();
  expect((await localLibrary(page))?.savedWords).toHaveLength(3);
  await click(page, 'Exit practice');
  await expect(
    page.getByRole('region', { name: 'Daily recall' }).getByRole('img'),
  ).toHaveAccessibleName('0 of 3 stars');
  expect((await localLibrary(page))?.stats.totalReviews).toBe(0);
});

test('Today grades the first tile guess once and keeps the game answers out of recent words', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Add all five');
  const guess = page.getByRole('textbox', { name: 'Daily guess' });
  await expect(guess).toBeVisible();
  // Neither the pile nor the recent words may print an answer of the round.
  await expect(page.getByRole('main')).not.toContainText(/lucid|glean|nuance/);
  await guess.fill('lucid');
  await guess.press('Enter');
  const game = page.getByRole('dialog', { name: 'Daily recall' });
  await expect(game.locator('.gains')).toContainText('+15 XP');
  await expect(game.getByRole('img')).toHaveAccessibleName('1 of 3 stars');
  await click(page, 'Continue');
  await expect(game).toContainText('To gather information');
  await click(page, 'Exit practice');
  await page.reload();
  await expect(page.locator('.puzzle')).toContainText('To gather information');
  expect((await localLibrary(page))?.stats.totalReviews).toBe(1);
});

test('a goal preset can be fine-tuned, cancelled and saved on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 670 });
  await openStudio(page);
  await click(page, 'Edit daily goal');
  const goal = page.getByRole('dialog', { name: 'Daily goal' });
  await goal.getByRole('button', { name: /Focused/ }).click();
  await click(page, 'One more review');
  await expect(goal.getByRole('status')).toContainText('16 to go');
  await fits(page);
  await page.keyboard.press('Escape');
  await click(page, 'Edit daily goal');
  await expect(goal.getByRole('spinbutton')).toHaveValue('10');
  await goal.getByRole('button', { name: /Light/ }).click();
  await click(page, 'One fewer review');
  await click(page, 'Save goal');
  await expect(goal).toBeHidden();
  await page.reload();
  await expect(page.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
    'max',
    '4',
  );
});
