import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { test, type TestContext } from 'node:test';
import { randomBytes } from 'node:crypto';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { demoDashboard } from '../apps/api/src/support/demo.ts';
import { dashboard } from '../apps/api/src/support/http.ts';

async function open(t: TestContext, server: Server, secret = '') {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert(address && typeof address === 'object');
  const browser = await chromium.launch({ channel: 'chromium', chromiumSandbox: !process.env.CI });
  t.after(() => browser.close());
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(4000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(() => {
    assert.deepEqual(errors, []);
  });
  await page.goto('http://127.0.0.1:' + address.port + '/#' + secret);
  return page;
}

test('sample operations work on narrow screens, confirm changes and clear stale results', async (t) => {
  const page = await open(t, demoDashboard());
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click();
  await page.getByText('Database reachable').waitFor();
  assert.equal(await page.locator('#chart svg').count(), 60);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  assert.deepEqual(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    [],
  );
  await click('Sessions');
  await click('Find sessions');
  await page.getByText('Active sessions (3)').waitFor();
  await click('Revoke all');
  await click('Cancel');
  await click('Revoke');
  await click('Revoke access');
  await page.getByText(/Revoked 1 /).waitFor();
  await click('Find sessions');
  await page.getByText('Active sessions (2)').waitFor();
  await page.locator('#case').fill('CASE-62');
  assert.equal(await page.locator('#devices article').count(), 0);
  await click('Find sessions');
  await click('Revoke all');
  await click('Revoke access');
  await page.getByText(/Revoked 2 /).waitFor();
  await click('Find sessions');
  await page.getByText(/No active sessions/).waitFor();
  await click('Error lookup');
  await click('Look up error');
  await page.getByText('/v1/library').waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator('#reference').fill('0'.repeat(20));
  await click('Look up error');
  await page.getByText(/No recent report/).waitFor();
});
test('live UI strips launch keys, requests only after case entry and never retries a failed revoke', async (t) => {
  const secret = randomBytes(32).toString('hex');
  const owner = crypto.randomUUID();
  let revocations = 0;
  const page = await open(
    t,
    dashboard(
      async (ticket, input) => {
        assert.equal(ticket, 'CASE-18');
        const command = input as { action: string; owner: string };
        assert.equal(command.owner, owner);
        if (command.action === 'sessions')
          return [
            {
              id: crypto.randomUUID(),
              kind: 'web',
              created_at: new Date(),
              expires_at: new Date(),
            },
          ];
        if (command.action === 'revoke') revocations++;
        throw Error('private');
      },
      { demo: false, secret, expires: Date.now() + 60000 },
    ),
    secret,
  );
  assert(!page.url().includes(secret));
  await page.getByText('Sessions', { exact: true }).click();
  await page.locator('#case').fill('CASE-18');
  await page.locator('#owner').fill(owner);
  await page.getByText('Find sessions').click();
  await page.getByText('Revoke', { exact: true }).click();
  await page.getByText('Revoke access', { exact: true }).click();
  await page.getByText(/Could not confirm/).waitFor();
  assert.equal(revocations, 1);
  assert.equal(await page.locator('#devices article').count(), 0);
  await page.reload();
  await page.getByText('Session ended').waitFor();
});

test('local console opens real-data mode with an audit case and no Sentry access', async (t) => {
  const secret = randomBytes(32).toString('hex');
  const page = await open(
    t,
    dashboard(
      async (ticket, input) => {
        assert.match(ticket, /^CASE-[0-9]{1,12}$/);
        assert.deepEqual(input, { action: 'health' });
        return { minutes: [], estimates: [], asOf: new Date() };
      },
      { demo: false, local: true, secret, expires: Date.now() + 60000 },
    ),
    secret,
  );
  await page.getByText('Database reachable').waitFor();
  await page.getByText(/Local database/).waitFor();
  assert.equal(await page.getByText('Error lookup', { exact: true }).count(), 0);
});
