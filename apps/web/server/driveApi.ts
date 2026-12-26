import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRemoteJWKSet, EncryptJWT, jwtDecrypt, jwtVerify, type JWTVerifyGetKey } from 'jose';
import * as z from 'zod/mini';
import { DriveError, readDrive, writeDrive } from '@gloss/core/drive';

const tokenUrl = 'https://oauth2.googleapis.com/token';
const revokeUrl = 'https://oauth2.googleapis.com/revoke';
const driveScope = 'https://www.googleapis.com/auth/drive.appdata';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const FLOW = '__Host-gloss-login';
const SESSION = '__Host-gloss-session';
const bodyLimit = 4_000_000;
const tokenSchema = z.object({
  access_token: z.string().check(z.minLength(1)),
  expires_in: z.int().check(z.positive()),
  id_token: z.string(),
  scope: z.string(),
  token_type: z.literal('Bearer'),
});
const flowSchema = z.object({ state: z.string(), nonce: z.string(), verifier: z.string() });
const sessionSchema = z.object({ ownerId: z.string(), email: z.string(), token: z.string() });
const writeSchema = z.strictObject({
  version: z.string().check(z.maxLength(256)),
  content: z.string(),
});
type Config = { origin: string; clientId: string; clientSecret: string; key: Uint8Array };

function config(env: Record<string, string | undefined>): Config | null {
  const {
    GLOSS_ORIGIN: origin,
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    GLOSS_SESSION_KEY: secret,
  } = env;
  if (!origin || !clientId || !clientSecret || !secret) return null;
  const key = Buffer.from(secret, 'base64url');
  const url = new URL(origin);
  if (
    key.length !== 32 ||
    url.origin !== origin ||
    (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
  )
    return null;
  return { origin, clientId, clientSecret, key };
}

function cookie(name: string, value: string, seconds: number) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
}
async function seal(cfg: Config, name: string, claims: Record<string, string>, ttl: number) {
  const value = await new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setAudience(cfg.origin)
    .setIssuer(name)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttl)
    .encrypt(cfg.key);
  return cookie(name, value, ttl);
}
async function unseal(cfg: Config, req: IncomingMessage, name: string) {
  const raw = req.headers.cookie
    ?.split(/;\s*/)
    .find((part) => part.startsWith(name + '='))
    ?.slice(name.length + 1);
  if (!raw) return null;
  try {
    return (
      await jwtDecrypt(raw, cfg.key, {
        issuer: name,
        audience: cfg.origin,
        keyManagementAlgorithms: ['dir'],
        contentEncryptionAlgorithms: ['A256GCM'],
        requiredClaims: ['exp'],
      })
    ).payload;
  } catch {
    return null;
  }
}
const randomId = () => randomBytes(32).toString('base64url');

async function callback(cfg: Config, req: IncomingMessage, url: URL, verifyKey: JWTVerifyGetKey) {
  const flow = flowSchema.safeParse(await unseal(cfg, req, FLOW)).data;
  const code = url.searchParams.get('code');
  if (!flow || !code || flow.state !== url.searchParams.get('state'))
    throw new Error('Invalid login.');
  const response = await fetch(tokenUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
      grant_type: 'authorization_code',
      code_verifier: flow.verifier,
      redirect_uri: cfg.origin + '/api/drive',
    }),
  });
  if (!response.ok) throw new Error('Token exchange failed.');
  const token = tokenSchema.parse(await response.json());
  if (!token.scope.split(' ').includes(driveScope)) throw new Error('Missing Drive consent.');
  const { payload } = await jwtVerify(token.id_token, verifyKey, {
    issuer: ['accounts.google.com', 'https://accounts.google.com'],
    audience: cfg.clientId,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
  });
  if (
    !payload.sub ||
    payload.nonce !== flow.nonce ||
    (payload.azp && payload.azp !== cfg.clientId) ||
    typeof payload.email !== 'string' ||
    payload.email_verified !== true
  )
    throw new Error('Identity check failed.');
  const ttl = Math.min(token.expires_in - 30, 3300);
  if (ttl <= 0) throw new Error('Token expired.');
  return seal(
    cfg,
    SESSION,
    { ownerId: payload.sub, email: payload.email, token: token.access_token },
    ttl,
  );
}

class PayloadTooLargeError extends Error {}

async function body(req: IncomingMessage) {
  const headerLength = req.headers['content-length'];
  if (headerLength !== undefined) {
    const parsed = Number(headerLength);
    if (!Number.isInteger(parsed) || parsed < 0) throw new Error('Invalid content length.');
    if (parsed > bodyLimit) throw new PayloadTooLargeError('File too large.');
  }
  // Vercel may already have parsed the request. Vite supplies the raw stream.
  if ('body' in req && req.body !== undefined) {
    if (Buffer.byteLength(JSON.stringify(req.body)) > bodyLimit)
      throw new PayloadTooLargeError('File too large.');
    return req.body;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > bodyLimit) throw new PayloadTooLargeError('File too large.');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const calls = new Map<string, { count: number; until: number }>();
const MAX_RATE_ENTRIES = 5000;
function withinLimit(id: string) {
  const now = Date.now();
  const previous = calls.get(id);
  if (previous && previous.until > now) {
    calls.delete(id);
    calls.set(id, previous);
    return ++previous.count <= 60;
  }
  for (const [key, entry] of calls) if (entry.until <= now) calls.delete(key);
  // Bounded LRU eviction avoids locking out legitimate users under cardinality spikes.
  while (calls.size >= MAX_RATE_ENTRIES) {
    const oldest = calls.keys().next().value;
    if (oldest === undefined) break;
    calls.delete(oldest);
  }
  calls.set(id, { count: 1, until: now + 60_000 });
  return true;
}

export async function handleDrive(
  req: IncomingMessage,
  res: ServerResponse,
  env: Record<string, string | undefined>,
  verifyKey: JWTVerifyGetKey = keys,
) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const send = (status: number, result: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
  };
  try {
    const cfg = config(env);
    const url = new URL(req.url ?? '/', 'https://localhost');
    const op = url.searchParams.get('op');
    if (!cfg) return send(op === 'status' ? 200 : 503, { configured: false });
    if (req.method === 'GET' && !op) {
      let location = '/#sync-error';
      const cookies = [cookie(FLOW, '', 0)];
      try {
        cookies.push(await callback(cfg, req, url, verifyKey));
        location = '/#sync';
      } catch {
        /* Never reflect credentials or provider diagnostics. */
      }
      res.writeHead(303, { 'Set-Cookie': cookies, Location: location });
      res.end();
      return;
    }
    if (
      req.method !== 'POST' ||
      req.headers.origin !== cfg.origin ||
      req.headers['content-type'] !== 'application/json'
    ) {
      return send(403, { error: 'Request origin or method denied.' });
    }
    const session = sessionSchema.safeParse(await unseal(cfg, req, SESSION)).data;
    if (op === 'status')
      return send(200, {
        configured: true,
        user: session ? { id: session.ownerId, email: session.email } : null,
      });
    if (op === 'login') {
      const flow = { state: randomId(), nonce: randomId(), verifier: randomId() };
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: cfg.clientId,
        redirect_uri: cfg.origin + '/api/drive',
        scope: 'openid email ' + driveScope,
        access_type: 'online',
        state: flow.state,
        nonce: flow.nonce,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
      });
      res.setHeader('Set-Cookie', await seal(cfg, FLOW, flow, 600));
      return send(200, { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params });
    }
    if (op === 'logout') {
      res.setHeader('Set-Cookie', [cookie(SESSION, '', 0), cookie(FLOW, '', 0)]);
      if (session) {
        const revoked = await fetch(revokeUrl, {
          method: 'POST',
          body: new URLSearchParams({ token: session.token }),
          signal: AbortSignal.timeout(10_000),
          redirect: 'error',
        }).catch(() => null);
        if (!revoked?.ok)
          return send(502, { error: 'Signed out locally. Google could not confirm revocation.' });
      }
      return send(200, { ok: true });
    }
    if (!session) return send(401, { error: 'Sign in again to sync.' });
    const { ownerId, token } = session;
    if (!withinLimit(ownerId)) return send(429, { error: 'Wait a minute before syncing again.' });
    if (op === 'read') {
      const snapshot = await readDrive(token, ownerId);
      return send(200, { ownerId, snapshot });
    }
    if (op === 'write') {
      const input = writeSchema.safeParse(await body(req));
      if (!input.success) return send(400, { error: 'Invalid Drive update.' });
      const { version, content } = input.data;
      // Only account-bound encrypted envelopes are accepted on this endpoint.
      const written = await writeDrive(token, ownerId, version, content);
      return send(200, { version: written.id + ':' + written.version });
    }
    return send(404, { error: 'Unknown operation.' });
  } catch (error) {
    if (error instanceof PayloadTooLargeError)
      return send(413, { error: 'Payload exceeds the 4 MB hosted Drive limit.' });
    if (error instanceof DriveError)
      return send(error.code === 'unauthenticated' ? 401 : 409, { error: error.message });
    return send(400, { error: 'Could not process the Drive request. No local data was removed.' });
  }
}
