import { chromium, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { base, click, createWordbook, unlock, testStudio } from './accountFixture.ts';
import type { ApiStore } from '../apps/api/src/store.ts';
import { accessibilityIssues } from './accessibility.ts';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const close = (p: Page) => click(p, 'Close');
const refresh = async (p: Page) => {
  await click(p, 'Refresh friends');
  await expect(button(p, 'Refresh friends')).toBeEnabled();
};

async function invitation(b: Page) {
  await click(b, 'Account');
  await click(b, 'Edit profile');
  await b.getByLabel('Display name').fill('Marigold');
  await click(b, 'Save profile');
  await expect(b.getByRole('heading', { name: 'Marigold' })).toBeVisible();
  await b.getByRole('navigation').getByRole('link', { name: 'Friends' }).click();
  await expect(b.getByText(/create handle/i)).toHaveCount(0);
  await click(b, 'Add friend');
  await expect(b.getByRole('dialog')).toContainText('Marigold');
  await expect(b.getByRole('dialog')).not.toContainText('marigold@example.com');
  let copied = '';
  await b.exposeFunction('saveTestLink', (value: string) => {
    copied = value;
  });
  await b.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: Reflect.get(window, 'saveTestLink') },
    });
  });
  await click(b, 'Copy invite link');
  await expect(button(b, 'Link copied')).toBeVisible();
  expect(await accessibilityIssues(b)).toEqual([]);
  await close(b);
  return copied;
}

async function nudgeSettings(a: Page, b: Page) {
  await click(b, 'Privacy & nudges');
  const nudges = b.getByRole('switch', { name: 'Allow practice nudges' });
  await expect(b.getByRole('switch', { name: 'Find me by email' })).not.toBeChecked();
  await b.route(
    '**/v1/friends',
    (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()),
    { times: 1 },
  );
  await nudges.uncheck();
  await expect(b.getByRole('alert')).toContainText('Cannot reach Gloss');
  await expect(nudges).toBeChecked();
  await click(b, 'Dismiss');
  await nudges.uncheck();
  await expect(nudges).toBeEnabled();
  await expect(nudges).not.toBeChecked();
  await refresh(a);
  await expect(button(a, 'Nudges off · Marigold')).toBeDisabled();
  await nudges.check();
  await expect(nudges).toBeEnabled();
  await expect(nudges).toBeChecked();
  expect(await accessibilityIssues(b)).toEqual([]);
  await close(b);
  await refresh(a);
  await expect(button(a, 'Nudge · Marigold')).toBeEnabled();
}

async function exportImage(a: Page) {
  await a.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        write: async (items: ClipboardItem[]) => {
          const data = await items[0].getType('image/png');
          if (data.size < 10000) throw new Error('Expected an image');
        },
      },
    });
  });
  await a.evaluate(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });
  await click(a, 'Open Today recap');
  await click(a, 'Week');
  await click(a, 'Month');
  const save = a.getByRole('link', { name: 'Save PNG' });
  await expect(save).toHaveAttribute('download', /^gloss-month-.*[.]png$/);
  const download = a.waitForEvent('download');
  await save.click();
  const png = await download;
  expect(png.suggestedFilename()).toMatch(/^gloss-month-.*[.]png$/);
  const bytes = await readFile(await png.path());
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1080, 1350]);
  await click(a, 'Copy image');
  await expect(a.getByRole('dialog')).toContainText('Image copied');
  await click(a, 'Trophies');
  await expect(a.locator('.recap-art canvas')).toHaveAccessibleName(/trophies earned/);
  await expect(save).toHaveAttribute('download', 'gloss-trophies.png');
  await close(a);
}

async function socialActions(a: Page, b: Page) {
  await click(a, 'Send a recap to Marigold');
  await expect(a.getByRole('combobox').locator('option:checked')).toHaveText('Marigold');
  await click(a, 'Week');
  expect(await accessibilityIssues(a)).toEqual([]);
  await click(a, 'Send card');
  await expect(a.getByText('Card sent to Marigold!')).toBeVisible();
  await click(a, 'Nudge · Marigold');
  await expect(button(a, 'Nudged · Marigold')).toBeDisabled();
  await b.getByRole('navigation').getByRole('link', { name: 'Today' }).click();
  await b.getByRole('link', { name: /A friend nudged/ }).click();
  await expect(b.getByText('Juniper nudged you')).toBeVisible();
  await b.getByRole('button', { name: /Juniper sent you a weekly recap/ }).click();
  await expect(b.getByRole('dialog').locator('canvas')).toBeVisible();
  await click(b, 'Send a recap back');
  await expect(b.getByRole('combobox').locator('option:checked')).toHaveText('Juniper');
  await close(b);
  await expect(b.getByRole('main')).not.toContainText(/crescent|lantern|learner@example/);
  expect(await accessibilityIssues(a)).toEqual([]);
  for (const width of [320, 390, 768, 970, 1024]) {
    await a.setViewportSize({ width, height: 800 });
    expect(await a.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await click(a, 'Open Month recap');
    expect(await a.getByRole('dialog').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await close(a);
  }
  await a.setViewportSize({ width: 1280, height: 820 });
  await exportImage(a);
  await a.getByRole('button', { name: /You sent a weekly recap to Marigold/ }).click();
  await click(a, 'Withdraw card');
  await expect(a.getByText('Card removed for both of you.')).toBeVisible();
  await refresh(b);
  await expect(b.locator('.moment-card')).toHaveCount(0);
}

async function profileSharing(a: Page, b: Page) {
  await click(b, 'Account');
  await click(b, 'Edit profile');
  await b.getByLabel('Display name').fill('Marie');
  const change = b.getByRole('checkbox', { name: /Show Marie to friends/ });
  await expect(change).not.toBeChecked();
  await click(b, 'Save profile');
  await expect(b.getByRole('heading', { name: 'Marie' })).toBeVisible();
  await refresh(a);
  await expect(button(a, 'Send a recap to Marigold')).toBeVisible();
  await click(b, 'Edit profile');
  await change.check();
  await click(b, 'Save profile');
  await expect(b.getByText('Profile and Friends updated.')).toBeVisible();
  await refresh(a);
  await expect(button(a, 'Send a recap to Marie')).toBeVisible();
  await b.getByRole('navigation').getByRole('link', { name: 'Friends' }).click();
}

async function requestControls(a: Page, b: Page, url: string) {
  await click(b, 'Manage friendship with Juniper');
  await click(b, 'Remove friend');
  await click(b, 'Confirm removal');
  await expect(b.getByText('Connection removed.')).toBeVisible();
  await refresh(a);
  await click(a, 'Add friend');
  const target = a.getByLabel('Email address or invite link');
  await target.fill('marigold@example.com');
  await click(a, 'Send request');
  await expect(a.getByRole('alert')).toContainText('Can’t send to this address');
  await click(b, 'Privacy & nudges');
  const discovery = b.getByRole('switch', { name: 'Find me by email' });
  await discovery.check();
  await expect(discovery).toBeEnabled();
  await close(b);
  await click(a, 'Send request');
  await expect(a.getByText('Waiting for a reply')).toBeVisible();
  await click(a, 'Cancel request');
  await expect(a.getByText('Request cancelled.')).toBeVisible();
  await click(a, 'Add friend');
  await target.fill(url);
  await click(a, 'Open invitation');
  await click(a, 'Send friend request');
  await expect(a.getByText('Waiting for a reply')).toBeVisible();
  await refresh(b);
  await click(b, 'Manage request from Juniper');
  await click(b, 'Block this person');
  await click(b, 'Confirm block');
  await expect(b.getByText(/Blocked. You won’t/)).toBeVisible();
  await refresh(a);
  await click(a, 'Add friend');
  await target.fill(url);
  await click(a, 'Open invitation');
  await expect(a.getByRole('alert')).toContainText('unavailable');
  await close(a);
  await click(b, 'Privacy & nudges');
  await click(b, 'Unblock');
  await expect(b.getByText(/Unblocked. You can/)).toBeVisible();
  await click(b, 'Reset invite link');
  await click(b, 'Replace link');
  await expect(b.getByText('Old invite links are no longer valid.')).toBeVisible();
  await close(b);
  await click(a, 'Add friend');
  await target.fill(url);
  await click(a, 'Open invitation');
  await expect(a.getByRole('alert')).toContainText('unavailable');
  await close(a);
}

export async function entryPoints(a: Page) {
  const nav = a.getByRole('navigation');
  await nav.getByRole('link', { name: 'Progress' }).click();
  await a.getByRole('link', { name: 'Share weekly recap' }).click();
  await expect(button(a, 'Week')).toHaveAttribute('aria-pressed', 'true');
  await close(a);
  await nav.getByRole('link', { name: 'Progress' }).click();
  await a.getByRole('link', { name: 'Share trophy collection' }).click();
  await expect(button(a, 'Trophies')).toHaveAttribute('aria-pressed', 'true');
  await close(a);
  await nav.getByRole('link', { name: 'Today' }).click();
  await click(a, 'Edit daily goal');
  await a.getByLabel('Reviews per day').fill('1');
  await click(a, 'Save goal');
  await a.getByRole('link', { name: /Preview card/ }).click();
  await expect(button(a, 'Today')).toHaveAttribute('aria-pressed', 'true');
  await close(a);
}

export async function browserFriends(store: ApiStore) {
  const browser = await chromium.launch({ channel: 'chromium', chromiumSandbox: !process.env.CI });
  const cleanup: Array<() => Promise<unknown>> = [() => browser.close()];
  try {
    const subject = 'browser-friend-juniper';
    const { login, errors } = await testStudio(store, cleanup, subject);
    const a = await (await browser.newContext()).newPage();
    const b = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
    await login(a, subject, '/account');
    await createWordbook(a);
    await click(a, 'Edit profile');
    await a.getByLabel('Display name').fill('Juniper');
    await click(a, 'Save profile');
    await expect(a.getByRole('heading', { name: 'Juniper' })).toBeVisible();
    await login(b, 'browser-friend-marigold', '/account', 'marigold@example.com');
    await createWordbook(b);
    await sharingJourney(a, b);
    expect(errors).toEqual([]);
  } finally {
    for (const close of cleanup.reverse()) await close();
  }
}

async function sharingJourney(a: Page, b: Page) {
  const url = await invitation(b);
  expect(url.startsWith(base + '/friends#invite=')).toBe(true);
  expect(new URL(url).hash).toMatch(/^#invite=[0-9a-f-]{36}$/);
  await a.context().clearCookies();
  await a.goto(url);
  await expect(a.getByText(/Someone invited you/)).toBeVisible();
  await click(a, 'Sign in with Google');
  await unlock(a);
  await expect(a.getByRole('dialog', { name: 'Friend invitation' })).toContainText('Marigold');
  await expect(a.getByRole('dialog')).toContainText('Juniper');
  await refresh(b);
  await expect(b.getByRole('region', { name: 'Friend requests' })).toHaveCount(0);
  await click(a, 'Send friend request');
  await expect(a.getByText('Waiting for a reply')).toBeVisible();
  await expect(a).toHaveURL(base + '/friends');
  await refresh(b);
  await expect(b.getByRole('region', { name: 'Friend requests' })).toContainText('Juniper');
  expect(await accessibilityIssues(b)).toEqual([]);
  await click(b, 'Accept');
  await expect(button(b, 'Nudge · Juniper')).toBeVisible();
  await nudgeSettings(a, b);
  await socialActions(a, b);
  await profileSharing(a, b);
  await requestControls(a, b, url);
}
