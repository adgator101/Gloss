import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { readFileSync } from 'node:fs';
import * as z from 'zod/mini';

type Runner = (ticket: string, input: unknown) => Promise<unknown>;
type Mode = { demo: true } | { demo: false; secret: string; expires: number; local?: boolean };
const envelope = z.strictObject({ ticket: z.string(), input: z.unknown() });
const asset = (path: string) => readFileSync(new URL('../../../../' + path, import.meta.url));

async function body(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 1024) throw Error();
    chunks.push(chunk);
  }
  return envelope.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

export function dashboard(run: Runner, mode: Mode) {
  if (!mode.demo && !/^[a-f0-9]{64}$/.test(mode.secret)) throw Error();
  const launchUntil = Date.now() + 60000;
  let session: string | undefined;
  const html = asset('ops/dashboard/index.html')
    .toString()
    .replace('__MODE__', mode.demo ? 'sample' : mode.local ? 'local' : 'live')
    .replace('__EXPIRY__', mode.demo ? '' : String(mode.expires));
  const assets = new Map<string, [string, Buffer | string]>([
    ['/', ['text/html; charset=utf-8', html]],
    ['/ui.mjs', ['text/javascript', asset('ops/dashboard/ui.mjs')]],
    ['/overview.mjs', ['text/javascript', asset('ops/dashboard/overview.mjs')]],
    ['/app.mjs', ['text/javascript', asset('ops/dashboard/app.mjs')]],
    ['/style.css', ['text/css', asset('ops/dashboard/style.css')]],
    ['/icon.png', ['image/png', asset('apps/extension/public/icons/icon-48.png')]],
    [
      '/figtree.woff2',
      ['font/woff2', asset('apps/web/public/fonts/figtree-latin-wght-normal.woff2')],
    ],
  ]);
  return createServer({ requestTimeout: 10000 }, async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    const reject = (code: number) => res.writeHead(code).end();
    if (req.headers.host !== host) return reject(403);
    const file = assets.get(req.url ?? '');
    if (req.method === 'GET' && file)
      return res.writeHead(200, { 'Content-Type': file[0] }).end(file[1]);
    if (req.method !== 'POST' || (req.url !== '/run' && req.url !== '/launch')) return reject(404);
    if (
      req.headers.origin !== 'http://' + host ||
      req.headers['content-type'] !== 'application/json'
    )
      return reject(403);
    if (req.url === '/launch') {
      if (
        mode.demo ||
        session ||
        Date.now() >= Math.min(launchUntil, mode.expires) ||
        req.headers.authorization !== 'Bearer ' + mode.secret
      )
        return reject(403);
      session = randomBytes(32).toString('hex');
      return res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ session }));
    }
    if (
      !mode.demo &&
      (!session || Date.now() >= mode.expires || req.headers.authorization !== 'Bearer ' + session)
    )
      return reject(403);
    const request = await body(req).catch(() => null);
    if (!request) return reject(400);
    try {
      const result = await run(request.ticket, request.input);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      reject(
        message === 'Staff authorization denied.'
          ? 403
          : message === 'Operation rate limited.'
            ? 429
            : 503,
      );
    }
  });
}
