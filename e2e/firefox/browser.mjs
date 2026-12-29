import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

export async function withFirefox(prepare, run) {
  const profile = mkdtempSync(resolve(tmpdir(), 'gloss-fx-'));
  try {
    const build = profile + '/addon';
    cpSync(resolve(import.meta.dirname, '../../apps/extension/dist-firefox'), build, {
      recursive: true,
    });
    prepare(build);
    await launch(profile, build, run);
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
async function launch(profile, build, run) {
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
    await run(rpc);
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
