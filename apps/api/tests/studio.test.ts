import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { studioFiles } from '../src/studio.ts';

test('same-origin hosting serves only build files and Studio routes, preserving API responses', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gloss-web-'));
  mkdirSync(join(root, 'assets'));
  mkdirSync(join(root, 'fonts'));
  writeFileSync(join(root, 'index.html'), 'Studio');
  writeFileSync(join(root, 'assets', 'test.js'), 'test');
  writeFileSync(join(root, '.env'), 'hidden');
  const serve = studioFiles(root, fileURLToPath(new URL('../../web/vercel.json', import.meta.url)));
  const server = createServer((req, res) => {
    if (!serve(req, res)) res.end('api');
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const get = (path: string) => fetch('http://127.0.0.1:' + addr.port + path);
    const page = await get('/friends?test');
    assert.equal(await page.text(), 'Studio');
    assert.match(page.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
    assert.equal(await (await get('/v1/health')).text(), 'api');
    assert.equal(await (await get('/assets/test.js')).text(), 'test');
    for (const path of ['/.env', '/server.ts', '/assets/absent.js', '/%2fetc/passwd'])
      assert.equal((await get(path)).status, 404);
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
});
