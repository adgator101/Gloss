import { cpSync, appendFileSync, writeFileSync, readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { withFirefox } from './browser.mjs';
await withFirefox(
  (build) => {
    // Firefox restricts automation of privileged pages. Install test scripts in a
    // temporary copy and observe their result through the tab URL. The original
    // build, normal profiles, browser protections and add-on permissions stay intact.
    for (const file of ['/index.html', '/studio/index.html']) {
      writeFileSync(
        build + file,
        readFileSync(build + file, 'utf8').replace(
          '</body>',
          '<script type="module" src="/probe.js"></script></body>',
        ),
      );
    }
    cpSync(new URL('./probe.js', import.meta.url), build + '/probe.js');
    cpSync(new URL('./drive.js', import.meta.url), build + '/drive.js');
    appendFileSync(build + '/background.js', "\nimport './drive.js';\n");
  },
  async (rpc) => {
    let passed = false;
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      const tree = await rpc('browsingContext.getTree');
      for (const { url } of tree.contexts) {
        if (!url.startsWith('moz-extension:')) continue;
        const { pathname, hash } = new URL(url);
        if (hash.startsWith('#failed-')) throw new Error(pathname + ' failed at ' + hash.slice(8));
        if (pathname === '/studio/index.html' && hash === '#passed') passed = true;
      }
      if (passed) break;
      await wait(150);
    }
    assert.ok(passed, 'Firefox extension test timed out');
    console.log('Passed popup, app, encrypted history, Drive migration, automatic sync and lock');
  },
);
