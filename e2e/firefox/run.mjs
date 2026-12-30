import { spawn } from 'node:child_process';
import { cpSync, appendFileSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const profile = mkdtempSync(resolve(tmpdir(), 'gloss-fx-'));
try {
  await run();
} finally {
  rmSync(profile, { recursive: true, force: true });
}

async function run() {
  const build = profile + '/addon';
  cpSync(resolve('apps/extension/dist-firefox'), build, { recursive: true });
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
  cpSync('e2e/firefox/probe.js', build + '/probe.js');
  cpSync('e2e/firefox/drive.js', build + '/drive.js');
  appendFileSync(build + '/background.js', "\nimport './drive.js';\n");
  const id = JSON.parse(readFileSync(build + '/manifest.json', 'utf8')).browser_specific_settings
    .gecko.id;
  const firefox = spawn(
    'firefox',
    ['-headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0'],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let socket;
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Firefox startup timeout')), 12000);
      firefox.stderr.on('data', (data) => {
        const found = /WebDriver BiDi listening on (ws:\/\/127.0.0.1:\d+)/.exec(data.toString());
        if (found) {
          clearTimeout(timer);
          resolve(found[1]);
        }
      });
      firefox.once('exit', () => {
        clearTimeout(timer);
        reject(new Error('Firefox exited'));
      });
      firefox.once('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    socket = new WebSocket(url + '/session');
    let next = 0;
    const commands = new Map();
    socket.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (commands.has(m.id)) commands.get(m.id)(m);
    };
    await once(socket, 'open');
    const rpc = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++next;
        const timer = setTimeout(() => reject(new Error('timeout ' + method)), 7000);
        commands.set(id, (m) => {
          clearTimeout(timer);
          commands.delete(id);
          if (m.type === 'error') reject(new Error(method + ' ' + m.message));
          else resolve(m.result);
        });
        socket.send(JSON.stringify({ id, method, params }));
      });
    const session = await rpc('session.new', { capabilities: {} });
    console.log('Firefox', session.capabilities.browserVersion);
    const installed = await rpc('webExtension.install', {
      extensionData: { type: 'path', path: build },
    });
    assert.equal(installed.extension, id);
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
    console.log(
      'Passed popup, Studio, encrypted history, Drive migration, automatic sync and lock',
    );
    await rpc('session.end');
  } finally {
    socket?.close();
    if (firefox.exitCode === null && firefox.pid) {
      const exited = once(firefox, 'exit');
      firefox.kill('SIGTERM');
      await exited;
    }
  }
}
