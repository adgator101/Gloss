import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import type { Library } from '../apps/web/src/library.ts';

export { expect };

// All browser tests use disposable profiles and the local production build.
// Fail on runtime errors, blocked CSP operations, or outbound requests.
async function watch(
  context: BrowserContext,
  baseURL: string,
  run: (context: BrowserContext) => Promise<void>,
) {
  const issues: string[] = [];
  context.on('page', (page) => {
    page.on('pageerror', (e) => issues.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') issues.push(msg.text().slice(0, 160));
    });
  });
  await context.route('**/*', (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin === baseURL) return route.continue();
    issues.push('Unexpected network origin ' + origin);
    return route.abort();
  });
  await run(context);
  expect(issues).toEqual([]);
}

export const test = base.extend<{ second: BrowserContext }>({
  context: async ({ context, baseURL }, use) => watch(context, baseURL!, use),
  second: async ({ browser, baseURL }, use) => {
    const context = await browser.newContext({ baseURL });
    try {
      await watch(context, baseURL!, use);
    } finally {
      await context.close();
    }
  },
});

export const button = (page: Page, name: string) =>
  ['Flashcards', 'Typing recall', 'Sentence builder', 'Match'].includes(name)
    ? page.getByRole('button', { name: new RegExp('^' + name + '( |$)') })
    : page.getByRole('button', { name, exact: true });
export async function click(page: Page, name: string) {
  if (['Add all five', 'Save and practice lucid', 'Start daily session'].includes(name)) {
    const more = page.locator('details.lesson-tools');
    await more.waitFor();
    if (!(await more.evaluate((element) => element.hasAttribute('open'))))
      await more.locator('summary').click();
  }
  await button(page, name).click();
}
// Books, cards and rows all open the same page about one word.
export const openWord = (page: Page, word: string) =>
  page.getByRole('button', { name: new RegExp('^' + word + '(,| |$)') }).click();
export const field = (page: Page, name: string) => page.locator(`[name="${name}"]`);

export async function navigate(page: Page, name: 'Today' | 'Wordbook' | 'Progress') {
  await page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
}

export async function openStudio(page: Page) {
  const response = await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today');
  await page.evaluate(() => document.fonts.ready);
  return response!;
}

export async function localLibrary(page: Page) {
  return page.evaluate(
    () =>
      new Promise<Library | undefined>((resolve, reject) => {
        const request = indexedDB.open('gloss-studio');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const read = db.transaction('library').objectStore('library').get('local');
          read.onsuccess = () => {
            resolve(read.result);
            db.close();
          };
          read.onerror = () => reject(read.error);
        };
      }),
  );
}

export async function fits(page: Page) {
  expect(
    await page.evaluate(() => {
      const elements = [
        document.documentElement,
        ...document.querySelectorAll('dialog[open],.practice-inner'),
      ];
      return elements.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.tagName);
    }),
  ).toEqual([]);
}
