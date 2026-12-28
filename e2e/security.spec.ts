import { readFile } from 'node:fs/promises';
import type { Page, Route } from '@playwright/test';
import {
  click,
  expect,
  field,
  fits,
  localLibrary,
  navigate,
  openStudio,
  openWord,
  test,
} from './fixtures.ts';

async function partialSession(page: Page) {
  await click(page, 'Typing recall');
  await click(page, 'I don’t know');
  await expect(page.getByRole('dialog').getByRole('status')).toBeVisible();
  await click(page, 'Exit practice');
}

test('the production preview enforces same-origin resources and renders untrusted text literally', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') requests.push(request.url());
  });
  const response = await openStudio(page);
  const headers = response.headers();
  const csp = headers['content-security-policy'];
  for (const rule of [
    "script-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "connect-src 'self'",
    "form-action 'none'",
  ])
    expect(csp).toContain(rule);
  expect(csp).not.toMatch(/unsafe-(inline|eval)/);
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['strict-transport-security']).toContain('includeSubDomains');
  const definition = '<img src="disallowed.png" alt="untrusted markup"> & "quotes"';
  await click(page, 'Add word');
  await field(page, 'word').fill('vivid');
  await field(page, 'definition').fill(definition);
  await page.getByText('Part of speech, tags and notes').click();
  await field(page, 'notes').fill('Private notebook');
  await field(page, 'tags').fill('work, story');
  await click(page, 'Save word');
  await navigate(page, 'Wordbook');
  await click(page, 'Card view');
  await expect(page.locator('.meaning')).toHaveText(definition);
  await expect(page.locator('.meaning img')).toHaveCount(0);
  await page.getByLabel('Search words').fill('notebook');
  await page.getByLabel('Filter by tag').selectOption('work');
  await expect(page.locator('.entry')).toHaveCount(1);
  await page.getByLabel('Search words').fill('nothing here');
  await click(page, 'Clear filters');
  await openWord(page, 'vivid');
  await expect(page.locator('.word-meaning')).toHaveText(definition);
  await expect(page.locator('.word-page img')).toHaveCount(0);
  await click(page, 'Edit word');
  await expect(field(page, 'notes')).toHaveValue('Private notebook');
  await click(page, 'Close');
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  expect(await page.context().cookies()).toEqual([]);
});

test('a stale tab cannot overwrite words saved in another tab', async ({ page, context }) => {
  await openStudio(page);
  const stale = await context.newPage();
  await openStudio(stale);
  await click(stale, 'Add word');
  await field(stale, 'word').fill('ripple');
  await field(stale, 'definition').fill('A small wave.');
  await click(page, 'Add all five');
  await expect(page.getByText('Recent words')).toBeVisible();
  await click(stale, 'Save word');
  await expect(stale.getByRole('alert')).toContainText('changed in another tab');
  await stale.reload();
  await navigate(stale, 'Wordbook');
  await expect(stale.locator('.entry')).toHaveCount(5);
  await expect(stale.locator('.entry').filter({ hasText: 'ripple' })).toHaveCount(0);
});

test('portable backup encrypts history and progress and rejects a wrong passphrase without writes', async ({
  page,
  second,
}) => {
  await openStudio(page);
  await partialSession(page);
  await click(page, 'Flashcards');
  await click(page, 'Reveal meaning');
  await page.getByRole('button', { name: /good/i }).click();
  await expect(page.getByRole('dialog')).toContainText('2 of 4');
  await click(page, 'Exit practice');
  await navigate(page, 'Wordbook');
  await click(page, 'Export');
  await click(page, 'Encrypted backup');
  const pass = 'temporary browser-test secret';
  await field(page, 'secret').fill(pass);
  await field(page, 'confirm').fill(pass);
  await click(page, 'Create backup');
  const pending = page.waitForEvent('download');
  await click(page, 'Download encrypted backup');
  const file = await pending;
  const bytes = await readFile(await file.path());
  expect(bytes.toString()).not.toMatch(
    /lucid|practice|attempts|linger|temporary browser-test|correctReviews/,
  );
  const other = await second.newPage();
  await openStudio(other);
  const importFile = () =>
    other.locator('input[type=file]').setInputFiles({
      name: file.suggestedFilename(),
      mimeType: 'application/json',
      buffer: bytes,
    });
  await importFile();
  await field(other, 'secret').fill('a different passphrase');
  await click(other, 'Unlock and import');
  await expect(other.getByRole('alert')).toContainText('Could not unlock');
  expect(await localLibrary(other)).toBeUndefined();
  await field(other, 'secret').fill(pass);
  await click(other, 'Unlock and import');
  await expect(other.getByRole('region', { name: 'Review schedule' })).toBeVisible();
  expect((await localLibrary(other))?.savedWords).toHaveLength(5);
  await click(other, 'History');
  await expect(other.getByRole('dialog')).toContainText('partial');
  await click(other, 'Close');
  await importFile();
  await field(other, 'secret').fill(pass);
  await click(other, 'Unlock and import');
  await expect(other.getByRole('dialog')).toHaveCount(0);
  await expect(other.getByText('5 XP', { exact: true })).toBeVisible();
  await navigate(other, 'Wordbook');
  await expect(other.locator('.entry')).toHaveCount(5);
});

test('encrypted Drive sync handles wrong keys, cross-profile recovery, edits, removal and locking', async ({
  page,
  context,
  second,
}) => {
  const user = { id: 'fixture-owner', email: 'studio@example.org' };
  let snapshot: { version: string; format: string; content?: string } = {
    version: 'new',
    format: 'new',
  };
  const writes: string[] = [];
  const pass = 'test sync passphrase';
  let recovery = '';
  const fakeDrive = async (route: Route) => {
    const req = route.request();
    const op = new URL(req.url()).searchParams.get('op');
    if (op === 'status') return route.fulfill({ json: { configured: true, user } });
    if (op === 'read') return route.fulfill({ json: { ownerId: user.id, snapshot } });
    if (op === 'write') {
      const data = req.postDataJSON();
      expect(data.version).toBe(snapshot.version);
      expect(JSON.parse(data.content).format).toBe('gloss-sync-vault');
      expect(data.content).not.toMatch(/lucid|glean|deft|Personal diary|attempts|correctReviews/);
      expect(data.content).not.toContain(pass);
      expect(data.content).not.toContain(recovery);
      writes.push(data.content);
      snapshot = {
        version: 'fixture:' + writes.length,
        format: 'encrypted',
        content: data.content,
      };
      return route.fulfill({ json: { version: snapshot.version } });
    }
    throw new Error('Unexpected Drive operation');
  };
  for (const profile of [context, second]) await profile.route('**/api/drive?op=*', fakeDrive);
  await page.setViewportSize({ width: 320, height: 740 });
  await openStudio(page);
  await partialSession(page);
  await click(page, 'Drive sync');
  await click(page, 'Set up encrypted sync');
  await field(page, 'passphrase').fill(pass);
  await field(page, 'confirm').fill(pass);
  await click(page, 'Create recovery key');
  recovery = await page.locator('.cloud-settings code').innerText();
  expect(recovery.length).toBe(44);
  await fits(page);
  await click(page, 'Enable encrypted sync');
  await expect(page.getByText(/Last synced/)).toBeVisible();
  await click(page, 'Lock sync');
  await expect(page.getByText(/Drive sync is locked/)).toBeVisible();
  await click(page, 'Close');
  expect(writes).toHaveLength(1);
  const other = await second.newPage();
  await openStudio(other);
  await click(other, 'Drive sync');
  await click(other, 'Set up encrypted sync');
  await field(other, 'passphrase').fill('incorrect phrase');
  await click(other, 'Unlock and sync');
  await expect(other.getByRole('alert')).toContainText('Could not unlock Drive');
  expect(writes).toHaveLength(1);
  await click(other, 'Use recovery key');
  await field(other, 'passphrase').fill(recovery);
  await click(other, 'Unlock and sync');
  await expect(other.getByText(/Last synced/)).toBeVisible();
  await click(other, 'Close');
  await click(other, 'History');
  await expect(other.getByRole('dialog')).toContainText('1 of 1 missed');
  await click(other, 'Close');
  await navigate(other, 'Wordbook');
  await expect(other.locator('.entry')).toHaveCount(5);
  await other.locator('.entry button').first().click();
  await click(other, 'Edit word');
  await field(other, 'notes').fill('Personal diary');
  await click(other, 'Save changes');
  await expect.poll(() => writes.length).toBe(2);
  await other.locator('.entry button').last().click();
  await click(other, 'Edit word');
  await click(other, 'Remove');
  await click(other, 'Confirm removal');
  await expect.poll(() => writes.length).toBe(3);
  await page.bringToFront();
  await click(page, 'Drive sync');
  await click(page, 'Unlock sync');
  await field(page, 'passphrase').fill(pass);
  await click(page, 'Unlock and sync');
  await expect(page.getByText(/Last synced/)).toBeVisible();
  await click(page, 'Close');
  await navigate(page, 'Wordbook');
  await expect(page.locator('.entry')).toHaveCount(4);
  await page.getByLabel('Search words').fill('Personal diary');
  await expect(page.locator('.entry')).toHaveCount(1);
  await page.locator('.entry button').click();
  await click(page, 'Edit word');
  await expect(field(page, 'notes')).toHaveValue('Personal diary');
  await fits(page);
  expect(writes).toHaveLength(3);
});

test('an account change during a Drive read stops sync before any write', async ({ page }) => {
  let writes = 0;
  await page.route('**/api/drive?op=*', async (route) => {
    const op = new URL(route.request().url()).searchParams.get('op');
    if (op === 'status')
      return route.fulfill({
        json: { configured: true, user: { id: 'first', email: 'first@example.com' } },
      });
    if (op === 'read')
      return route.fulfill({
        json: { ownerId: 'second', snapshot: { format: 'new', version: 'new' } },
      });
    writes++;
    return route.abort();
  });
  await openStudio(page);
  await click(page, 'Drive sync');
  await click(page, 'Set up encrypted sync');
  await expect(page.getByRole('alert')).toContainText('account changed');
  expect(writes).toBe(0);
  expect(await localLibrary(page)).toBeUndefined();
});
