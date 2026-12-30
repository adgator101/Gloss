import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { preview } from 'vite';
import { startFixture } from '../apps/api/tests/suite.ts';
import type { ApiStore } from '../apps/api/src/store.ts';

const root = fileURLToPath(new URL('../apps/web', import.meta.url));
export const base = 'http://127.0.0.1:4396';
export const phrase = 'river snowy woods summer noon';
export function click(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true }).click();
}
export async function createWordbook(page: Page) {
  await page.getByLabel('Passphrase', { exact: true }).fill(phrase);
  await page.getByLabel('Confirm passphrase').fill(phrase);
  await click(page, 'Create recovery key');
  await page.getByRole('checkbox').check();
  await click(page, 'Create wordbook');
}
export async function unlock(page: Page) {
  await page.getByLabel('Passphrase', { exact: true }).fill(phrase);
  await click(page, 'Unlock');
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toBeVisible();
}

export async function testStudio(
  store: ApiStore,
  cleanup: Array<() => Promise<unknown>>,
  subject: string,
  origin?: string,
) {
  const fx = await startFixture(store, {
    GLOSS_WEB_ORIGIN: base,
    ...(origin ? { GLOSS_EXTENSION_ORIGINS: origin } : {}),
  });
  fx.config.apiOrigin = base;
  cleanup.push(fx.close);
  const server = await preview({
    root,
    logLevel: 'error',
    preview: { host: '127.0.0.1', port: 4396, strictPort: true, proxy: { '/v1': fx.base } },
  });
  cleanup.push(() => server.close());
  const errors: string[] = [];
  const login = async (page: Page, sub = subject, path = '', email = 'learner@example.com') => {
    page.setDefaultTimeout(7500);
    page.on('pageerror', (err) => errors.push(err.message));
    await page.route('https://accounts.google.com/**', (route) => {
      const args = new URL(route.request().url()).searchParams;
      expect(args.get('redirect_uri')).toBe(base + '/v1/auth/google/callback');
      fx.oauthForBrowser(args.get('nonce')!, sub, email);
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
  return { login, errors };
}
