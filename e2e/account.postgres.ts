import { fileURLToPath } from 'node:url';
import { chromium, expect, type Page } from '@playwright/test';
import { preview } from 'vite';
import { startFixture } from '../apps/api/tests/suite.ts';
import type { ApiStore } from '../apps/api/src/store.ts';
import { accessibilityIssues } from './accessibility.ts';
import { tooltip } from './tooltip.ts';

const root = fileURLToPath(new URL('../apps/web', import.meta.url));
const extension = fileURLToPath(new URL('../apps/extension/dist', import.meta.url));
const base = 'http://127.0.0.1:4396';
const phrase = 'river snowy woods summer noon';
function click(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true }).click();
}
async function createWordbook(page: Page) {
  await page.getByLabel('Passphrase', { exact: true }).fill(phrase);
  await page.getByLabel('Confirm passphrase').fill(phrase);
  await click(page, 'Create recovery key');
  await page.getByRole('checkbox').check();
  await click(page, 'Create wordbook');
}
async function unlock(page: Page) {
  await page.getByLabel('Passphrase', { exact: true }).fill(phrase);
  await click(page, 'Unlock');
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toBeVisible();
}

// Only the external identity provider and dictionary are fixtures. Use the
// built clients, real API, real cookies, and the integration suite's private PG.
export async function browserAccount(store: ApiStore) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    chromiumSandbox: !process.env.CI,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  const cleanup: Array<() => Promise<unknown>> = [() => context.close()];
  try {
    context.setDefaultTimeout(7500);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const origin = 'chrome-extension://' + new URL(worker.url()).host;
    const fx = await startFixture(store, {
      GLOSS_WEB_ORIGIN: base,
      GLOSS_EXTENSION_ORIGINS: origin,
    });
    fx.config.apiOrigin = base;
    cleanup.push(fx.close);
    const server = await preview({
      root,
      logLevel: 'error',
      preview: { host: '127.0.0.1', port: 4396, strictPort: true, proxy: { '/v1': fx.base } },
    });
    cleanup.push(() => server.close());
    const subject = 'browser-account-test';
    const errors: string[] = [];
    const login = async (page: Page, sub = subject, path = '') => {
      page.setDefaultTimeout(7500);
      page.on('pageerror', (err) => errors.push(err.message));
      await page.route('https://accounts.google.com/**', (route) => {
        const args = new URL(route.request().url()).searchParams;
        expect(args.get('redirect_uri')).toBe(base + '/v1/auth/google/callback');
        fx.oauthForBrowser(args.get('nonce')!, sub);
        return route.fulfill({
          status: 302,
          headers: {
            Location: base + '/v1/auth/google/callback?code=fixture&state=' + args.get('state'),
          },
        });
      });
      await page.goto(base + path);
      await click(page, 'Sign in with Google');
    };
    const studio = await context.newPage();
    await login(studio, subject, '/link');
    await createWordbook(studio);
    await expect(studio).toHaveURL(base + '/link');
    await expect(studio.getByRole('button', { name: 'Connect extension' })).toBeVisible();
    await click(studio, 'Account');
    const user = await store.upsertGoogleUser(subject, 'learner@example.com');
    const library = () => store.getLibrary(user.id);
    expect((await library())?.version).toBe(1);
    const link = studio.getByRole('button', { name: 'Connect extension', exact: true });
    expect((await link.boundingBox())!.width).toBeGreaterThan(110);
    await expect(studio).toHaveURL(base + '/account');
    await click(studio, 'Edit profile');
    await studio.getByLabel('Display name').fill('Juniper');
    await click(studio, 'Save profile');
    await expect(studio.getByRole('heading', { name: 'Juniper' })).toBeVisible();
    expect((await library())!.envelope).not.toContain('Juniper');
    const check = studio.waitForResponse('**/v1/library?view=version');
    await studio.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect(await (await check).json()).toEqual({ ownerId: user.id, library: { version: 2 } });
    // Profile-only writes leave the original totals row untouched.
    expect((await store.getLibrary(user.id, 1))?.records).toEqual([]);

    expect(await accessibilityIssues(studio)).toEqual([]);
    await studio.setViewportSize({ width: 320, height: 690 });
    expect(await studio.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await studio.setViewportSize({ width: 1280, height: 820 });
    await context.route('https://reader.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Notes</title><p style="margin:120px;font-size:24px">A <span>crescent</span> moon rose.</p>',
      }),
    );
    await worker.evaluate(() => {
      const request = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        if (String(input) === 'https://api.dictionaryapi.dev/api/v2/entries/en/crescent')
          return Response.json([
            {
              word: 'crescent',
              meanings: [
                { partOfSpeech: 'noun', definitions: [{ definition: 'A curved shape.' }] },
              ],
            },
          ]);
        if (String(input).endsWith('/entries/en/cohesive'))
          return Response.json([
            {
              word: 'cohesive',
              phonetic: '/kəʊˈhiː.sɪv/',
              meanings: [
                {
                  partOfSpeech: 'noun',
                  definitions: [
                    { definition: 'A bonding substance.' },
                    { definition: 'A device that links parts of a text.' },
                  ],
                },
                { partOfSpeech: 'adjective', definitions: [{ definition: 'Having cohesion.' }] },
              ],
            },
          ]);
        if (String(input).endsWith('/entries/en/lantern'))
          return Response.json([
            {
              word: 'lantern',
              meanings: [
                { partOfSpeech: 'noun', definitions: [{ definition: 'A portable light.' }] },
              ],
            },
          ]);
        if (String(input).startsWith('http://127.0.0.1:4396/v1/')) {
          const state = globalThis as { loseReply?: boolean; failWrite?: boolean };
          if (state.failWrite && init?.method === 'PUT') {
            state.failWrite = false;
            throw new TypeError('Offline before commit');
          }
          const response = await request(input, init);
          if (state.loseReply && init?.method === 'PUT') {
            state.loseReply = false;
            throw new TypeError('The connection dropped.');
          }
          return response;
        }
        throw new Error('Unexpected request');
      };
    });
    const reader = await context.newPage();
    await reader.goto('https://reader.example/chapter?ticket=dont-save#private');
    await reader.locator('#gloss-extension-host').waitFor({ state: 'attached' });
    await reader.getByText('crescent', { exact: true }).dblclick();
    const press = await tooltip(reader);
    await press('Explain selected text with Gloss');
    // Saving before this browser is linked must not lose the word.
    const opening = context.waitForEvent('page');
    await press('Link to save');
    expect((await library())?.version).toBe(2);
    const bundled = await opening;
    await expect(bundled.getByRole('link', { name: 'Connect with Gloss' })).toBeVisible();
    await studio.bringToFront();
    await click(studio, 'Connect extension');
    const approved = studio.getByText('Extension connected', { exact: true });
    await expect(approved).toBeVisible({ timeout: 20000 });
    await expect(studio.getByText('Use a linking code instead')).toHaveCount(0);
    await expect(studio.getByText(/Connect the Gloss extension installed/)).toHaveCount(0);
    await expect(
      studio.locator('.account-security li').filter({ hasText: 'Browser extension' }),
    ).toHaveCount(1);
    await bundled.bringToFront();
    await unlock(bundled);
    await worker.evaluate(() => Object.assign(globalThis, { loseReply: true }));
    await reader.bringToFront();
    await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
    await press('Try saving again', false);
    const afterDrop = (await library())!.version;
    await press('Try saving again');
    await press('Remove', false);
    expect((await library())!.version).toBe(afterDrop);
    // A second return to the tab has nothing left to repeat.
    const once = (await library())!.version;
    await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
    await press('Remove', false);
    expect((await library())!.version).toBe(once);
    const captured = await library();
    expect(captured!.version).toBeGreaterThan(1);
    expect(captured!.records?.map((row) => row.kind).sort()).toEqual(['stats', 'word']);
    expect(JSON.stringify(captured)).not.toMatch(
      /crescent|curved shape|reader.example|river snowy/,
    );
    const popup = await context.newPage();
    await popup.goto(origin + '/index.html');
    await expect(popup.getByRole('region', { name: 'Recent words' })).toContainText('crescent');
    expect(await worker.evaluate(() => chrome.storage.local.get(null))).toEqual({});
    await studio.bringToFront();
    // Finish saving under the original approval before deliberately replacing the grant.
    await click(studio, 'Revoke');
    await expect(link).toBeVisible();
    await expect(
      studio.locator('.account-security li').filter({ hasText: 'Browser extension' }),
    ).toHaveCount(0);
    await click(studio, 'Connect extension');
    await expect(approved).toBeVisible({ timeout: 20000 });
    await bundled.reload();
    await unlock(bundled);
    await studio.bringToFront();
    await click(studio, 'Lock this tab');
    await unlock(studio);
    await expect(studio.getByRole('heading', { name: 'Juniper' })).toBeVisible();
    await studio.getByRole('navigation').getByRole('link', { name: 'Today' }).click();
    await click(studio, 'Start practice');
    await expect(studio.locator('.word-focus blockquote')).toContainText('A crescent moon rose.');
    await studio.getByRole('button', { name: 'A curved shape.' }).click();
    await expect(studio.getByRole('banner')).toContainText('90 XP to go');
    expect(await studio.evaluate(() => localStorage.length)).toBe(0);
    expect(await studio.evaluate(async () => await indexedDB.databases())).toEqual([]);
    await studio.reload();
    await unlock(studio);
    await click(studio, 'Play now');
    await studio.getByRole('textbox', { name: 'Your answer' }).fill('crescent');
    await click(studio, 'Check answer');
    await expect(studio.getByRole('dialog').getByRole('status')).toContainText('+15 XP');
    expect(await studio.evaluate(async () => await indexedDB.databases())).toEqual([]);
    const practiced = await library();
    expect(practiced!.version).toBeGreaterThan(captured!.version);
    expect(practiced!.records?.map((row) => row.kind).sort()).toEqual([
      'day',
      'session',
      'session',
      'stats',
      'word',
    ]);
    const browser = await chromium.launch({
      channel: 'chromium',
      chromiumSandbox: !process.env.CI,
    });
    cleanup.push(() => browser.close());
    const otherContext = await browser.newContext();
    otherContext.setDefaultTimeout(7500);
    const other = await otherContext.newPage();
    await login(other);
    await other.getByLabel('Passphrase', { exact: true }).fill('wrong passphrase');
    await click(other, 'Unlock');
    await expect(other.getByRole('alert')).toContainText('Could not unlock');
    await unlock(other);
    await expect(other.getByRole('banner')).toContainText('75 XP to go');
    await expect(other.getByRole('region', { name: 'Daily recall' })).toContainText(
      'Come back tomorrow',
    );
    await expect(other.getByRole('button', { name: 'Practice crescent' })).toBeVisible();
    await other.route('**/v1/library', (route) =>
      route.request().method() === 'PUT' ? route.abort() : route.continue(),
    );
    await click(other, 'Edit daily goal');
    await other.getByLabel('Reviews per day').fill('15');
    await click(other, 'Save goal');
    await expect(other.getByText(/Cannot reach Gloss/).first()).toBeVisible();
    expect((await library())?.version).toBe(practiced!.version);
    expect(await other.evaluate(() => localStorage.length)).toBe(0);
    expect(await other.evaluate(async () => await indexedDB.databases())).toEqual([]);
    await other.unroute('**/v1/library');
    await other.reload();
    await unlock(other);
    await expect(other.getByRole('progressbar', { name: 'Daily review goal' })).not.toHaveAttribute(
      'max',
      '15',
    );
    const sibling = await otherContext.newPage();
    await sibling.goto(base);
    await unlock(sibling);
    await sibling.getByRole('button', { name: /^Flashcards/ }).click();
    await expect(sibling.getByRole('dialog')).toContainText('crescent');
    await other.route('**/v1/auth/logout', (route) => route.abort(), { times: 1 });
    await click(other, 'Account');
    await click(other, 'Sign out');
    for (const page of [other, sibling]) {
      await expect(page.getByRole('alert')).toContainText('couldn’t confirm sign-out');
      await expect(page.getByText(/crescent|Juniper/)).toHaveCount(0);
    }
    await click(other, 'Retry sign-out');
    for (const page of [other, sibling])
      await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
    await sibling.close();
    await login(other, 'unrelated-subject');
    await expect(other.getByRole('heading', { name: 'Protect your wordbook' })).toBeVisible();
    await expect(other.getByText(/crescent/)).toHaveCount(0);
    await createWordbook(other);
    await click(other, 'Account');
    await click(other, 'Use a linking code instead');
    const secondCode = await other.getByLabel('Linking code').inputValue();
    // A previous browser user may have left words behind. Only the confirmed
    // import may combine these with the current encrypted account.
    await bundled.reload();
    await expect(bundled.getByRole('banner')).toContainText('75 XP to go');
    // Both standalone games must write to the same encrypted account. The
    // other client should see four reviews but just three logged exercises.
    const games = bundled.getByRole('region', { name: 'Practice games' });
    await games.getByRole('button', { name: /^Flashcards/ }).click();
    await click(bundled, 'Reveal meaning');
    // First fail before writing, then drop the reply after the database commits.
    await bundled.evaluate(() => {
      const send = window.fetch.bind(window);
      let writes = 0;
      window.fetch = async (input, init) => {
        if (init?.method !== 'PUT' || !String(input).endsWith('/v1/library'))
          return send(input, init);
        if (++writes === 1)
          return Response.json(
            { error: 'sensitive provider details' },
            {
              status: 503,
              headers: { 'X-Gloss-Request-Id': '1234567890abcdef1234' },
            },
          );
        const reply = await send(input, init);
        window.fetch = send;
        if (reply.ok) throw new TypeError('lost reply');
        return reply;
      };
    });
    await bundled.getByRole('button', { name: /^Good/i }).click();
    const problem = bundled.getByRole('alert');
    await expect(problem).toContainText('Couldn’t confirm “Good”');
    await expect(problem).toContainText('Reference 1234567890abcdef1234');
    await expect(bundled.getByRole('button', { name: 'Retry save' })).toBeFocused();
    await expect(problem).not.toContainText(/sensitive|npm|repository/);
    expect((await library())?.version).toBe(practiced!.version);
    await bundled.keyboard.press('1');
    await click(bundled, 'Retry save');
    await expect(problem).toContainText('Cannot reach Gloss');
    expect((await library())?.version).toBe(practiced!.version + 1);
    await click(bundled, 'Retry save');
    await expect(bundled.getByRole('dialog')).toContainText('Session complete');
    await click(bundled, 'Done');
    await games.getByRole('button', { name: /^Sentence builder/ }).click();
    const bank = bundled.getByRole('group', { name: 'Word bank' });
    for (const tile of ['A', 'crescent', 'moon', 'rose.']) {
      await bank.getByRole('button', { name: tile, exact: true }).click();
    }
    await click(bundled, 'Check answer');
    await expect(bundled.getByRole('dialog').getByRole('status')).toContainText('+15 XP');
    await click(bundled, 'Exit practice');
    expect((await library())?.version).toBe(practiced!.version + 2);
    await studio.goto(base + '/progress');
    await studio.reload();
    await unlock(studio);
    await expect(studio.locator('.day-detail dl')).toContainText('Reviews4Correct100%XP45');
    await expect(studio.locator('.day-words')).toContainText('3/3 correct');
    await expect(studio.locator('.lifetime')).toContainText('45');
    await expect(studio.locator('.lifetime')).toContainText('100%');
    expect(await studio.evaluate(() => localStorage.length)).toBe(0);
    expect(await studio.evaluate(async () => await indexedDB.databases())).toEqual([]);
    await worker.evaluate(() =>
      chrome.storage.local.set({
        savedWords: [
          {
            word: 'lantern',
            definition: 'A lamp',
            partOfSpeech: 'noun',
            phonetic: null,
            savedAt: Date.now() - 3 * 86_400_000,
          },
        ],
      }),
    );
    const beforeImport = await library();
    await click(bundled, 'Account');
    await click(bundled, 'Import previous browser data');
    await expect(bundled.getByText(/Merge 1 previous/)).toBeVisible();
    expect((await library())?.version).toBe(beforeImport!.version);
    await click(bundled, 'Confirm import');
    await expect(bundled.getByRole('status')).toContainText('Imported.');
    await expect(bundled.getByRole('heading', { name: 'Juniper' })).toBeVisible();
    expect((await library())?.version).toBe(beforeImport!.version + 1);
    expect((await library())?.envelope).not.toContain('lantern');
    await studio.goto(base + '/wordbook');
    await studio.reload();
    await unlock(studio);
    await expect(studio.getByRole('button', { name: 'lantern' })).toBeVisible();
    await expect(studio.getByRole('button', { name: 'crescent' })).toBeVisible();
    // A due word met on a page is recalled there. The save goes through but its
    // reply is lost, so the learner answers again and it must count once.
    await context.route('https://lamp.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Lamp</title><p style="margin:120px;font-size:24px">The <b>lantern</b> swung.</p>',
      }),
    );
    const lamp = await context.newPage();
    await lamp.goto('https://lamp.example/');
    await lamp.locator('#gloss-extension-host').waitFor({ state: 'attached' });
    const beforeLookup = (await library())!.version;
    await lamp.getByText('lantern', { exact: true }).dblclick();
    const answer = await tooltip(lamp);
    await answer('Explain selected text with Gloss');
    await answer('Show meaning');
    expect(await answer.text()).toContain('A lamp');
    const beforeRecall = (await library())!.version;
    expect(beforeRecall).toBe(beforeLookup + 1);
    expect(
      (await store.getLibrary(user.id, beforeLookup))?.records?.map((row) => row.kind).sort(),
    ).toEqual(['day', 'stats']);
    await worker.evaluate(() => Object.assign(globalThis, { loseReply: true }));
    await answer('I knew it');
    await expect.poll(answer.text).toContain('Cannot reach Gloss');
    expect((await library())!.version).toBe(beforeRecall + 1);
    await answer('I knew it');
    await answer('Remove', false);
    expect(await answer.text()).toMatch(/\+5 XP\. Again in/);
    expect((await library())!.version).toBe(beforeRecall + 1);
    await lamp.close();
    await studio.goto(base + '/progress');
    await unlock(studio);
    await expect(studio.locator('.day-detail dl')).toContainText('Reviews5');
    await expect(studio.locator('.day-detail dl')).toContainText('Lookups1');
    // A multi-meaning entry near the top of a short, dark viewport.
    await reader.bringToFront();
    await reader.setViewportSize({ width: 390, height: 440 });
    await reader.emulateMedia({ colorScheme: 'dark' });
    await reader.goto('https://reader.example/story');
    await reader.locator('#gloss-extension-host').waitFor({ state: 'attached' });
    await reader.locator('p').evaluate((p) => {
      p.style.margin = '20px';
      p.innerHTML = 'A <span>cohesive</span> team.';
    });
    await reader.locator('span').dblclick();
    const choose = await tooltip(reader);
    const beforeFailure = (await library())!.version;
    await worker.evaluate(() => Object.assign(globalThis, { failWrite: true }));
    await choose('Explain selected text with Gloss');
    await expect.poll(choose.text).toContain('couldn’t confirm this lookup');
    expect((await library())!.version).toBe(beforeFailure);
    await choose('Having cohesion.', true, 'radio');
    await choose('Save word');
    await choose('Remove', false);
    await studio.goto(base + '/wordbook');
    await unlock(studio);
    await studio.getByRole('button', { name: /^cohesive\b/i }).click();
    await expect(studio.getByRole('dialog')).toContainText('Having cohesion.');
    await expect(studio.getByRole('dialog')).toContainText('A cohesive team.');
    await reader.bringToFront();
    await choose('Remove');
    await choose('Save word', false);
    await click(bundled, 'Sign out');
    await click(bundled, 'Use a code instead');
    await expect(bundled.getByLabel('Linking code')).toBeVisible();
    expect(await worker.evaluate(() => chrome.storage.session.get('glossAccount'))).toEqual({});
    await expect.poll(choose.text).not.toContain('Having cohesion.');
    await bundled.getByLabel('Linking code').fill(secondCode);
    await click(bundled, 'Link extension');
    await unlock(bundled);
    await expect(bundled.getByText(/crescent|lantern|cohesive/)).toHaveCount(0);
    await reader.bringToFront();
    await reader.locator('span').dblclick();
    await choose('Explain selected text with Gloss');
    await choose('Save word', false);
    await expect.poll(choose.text).not.toContain('Remove');
    // A browser restart loses session storage. Authorization survives but the key must be unlocked.
    await worker.evaluate(() => chrome.storage.session.clear());
    await expect(bundled.getByRole('heading', { name: 'Unlock your wordbook' })).toBeVisible();
    await unlock(bundled);
    await bundled.route('**/v1/auth/logout', (route) => route.abort(), { times: 1 });
    await click(bundled, 'Account');
    await click(bundled, 'Sign out');
    await expect(bundled.getByRole('alert')).toContainText('could not confirm');
    expect(await worker.evaluate(() => chrome.storage.session.get('glossAccount'))).toEqual({});
    await sharingJourney(studio, other);
    await rotateCredentials(studio);
    expect(errors).toEqual([]);
  } finally {
    for (const close of cleanup.reverse()) await close();
  }
}

async function sharingJourney(a: Page, b: Page) {
  for (const [page, handle] of [
    [a, 'juniper'],
    [b, 'marigold'],
  ] as const) {
    await page.goto(base + '/friends');
    await unlock(page);
    await page.getByPlaceholder('your_handle').fill(handle);
    await click(page, 'Create handle');
    await expect(page.getByText('@' + handle, { exact: true })).toBeVisible();
  }
  await a.goto(base + '/friends#invite=marigold');
  await a.reload();
  await unlock(a);
  await expect(a.getByPlaceholder('friend_handle')).toHaveValue('marigold');
  await click(a, 'Send request');
  await expect(a.getByText('Pending', { exact: true })).toBeVisible();
  await click(b, 'Refresh');
  await expect(b.getByRole('heading', { name: 'Friend requests' })).toBeVisible();
  expect(await accessibilityIssues(b)).toEqual([]);
  await click(b, 'Accept');
  await expect(b.getByRole('button', { name: 'Nudge' })).toBeVisible();
  await b.getByText('Privacy & nudges').click();
  const nudges = b.getByRole('checkbox', { name: 'Allow practice nudges' });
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
  await click(a, 'Refresh');
  await expect(a.getByRole('button', { name: 'Nudges off' })).toBeDisabled();
  await nudges.check();
  await expect(nudges).toBeEnabled();
  await expect(nudges).toBeChecked();
  await click(a, 'Refresh');
  await expect(a.getByRole('button', { name: 'Nudge' })).toBeEnabled();
  await click(a, 'Week');
  await a.getByRole('combobox').selectOption({ label: '@marigold' });
  await click(a, 'Send card');
  await expect(a.getByText('Card sent!')).toBeVisible();
  await click(a, 'Nudge');
  await expect(a.getByRole('button', { name: 'Nudged' })).toBeDisabled();
  await b.getByRole('navigation').getByRole('link', { name: 'Today' }).click();
  await b.getByRole('link', { name: /A friend nudged/ }).click();
  await expect(b.getByText('Time for a little practice?')).toBeVisible();
  await click(b, 'View Week card from juniper');
  await expect(b.getByRole('dialog').locator('canvas')).toBeVisible();
  await click(b, 'Close');
  await expect(b.getByRole('main')).not.toContainText(/crescent|lantern|learner@example/);

  expect(await accessibilityIssues(a)).toEqual([]);
  for (const width of [320, 390, 768, 970, 1024]) {
    await a.setViewportSize({ width, height: 800 });
    expect(await a.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await a.setViewportSize({ width: 1280, height: 820 });
  await click(a, 'Month');
  const download = a.waitForEvent('download');
  await a.getByRole('link', { name: 'Save PNG' }).click();
  const png = await download;
  expect(png.suggestedFilename()).toMatch(/^gloss-month-.*[.]png$/);
  await click(a, 'Trophies');
  await expect(a.locator('.recap-art canvas')).toHaveAccessibleName(/trophies earned/);
  await click(a, 'Withdraw');
  await expect(a.getByText('Card removed for both of you.')).toBeVisible();
  await click(b, 'Refresh');
  await expect(b.locator('.mini-card')).toHaveCount(0);
  await click(b, 'Remove');
  await click(b, 'Remove friend');
  await expect(b.getByText('Connection removed.')).toBeVisible();
  await click(a, 'Refresh');
  await a.getByPlaceholder('friend_handle').fill('marigold');
  await click(a, 'Send request');
  await expect(a.getByText('Pending', { exact: true })).toBeVisible();
  await click(b, 'Refresh');
  await click(b, 'Block');
  await click(b, 'Confirm block');
  await expect(b.getByText(/Blocked. You won’t/)).toBeVisible();
  await click(a, 'Refresh');
  await a.getByPlaceholder('friend_handle').fill('marigold');
  await click(a, 'Send request');
  await expect(a.getByRole('alert')).toContainText('unavailable');
  await click(a, 'Dismiss');
  await b.getByText('Privacy & nudges').click();
  await click(b, 'Unblock');
  await expect(b.getByText(/Unblocked. You can/)).toBeVisible();
  const nav = a.getByRole('navigation');
  await nav.getByRole('link', { name: 'Progress' }).click();
  await a.getByRole('link', { name: 'Share weekly recap' }).click();
  await expect(a.getByRole('button', { name: 'Week', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await nav.getByRole('link', { name: 'Progress' }).click();
  await a.getByRole('link', { name: 'Share trophy collection' }).click();
  await expect(a.getByRole('button', { name: 'Trophies' })).toHaveAttribute('aria-pressed', 'true');
  await nav.getByRole('link', { name: 'Today' }).click();
  await click(a, 'Edit daily goal');
  await a.getByLabel('Reviews per day').fill('1');
  await click(a, 'Save goal');
  await a.getByRole('link', { name: /Preview card/ }).click();
  await expect(a.getByRole('button', { name: 'Today', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
}

async function rotateCredentials(page: Page) {
  await click(page, 'Account');
  await click(page, 'Change passphrase');
  await page.getByLabel('Current passphrase').fill(phrase);
  const next = 'a different phrase for the test';
  await page.getByLabel('New passphrase', { exact: true }).fill(next);
  await page.getByLabel('Repeat new passphrase').fill(next);
  await click(page, 'Create new key');
  const key = await page.getByLabel('New recovery key', { exact: true }).inputValue();
  await page.getByRole('checkbox', { name: 'I saved the new recovery key' }).check();
  await click(page, 'Save new credentials');
  await page.getByLabel('Passphrase', { exact: true }).fill(phrase);
  await click(page, 'Unlock');
  await expect(page.getByRole('alert')).toContainText('Could not unlock');
  await click(page, 'Use recovery key');
  await page.getByLabel('Recovery key', { exact: true }).fill(key);
  await click(page, 'Unlock');
  await expect(page.getByRole('heading', { name: 'Juniper' })).toBeVisible();
  await click(page, 'Sign out everywhere');
  await click(page, 'Confirm sign-out');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
}
