import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { preview } from 'vite';
import {
  createSyncKey,
  DEFAULT_LEARNING_STATS,
  SYNC_SCHEMA_VERSION,
  prepareLibraryWrite,
} from '@gloss/core';
import { startFixture } from '../../apps/api/tests/suite.ts';
import { withFirefox } from './browser.mjs';

const base = 'http://127.0.0.1:4396';
function prepare(build) {
  const manifest = JSON.parse(readFileSync(build + '/manifest.json', 'utf8'));
  assert.ok(
    manifest.content_security_policy.extension_pages.includes(base),
    'Run npm run test:account to produce the fixture build first.',
  );
  cpSync(new URL('./account-probe.js', import.meta.url), build + '/account-probe.js');
  const popup = build + '/index.html';
  writeFileSync(
    popup,
    readFileSync(popup, 'utf8').replace(
      '</body>',
      '<script type="module" src="/account-probe.js"></script></body>',
    ),
  );
  appendFileSync(
    build + '/background.js',
    "\nbrowser.runtime.onInstalled.addListener(()=>browser.tabs.create({url:browser.runtime.getURL('index.html')}));\n",
  );
}

async function approve(rpc, cookie) {
  const [name, value] = cookie.split('=');
  await rpc('storage.setCookie', {
    cookie: {
      name,
      value: { type: 'string', value },
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
    },
  });
  const { context } = await rpc('browsingContext.create', { type: 'tab' });
  await rpc('browsingContext.navigate', { context, url: base + '/link', wait: 'complete' });
  const read = async (expression) => {
    const out = await rpc('script.evaluate', {
      target: { context },
      expression,
      awaitPromise: true,
    });
    assert.equal(out.type, 'success');
    return out.result.value;
  };
  for (let i = 0; i < 80; i++) {
    if (
      await read(
        "!!document.querySelector('#gloss-connect') && !!document.querySelector('#gloss-extension-host')",
      )
    )
      break;
    await wait(100);
  }
  const position = await read(`(()=>{
    const button=document.querySelector('#gloss-connect');
    if(!button)return '';
    button.scrollIntoView({block:'center'});
    const r=button.getBoundingClientRect();
    return JSON.stringify({x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)});
  })()`);
  assert.ok(position, 'Approval unavailable');
  await rpc('input.performActions', {
    context,
    actions: [
      {
        type: 'pointer',
        id: 'mouse',
        parameters: { pointerType: 'mouse' },
        actions: [
          { type: 'pointerMove', duration: 0, ...JSON.parse(position) },
          { type: 'pointerDown', button: 0 },
          { type: 'pointerUp', button: 0 },
        ],
      },
    ],
  });
  for (let i = 0; i < 170; i++) {
    const { contexts } = await rpc('browsingContext.getTree');
    const popup = contexts.find((c) => c.url.startsWith('moz-extension:'));
    if (popup) {
      const hash = new URL(popup.url).hash;
      if (hash === '#saved') return new URL(popup.url).hostname;
      if (hash.startsWith('#failed-')) assert.fail('Firefox stopped at ' + hash.slice(8));
    }
    if (await read("document.body.innerText.includes('Couldn’t reach the extension')"))
      assert.fail('Extension approval failed');
    await wait(100);
  }
  assert.fail('Timed out waiting for popup save');
}

export async function firefoxAccounts(store) {
  const fx = await startFixture(store, {
    GLOSS_WEB_ORIGIN: base,
    GLOSS_EXTENSION_ORIGINS: '',
    GLOSS_FIREFOX_APPROVAL: '1',
  });
  let server;
  try {
    server = await preview({
      root: resolve(import.meta.dirname, '../../apps/web'),
      logLevel: 'error',
      preview: { host: '127.0.0.1', port: 4396, strictPort: true, proxy: { '/v1': fx.base } },
    });
    const user = await store.upsertGoogleUser('firefox-user', 'profile@example.test');
    const { key } = await createSyncKey(user.id, 'red oak yellow maple');
    const { patch, envelope } = await prepareLibraryWrite(
      {
        savedWords: [],
        stats: DEFAULT_LEARNING_STATS,
        meta: {
          schemaVersion: SYNC_SCHEMA_VERSION,
          deviceId: 'studio',
          strategy: 'lww',
          lastModifiedAt: Date.now(),
        },
      },
      key,
      1,
    );
    await store.putLibrary(user.id, 0, JSON.stringify(envelope), patch);
    const installations = new Set();
    for (const iteration of [1, 2]) {
      const cookie = await fx.signIn(user.googleSub, user.email);
      await withFirefox(prepare, async (rpc) => {
        const id = await approve(rpc, cookie);
        installations.add(id);
        for (let i = 0; i < 50; i++) {
          if ((await store.getLibraryVersion(user.id)) === iteration + 1) return;
          await wait(100);
        }
        assert.fail('No saved change');
      });
    }
    assert.equal(installations.size, 2);
    assert.deepEqual([...fx.config.allowedOrigins], [base]);
  } catch (error) {
    console.error(fx.failures.map((f) => [f.route, f.status]));
    throw error;
  } finally {
    await server?.close();
    await fx.close();
  }
}
