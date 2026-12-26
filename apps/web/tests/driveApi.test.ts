import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPair, SignJWT } from 'jose';
import { createSyncKey, sealSyncPayload } from '@gloss/core';
import { handleDrive } from '../server/driveApi.ts';

const origin = 'https://studio.example';
const env = {
  GLOSS_ORIGIN: origin,
  GOOGLE_CLIENT_ID: 'test-client',
  GOOGLE_CLIENT_SECRET: randomBytes(16).toString('base64url'),
  GLOSS_SESSION_KEY: randomBytes(32).toString('base64url'),
};
const { publicKey, privateKey } = await generateKeyPair('RS256');
const scope = 'https://www.googleapis.com/auth/drive.appdata';

async function request(
  op: string,
  opts: {
    cookie?: string;
    origin?: string;
    body?: unknown;
    query?: string;
    configured?: boolean;
  } = {},
) {
  const headers: Record<string, string | string[]> = {};
  const req = {
    url: '/api/drive?' + (opts.query ?? 'op=' + op),
    method: opts.query ? 'GET' : 'POST',
    headers: {
      origin: opts.origin ?? origin,
      'content-type': 'application/json',
      cookie: opts.cookie,
    },
    body: opts.body ?? {},
  } as IncomingMessage;
  let status = 0;
  let json: Record<string, unknown> = {};
  const res = {
    setHeader(name: string, value: string | string[]) {
      headers[name] = value;
    },
    writeHead(code: number, values: Record<string, string>) {
      status = code;
      Object.assign(headers, values);
    },
    end(content?: string) {
      if (content) json = JSON.parse(content);
    },
  } as unknown as ServerResponse;
  await handleDrive(req, res, opts.configured === false ? {} : env, async () => publicKey);
  const cookies = [headers['Set-Cookie'] ?? ''].flat();
  return { headers, cookies, status, json };
}
async function start() {
  const response = await request('login');
  assert.equal(response.status, 200);
  const url = new URL(String(response.json.url));
  assert.equal(url.origin, 'https://accounts.google.com');
  const params = url.searchParams;
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.get('redirect_uri'), origin + '/api/drive');
  assert.equal(params.get('access_type'), 'online');
  assert.match(
    response.cookies[0],
    /^__Host-gloss-login=.+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/,
  );
  const cookie = response.cookies[0].split(';')[0];
  return { params, cookie, query: 'code=one-use&state=' + params.get('state') };
}
async function token(nonce: string, aud = env.GOOGLE_CLIENT_ID, grants = scope) {
  const id_token = await new SignJWT({ nonce, email: 'user@example.org', email_verified: true })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .setIssuer('https://accounts.google.com')
    .setSubject('test-subject')
    .setAudience(aud)
    .sign(privateKey);
  return Response.json({
    id_token,
    access_token: 'test-bearer',
    scope: grants,
    token_type: 'Bearer',
    expires_in: 3600,
  });
}

test('web API is optional, same-origin and requires a valid session for file access', async () => {
  assert.deepEqual((await request('status', { configured: false })).json, { configured: false });
  assert.equal((await request('login', { configured: false })).status, 503);
  assert.equal((await request('login', { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await request('read')).status, 401);
  assert.equal((await request('write', { cookie: '__Host-gloss-session=forged' })).status, 401);
});

test('callback requires a matching browser login and state before token exchange', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected exchange');
  });
  const { cookie, query } = await start();
  for (const options of [
    { query },
    { cookie, query: query + 'changed' },
    { cookie, query: 'error=denied' },
  ]) {
    const res = await request('', options);
    assert.equal(res.status, 303);
    assert.equal(res.headers.Location, '/#sync-error');
    assert.equal(res.cookies.length, 1);
    assert.match(res.cookies[0], /Max-Age=0/);
  }
  assert.equal(fetchMock.mock.calls.length, 0);
});

test('Google identity and scope checks reject incorrect nonce, audience or missing Drive consent', async (t) => {
  const { params, cookie, query } = await start();
  const nonce = params.get('nonce')!;
  const replies = [
    await token('bad-nonce'),
    await token(nonce, 'another client'),
    await token(nonce, env.GOOGLE_CLIENT_ID, 'openid email'),
  ];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  for (let i = 0; i < 3; i++) {
    const res = await request('', { cookie, query });
    assert.equal(res.headers.Location, '/#sync-error');
    assert.equal(res.cookies.length, 1);
  }
  assert.equal(replies.length, 0);
});

test('PKCE callback sets a short encrypted cookie, keeps credentials server-side and revokes on sign-out', async (t) => {
  const flow = await start();
  let verifier = '',
    revoked = '',
    uploads = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const data = init.body as URLSearchParams;
    if (url.endsWith('/token')) {
      verifier = data.get('code_verifier')!;
      if (data.get('client_secret') !== env.GOOGLE_CLIENT_SECRET)
        throw new Error('Incorrect client');
      return token(flow.params.get('nonce')!);
    }
    if (url.endsWith('/revoke')) {
      revoked = data.get('token')!;
      return new Response();
    }
    if (init.method === 'POST' || init.method === 'PATCH') uploads++;
    return Response.json({ files: [{ id: 'legacy', version: '5' }] });
  });
  const res = await request('', flow);
  assert.equal(res.headers.Location, '/#sync');
  assert.equal(
    createHash('sha256').update(verifier).digest('base64url'),
    flow.params.get('code_challenge'),
  );
  assert.match(
    res.cookies[1],
    /^__Host-gloss-session=.+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=3300$/,
  );
  assert.ok(!JSON.stringify(res).includes('test-bearer'));
  const cookie = res.cookies[1].split(';')[0];
  const state = await request('status', { cookie });
  assert.equal(state.headers['Cache-Control'], 'no-store');
  assert.deepEqual(state.json, {
    configured: true,
    user: { id: 'test-subject', email: 'user@example.org' },
  });
  const read = await request('read', { cookie });
  assert.deepEqual(read.json, {
    ownerId: 'test-subject',
    snapshot: { version: 'legacy:5', format: 'legacy' },
  });
  assert.equal(
    (await request('write', { cookie, body: { version: 'new', content: '{"savedWords":[]}' } }))
      .status,
    400,
  );
  assert.equal(
    (await request('write', { cookie, body: { version: 'new', content: '', mode: 'legacy' } }))
      .status,
    400,
  );
  assert.equal(uploads, 0);
  const logout = await request('logout', { cookie });
  assert.equal(revoked, 'test-bearer');
  assert.match(logout.cookies[0], /^__Host-gloss-session=; .*Max-Age=0/);
});

test('hosted Studio can create and read an encrypted file for the session owner only', async (t) => {
  const flow = await start();
  const ownerId = 'test-subject';
  const { key } = await createSyncKey(ownerId, 'test account phrase');
  const content = await sealSyncPayload(
    {
      meta: { schemaVersion: 1, deviceId: 'private-device', strategy: 'lww', lastModifiedAt: 40 },
      savedWords: [
        {
          word: 'verdant',
          definition: 'green',
          partOfSpeech: 'adjective',
          phonetic: null,
          savedAt: 40,
        },
      ],
    },
    key,
  );
  let upload = '';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/token')) return token(flow.params.get('nonce')!);
    if (url.includes('/upload/')) {
      upload = String(init.body);
      return Response.json({ id: 'stored', version: '1' });
    }
    if (url.includes('alt=media')) return new Response(content);
    return Response.json({
      files: upload ? [{ id: 'stored', version: '1', appProperties: { glossVault: '1' } }] : [],
    });
  });
  const cookie = (await request('', flow)).cookies[1].split(';')[0];
  const invalid = await request('write', {
    cookie,
    body: { version: 'new', content: content.replace(ownerId, 'other') },
  });
  assert.equal(invalid.status, 400);
  assert.equal(upload, '');
  const created = await request('write', { cookie, body: { version: 'new', content } });
  assert.deepEqual(created.json, { version: 'stored:1' });
  assert.match(upload, /"parents":\["appDataFolder"\]/);
  assert.match(upload, /"glossVault":"1"/);
  assert.ok(upload.includes(content));
  assert.doesNotMatch(upload, /private-device|verdant|test-bearer/);
  const read = await request('read', { cookie });
  assert.deepEqual(read.json, {
    ownerId,
    snapshot: { version: 'stored:1', format: 'encrypted', content },
  });
  assert.equal((await request('write', { cookie, body: { version: 'new', content } })).status, 409);
});
