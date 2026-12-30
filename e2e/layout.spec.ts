import { accessibilityIssues } from './accessibility.ts';
import type { Page } from '@playwright/test';
import { button, click, expect, fits, navigate, openStudio, openWord, test } from './fixtures.ts';

test('Studio fits small phones, tablets and laptops with empty and populated libraries', async ({
  page,
}) => {
  await openStudio(page);
  for (const width of [320, 375, 430, 600, 768, 950, 1024, 1440]) {
    await page.setViewportSize({ width, height: 740 });
    await fits(page);
    await expect(button(page, 'Add word')).toBeInViewport();
    await expect(button(page, 'Import')).toBeInViewport();
    await expect(button(page, 'Start daily session')).toBeHidden();
    await expect(page.getByRole('navigation')).toBeInViewport();
  }
  await click(page, 'Add all five');
  await expect(page.getByText('Recent words')).toBeVisible();
  for (const width of [320, 390, 768, 801, 1024, 1280]) {
    await page.setViewportSize({ width, height: 760 });
    for (const tab of ['Wordbook', 'Progress', 'Today'] as const) {
      await navigate(page, tab);
      if (tab === 'Today') {
        await expect(button(page, 'Start practice')).toBeInViewport();
        await expect(page.locator('.word-focus')).toHaveCount(0);
      }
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
    if (word === 'lucid') {
      await page.getByText('Part of speech, tags and notes').click();
      await page.getByLabel('Tags').fill('journal');
      await page.getByText('Part of speech, tags and notes').click();
    }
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
  await openWord(page, 'lucid');
  await click(page, 'Edit word');
  await expect(page.getByLabel('Context sentence')).toHaveValue('A lucid explanation helped me.');
  await page.getByLabel('Tags').clear();
  await click(page, 'Save changes');
  await expect(page.locator('.entry')).toHaveCount(2);
});

test('Today shows a capture in context and waits for the learner to start', async ({ page }) => {
  const sentence = 'The router verifies services and routes traffic.';
  await openStudio(page);
  await click(page, 'Add word');
  await expect(page.getByLabel('Word or phrase')).toBeFocused();
  await expect(page.getByLabel('Notes')).toBeHidden();
  await page.getByLabel('Word or phrase').fill('routes');
  await page.getByLabel('Definition').fill('Directs something along a path.');
  await page.getByLabel('Context sentence').fill(sentence);
  await click(page, 'Save word');
  const row = page.getByRole('button', { name: /Practice routes/ });
  await expect(page.locator('.word-focus')).toHaveCount(0);
  await expect(page.locator('main .primary:visible')).toHaveText('Start practice');
  await accessibility(page);
  await click(page, 'Start practice');
  await expect(page.locator('.headword')).toHaveText('routes');
  await expect(page.locator('.hero')).toHaveCount(0);
  await expect(page.locator('.word-focus blockquote')).toContainText(sentence);
  await expect(page.locator('.word-focus mark')).toHaveText('routes');
  expect(new URL(page.url()).pathname).toBe('/practice');
  await page.goBack();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.locator('.headword')).toHaveText('routes');
  await page.reload();
  await expect(row).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
  await expect(page.locator('.word-focus')).toHaveCount(0);
  await expect(page.getByRole('banner')).toContainText('0 XP');
});

test('Wordbook keeps search, filters and word actions when moving between cards and list', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Add all five');
  await navigate(page, 'Wordbook');
  await expect(page.locator('.piles .entry')).toHaveCount(5);
  await page.getByLabel('Search words').fill('glean');
  await expect(page.locator('.entry')).toHaveCount(1);
  await click(page, 'Shelf view');
  await expect(page.locator('.bookcase .entry')).toHaveCount(1);
  await click(page, 'List view');
  await expect(page.getByRole('button', { name: 'List view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.entry')).toContainText('glean');
  await page.setViewportSize({ width: 320, height: 690 });
  await fits(page);
  await click(page, 'Card view');
  await fits(page);
  await page.getByLabel('Search words').clear();
  await page.getByLabel('Sort words').selectOption('A to Z');
  await expect(page.locator('.entry strong')).toHaveText([
    'deft',
    'glean',
    'linger',
    'lucid',
    'nuance',
  ]);
  await click(page, 'Practice glean');
  await expect(page.locator('.headword')).toHaveText('glean');
});

test('Flashcards and Sentence builder launch directly and allow ungraded corrections', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Add all five');
  await page.setViewportSize({ width: 375, height: 790 });
  const games = page.getByRole('region', { name: 'Practice games' });
  await games.getByRole('button', { name: /Flashcards/ }).click();
  const deck = page.getByRole('dialog', { name: 'Flashcards' });
  await expect(deck.getByText('Tap to flip')).toBeVisible();
  await accessibility(page);
  await deck.getByText('Tap to flip').click();
  await expect(deck).toContainText('Clear and easy');
  await accessibility(page);
  await click(page, 'Flip back');
  await expect(deck).not.toContainText('Clear and easy');
  await click(page, 'Exit practice');
  await games.getByRole('button', { name: /Sentence builder/ }).click();
  const bank = page.getByRole('group', { name: 'Word bank' });
  await bank.getByRole('button').first().click();
  await bank.getByRole('button').nth(1).click();
  await click(page, 'Undo');
  await expect(page.getByRole('group', { name: 'Your sentence' }).getByRole('button')).toHaveCount(
    1,
  );
  await expect(bank.getByRole('button').nth(1)).toBeEnabled();
  await fits(page);
  await accessibility(page);
  await click(page, 'Exit practice');
  await expect(page.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
    'value',
    '0',
  );
});
test('the activity chart separates review volume, exercise results and lifetime accuracy', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-01T11:00:00+05:45'));
  await openStudio(page);
  await click(page, 'Add all five');
  await page.getByLabel('Daily guess').fill('lucid');
  await click(page, 'Check answer');
  await click(page, 'Exit practice');
  await page.clock.setFixedTime(new Date('2026-03-08T11:00:00+05:45'));
  await page.reload();
  await click(page, 'Flashcards');
  await click(page, 'Reveal meaning');
  await page.getByRole('button', { name: /^Again/i }).click();
  await expect(page.getByRole('dialog')).toContainText('comes back in 10 minutes');
  await click(page, 'Exit practice');
  await navigate(page, 'Progress');
  const activity = page.getByRole('region', { name: 'Review activity' });
  const detail = activity.locator('.day-detail');
  await expect(activity).toContainText('2 days with your words');
  await expect(activity).toContainText('2 reviews in the past year');
  await expect(page.getByRole('region', { name: 'All time' })).toContainText('50%');
  await expect(detail.getByRole('heading')).toHaveText('Today');
  await expect(detail).toContainText('0%');
  await expect(page.locator('.day-words')).toHaveCount(0);
  const day = activity.getByRole('slider', { name: 'Day' });
  await expect(day).toHaveAttribute('aria-valuetext', 'Sunday, March 8, 1 review');
  await day.press('ArrowLeft');
  await expect(day).toHaveAttribute('aria-valuetext', 'Sunday, March 1, 1 review');
  await expect(detail).toContainText('5 words');
  await expect(page.locator('.day-words')).toContainText('lucid');
  await page.setViewportSize({ width: 320, height: 740 });
  await fits(page);
  await accessibility(page);
  await page.locator('.day-words button').first().click();
  await expect(page.getByRole('dialog', { name: 'lucid' })).toContainText('1 practice day');
});

test('Progress describes the collection and saves a picture of the week on this device', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });
  await page.clock.setFixedTime(new Date('2026-03-04T11:00:00+05:45'));
  await openStudio(page);
  await click(page, 'Add all five');
  await page.getByLabel('Daily guess').fill('lucid');
  await click(page, 'Check answer');
  await click(page, 'Exit practice');
  await navigate(page, 'Progress');
  const week = page.getByRole('region', { name: 'This week' });
  await expect(week.getByRole('heading')).toHaveText('You collected 5 words this week');
  const pending = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Save as a picture' }).click();
  expect((await pending).suggestedFilename()).toBe('gloss-week-2026-03-02.png');
  const forecast = page.getByRole('group', { name: 'Reviews by day' });
  const days = forecast.getByRole('button');
  await expect(days).toHaveCount(14);
  await expect(days.first()).toHaveAccessibleName(/Today, .*0 reviews/);
  await expect(days.first().locator('.bar')).toHaveCSS('height', '0px');
  await expect(days.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.forecast-day')).toContainText('lucid');
  await days.first().click();
  await expect(page.locator('.forecast-day')).toContainText('Nothing due');
  await days.nth(1).focus();
  await page.keyboard.press('Enter');
  await page.locator('.forecast-day button').first().click();
  await expect(page.getByRole('dialog', { name: 'lucid' })).toBeVisible();
  await click(page, 'Close');
  await page.getByRole('button', { name: 'L, 2' }).click();
  await expect(page.locator('.collection-facts .word-links')).toContainText('linger');
  await page.getByText('How do I earn XP?').click();
  await accessibility(page);
  // Without a review this week, look back at the last one instead of at zeros.
  await page.clock.setFixedTime(new Date('2026-03-09T09:00:00+05:45'));
  await page.reload();
  await expect(page.getByRole('region', { name: 'Last week' })).toContainText('5 words');
});

test('the Wordbook explains a few words and offers new ones to collect', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-04T11:00:00+05:45'));
  await openStudio(page);
  await expect(page).toHaveTitle('Gloss');
  await click(page, 'Add all five');
  await navigate(page, 'Wordbook');
  await expect(page.locator('.piles')).toContainText('Clear and easy to understand.');
  await expect(page.getByRole('region', { name: 'A word to revisit' })).toContainText('“');
  const discover = page.locator('.discover');
  const add = discover.getByRole('button', { name: /^Add / });
  await expect(add).toHaveCount(3);
  const word = (await discover.locator('strong').first().textContent())!;
  await add.first().click();
  await expect(add).toHaveCount(2);
  await expect(page.locator('.entry')).toHaveCount(6);
  await expect(page.locator('.piles')).toContainText(word);
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 760 });
    await fits(page);
  }
  await accessibility(page);
});

test('every page has its own address and old links with a # still work', async ({ page }) => {
  await openStudio(page);
  await navigate(page, 'Wordbook');
  expect(new URL(page.url()).pathname).toBe('/wordbook');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wordbook');
  expect(
    await page.locator('.brand img').evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
  await page.goto('/#progress');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Progress');
  expect(page.url()).toMatch(/\/progress$/);
  await page.goto('/wordbook/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wordbook');
  expect(page.url()).toMatch(/\/wordbook$/);
  await page.goto('/not-a-page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today');
});

test('Focus fills the window from edge to edge', async ({ page }) => {
  await openStudio(page);
  await click(page, 'Save and practice lucid');
  await click(page, 'Focus');
  for (const [width, height] of [
    [1440, 900],
    [768, 1000],
    [375, 740],
  ]) {
    await page.setViewportSize({ width, height });
    await fits(page);
    const area = await page.locator('.word-focus').boundingBox();
    expect(area).toMatchObject({ x: 0, width });
    expect(Math.round(area!.y + area!.height)).toBeGreaterThanOrEqual(height - 1);
  }
  await accessibility(page);
});

test('Today can switch layouts in place, keep a guess and remember the view in this tab', async ({
  page,
}) => {
  await openStudio(page);
  await click(page, 'Compact view');
  await expect(button(page, 'Add word')).toBeVisible();
  await click(page, 'Add all five');
  await page.getByLabel('Daily guess').fill('luc');
  await click(page, 'Classic view');
  await expect(page.getByLabel('Daily guess')).toHaveValue('luc');
  await click(page, 'Compact view');
  for (const width of [320, 375, 660, 930, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await fits(page);
    await expect(button(page, 'Start practice')).toBeInViewport();
  }
  await accessibility(page);
  await navigate(page, 'Progress');
  await navigate(page, 'Today');
  await page.reload();
  await click(page, 'Classic view');
  await expect(page.locator('.reading-nook')).toBeVisible();
});

test('Save As starts on the click, writes a full PNG, and offers a download on failure', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let count = 0;
    Reflect.set(
      window,
      'showSaveFilePicker',
      async ({ suggestedName }: { suggestedName: string }) => {
        if (!navigator.userActivation.isActive || !suggestedName.endsWith('.png')) throw Error();
        count++;
        if (count === 2) throw new DOMException('Cancel', 'AbortError');
        if (count === 3) throw new DOMException('Denied', 'NotAllowedError');
        const bytes: number[] = [];
        return {
          createWritable: async () =>
            new WritableStream<Uint8Array>({
              write(chunk) {
                if (!bytes.length) bytes.push(...chunk.slice(0, 24));
              },
              close() {
                const header = new DataView(Uint8Array.from(bytes).buffer);
                if (
                  header.getUint32(0) !== 0x89504e47 ||
                  header.getUint32(16) !== 1080 ||
                  header.getUint32(20) !== 1350
                )
                  throw Error();
              },
            }),
        };
      },
    );
  });
  await openStudio(page);
  await click(page, 'Add all five');
  await page.getByLabel('Daily guess').fill('lucid');
  await click(page, 'Check answer');
  await click(page, 'Exit practice');
  await navigate(page, 'Progress');
  const save = button(page, 'Save as a picture');
  await save.click();
  await expect(page.getByText('PNG saved.')).toBeVisible();
  await save.click();
  await expect(page.locator('.save-status')).toHaveCount(0);
  await save.click();
  const fallback = page.getByRole('link', { name: 'Download PNG' });
  await expect(fallback).toBeVisible();
  const pending = page.waitForEvent('download');
  await fallback.click();
  expect(await (await pending).failure()).toBeNull();
});
