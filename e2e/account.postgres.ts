import { fileURLToPath } from 'node:url';
import { chromium, expect, type Page } from '@playwright/test';
import { preview } from 'vite';
import { startFixture } from '../apps/api/tests/suite.ts';
import type { ApiStore } from '../apps/api/src/store.ts';
import { tooltip } from './tooltip.ts';

const root = fileURLToPath(new URL('../apps/web', import.meta.url));
const extension = fileURLToPath(new URL('../apps/extension/dist', import.meta.url));
const base = 'http://127.0.0.1:4396';
const phrase = 'river snowy woods summer noon';
function click(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true }).click();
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
    const login = async (page: Page, sub = subject) => {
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
      await page.goto(base);
      await click(page, 'Sign in with Google');
    };
    const studio = await context.newPage();
    await login(studio);
    await studio.getByLabel('Passphrase', { exact: true }).fill(phrase);
    await studio.getByLabel('Confirm passphrase').fill(phrase);
    await click(studio, 'Create recovery key');
    await studio.getByRole('checkbox').check();
    await click(studio, 'Create wordbook');
    await click(studio, 'Account');
    const user = await store.upsertGoogleUser(subject, 'learner@example.com');
    const library = () => store.getLibrary(user.id);
    expect((await library())?.version).toBe(1);
    await click(studio, 'Link extension');
    const code = await studio.getByLabel('Linking code').inputValue();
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
        if (String(input).startsWith('http://127.0.0.1:4396/v1/')) return request(input, init);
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
    await press('Save word');
    await press('Unlock to save', false);
    expect((await library())?.version).toBe(1);
    const bundled = await context.newPage();
    await bundled.goto(origin + '/studio/index.html');
    await bundled.getByLabel('Linking code').fill(code);
    await click(bundled, 'Link extension');
    await unlock(bundled);
    await reader.bringToFront();
    await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
    await press('Remove', false);
    // A second return to the tab has nothing left to repeat.
    const once = (await library())!.version;
    await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
    await press('Remove', false);
    expect((await library())!.version).toBe(once);
    const captured = await library();
    expect(captured!.version).toBeGreaterThan(1);
    expect(captured!.envelope).not.toMatch(/crescent|curved shape|reader.example|river snowy/);
    const popup = await context.newPage();
    await popup.goto(origin + '/index.html');
    await expect(popup.getByRole('region', { name: 'Recent words' })).toContainText('crescent');
    expect(await worker.evaluate(() => chrome.storage.local.get(null))).toEqual({});
    await studio.bringToFront();
    await studio.reload();
    await unlock(studio);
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
    const browser = await chromium.launch({
      channel: 'chromium',
      chromiumSandbox: !process.env.CI,
    });
    cleanup.push(() => browser.close());
    const other = await browser.newPage();
    await login(other);
    await other.getByLabel('Passphrase', { exact: true }).fill('wrong passphrase');
    await click(other, 'Unlock');
    await expect(other.getByRole('alert')).toContainText('Could not unlock');
    await unlock(other);
    await expect(other.getByRole('banner')).toContainText('75 XP to go');
    await expect(other.getByRole('region', { name: 'Daily recall' })).toContainText(
      'Come back tomorrow',
    );
    await expect(other.getByText('crescent', { exact: true }).first()).toBeVisible();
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
    await other.reload();
    await unlock(other);
    await expect(other.getByRole('progressbar', { name: 'Daily review goal' })).not.toHaveAttribute(
      'max',
      '15',
    );
    await click(other, 'Account');
    await click(other, 'Sign out');
    await expect(other.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
    await login(other, 'unrelated-subject');
    await expect(other.getByRole('heading', { name: 'Protect your wordbook' })).toBeVisible();
    await expect(other.getByText(/crescent/)).toHaveCount(0);
    // A previous browser user may have left words behind. Only the confirmed
    // import may combine these with the current encrypted account.
    await bundled.reload();
    await expect(bundled.getByRole('banner')).toContainText('75 XP to go');
    // Both standalone games must write to the same encrypted account. The
    // other client should see four reviews but just three logged exercises.
    const games = bundled.getByRole('region', { name: 'Practice games' });
    await games.getByRole('button', { name: /^Flashcards/ }).click();
    await click(bundled, 'Reveal meaning');
    await bundled.getByRole('button', { name: /^Good/i }).click();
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
    await studio.goto(base + '/#progress');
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
            savedAt: Date.now(),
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
    await expect(bundled.getByRole('dialog')).toContainText('Imported.');
    expect((await library())?.version).toBe(beforeImport!.version + 1);
    expect((await library())?.envelope).not.toContain('lantern');
    await studio.goto(base + '/#wordbook');
    await studio.reload();
    await unlock(studio);
    await expect(studio.getByRole('button', { name: 'lantern' })).toBeVisible();
    await expect(studio.getByRole('button', { name: 'crescent' })).toBeVisible();
    await click(bundled, 'Sign out');
    await expect(bundled.getByLabel('Linking code')).toBeVisible();
    expect(await worker.evaluate(() => chrome.storage.session.get('glossAccount'))).toEqual({});
    expect(errors).toEqual([]);
  } finally {
    for (const close of cleanup.reverse()) await close();
  }
}
