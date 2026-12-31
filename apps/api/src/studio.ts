import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const types = new Map(
  Object.entries({
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
  }),
);

// Only exact keys from the build manifest are served. No request path reaches the filesystem.
export function studioFiles(root: string, policyFile: string) {
  const headers = JSON.parse(readFileSync(policyFile, 'utf8')).headers[0].headers as {
    key: string;
    value: string;
  }[];
  const files = new Map<string, { body: Buffer; type: string }>();
  for (const dir of ['', 'assets', 'fonts']) {
    const path = join(root, dir);
    for (const file of readdirSync(path, { withFileTypes: true })) {
      const type = types.get(extname(file.name));
      if (!file.isFile() || !type || file.name.startsWith('.')) continue;
      files.set('/' + (dir ? dir + '/' : '') + file.name, {
        body: readFileSync(join(path, file.name)),
        type,
      });
    }
  }
  if (!files.has('/index.html')) throw Error('Build Studio before starting the web service.');
  return (req: IncomingMessage, res: ServerResponse) => {
    const path = req.url?.split('?')[0] ?? '';
    if (!['GET', 'HEAD'].includes(req.method ?? '') || path === '/v1' || path.startsWith('/v1/'))
      return false;
    const route = /^\/(?:wordbook|progress|practice|focus|friends|account|link)?\/?$/.test(path);
    const file = files.get(route ? '/index.html' : path);
    for (const { key, value } of headers) res.setHeader(key, value);
    res.setHeader(
      'Cache-Control',
      file && path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
    if (file) {
      res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.body.length });
      res.end(req.method === 'HEAD' ? undefined : file.body);
    } else {
      res.writeHead(404);
      res.end();
    }
    return true;
  };
}
