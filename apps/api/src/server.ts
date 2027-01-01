import {
  installationHash,
  installationRequest,
  pairingHash,
  pairRequest,
  redeemRequest,
  sessionHash,
  sha256,
  supportsInstallation,
} from './extensionAccess.ts';
import { socialAction, socialList } from '@gloss/core/social';
import { referenceHeader } from '@gloss/core/errors';
import { requestTrace, type FailureTrace } from './trace.ts';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRemoteJWKSet, EncryptJWT, jwtDecrypt, jwtVerify, type JWTVerifyGetKey } from 'jose';
import * as z from 'zod/mini';
import { isLookupCandidate, sanitizeWord } from '@gloss/core/dictionary';
import { libraryRecord, libraryPatch, oversizedLibraryPatch } from '@gloss/core/libraryRecords';
import { issueLibraryKey, openLibraryKey } from './libraryKeys.ts';
import { LibraryConflict, type LibraryWrite } from './libraryStore.ts';
import type { ApiConfig } from './config.ts';
import { AccountLimitError, RECORD_PAGE_SIZE } from './store.ts';
import type { ApiStore, RecordType, UserRow, SessionRow } from './store.ts';
import {
  isPublicWord,
  lookupLexicalRelations,
  lookupWordCached,
} from './services/dictionaryProxy.ts';
import {
  enrichWordPhraseology,
  evaluateSentence,
  sentenceEvalInputSchema,
} from './services/aiCoach.ts';
import {
  MAX_AUDIO_BYTES,
  assessPronunciationEphemeral,
  speechAssessRequestSchema,
} from './services/speechCoach.ts';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DEFAULT_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const FLOW_COOKIE = '__Host-gloss-api-login';
const SESSION_COOKIE = '__Host-gloss-api-session';
const JSON_BODY_LIMIT = 512 * 1024;
const SPEECH_BODY_LIMIT = Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 64 * 1024;

const flowSchema = z.object({ state: z.string(), nonce: z.string(), verifier: z.string() });
const tokenResponseSchema = z.object({
  access_token: z.string().check(z.minLength(1)),
  id_token: z.string().check(z.minLength(1)),
  token_type: z.literal('Bearer'),
});
const wrappedKeySchema = z.strictObject({
  iv: z.string().check(z.length(16)),
  ciphertext: z.string().check(z.length(64)),
});
const vaultPutSchema = z.strictObject({
  expectedVersion: z.optional(z.int().check(z.nonnegative())),
  schemaVersion: z.literal(1),
  cipher: z.literal('AES-256-GCM'),
  kdfParams: z.strictObject({
    name: z.literal('PBKDF2-SHA256'),
    iterations: z.literal(600_000),
    salt: z.string().check(z.length(24)),
  }),
  passphraseWrap: wrappedKeySchema,
  recoveryWrap: wrappedKeySchema,
});
const recordTypeSchema = z.enum(['word', 'practice', 'stats', 'deck', 'settings']);
const recordPutSchema = z.strictObject({
  recordType: recordTypeSchema,
  expectedVersion: z.int().check(z.nonnegative()),
  iv: z.string().check(z.length(16)),
  ciphertext: z.string().check(z.minLength(24), z.maxLength(256_000)),
  deleted: z.boolean(),
  updatedAtMs: z.int().check(z.nonnegative(), z.maximum(8_640_000_000_000_000)),
});
const deviceAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('revoke'), id: z.uuid(), owner: z.uuid() }),
  z.strictObject({ action: z.literal('all'), owner: z.uuid() }),
  z.strictObject({ action: z.literal('delete'), owner: z.uuid(), confirm: z.literal('DELETE') }),
]);
const socialWrite = z.strictObject({ owner: z.uuid(), change: socialAction });
const fullWrite = z.strictObject({
  expectedVersion: z.int().check(z.nonnegative()),
  patch: z.optional(libraryPatch),
  rotate: z.optional(z.literal(true)),
  envelope: z.strictObject({
    format: z.enum(['gloss-sync-vault', 'gloss-library']),
    ownerId: z.uuid(),
    schemaVersion: z.literal(1),
    cipher: z.literal('AES-256-GCM'),
    kdf: vaultPutSchema.shape.kdfParams,
    passphraseWrap: wrappedKeySchema,
    recoveryWrap: wrappedKeySchema,
    payload: z.strictObject({
      iv: z.string().check(z.length(16)),
      ciphertext: z.string().check(z.minLength(24), z.regex(/^[a-zA-Z0-9+/]+={0,2}$/)),
    }),
  }),
});
const encryptedIndex = z.strictObject({
  iv: libraryRecord.shape.iv,
  ciphertext: libraryRecord.shape.ciphertext.check(z.minLength(64), z.maxLength(65536)),
});
const libraryPutSchema = z.union([
  z.strictObject({
    expectedVersion: z.int().check(z.positive()),
    ownerId: z.uuid(),
    index: encryptedIndex,
    patch: libraryPatch,
  }),
  z.strictObject({
    expectedVersion: z.int().check(z.nonnegative()),
    patch: libraryPatch,
    rotate: z.optional(z.literal(true)),
    envelope: z.strictObject({
      format: z.literal('gloss-library'),
      schemaVersion: z.literal(2),
      ownerId: z.uuid(),
      cipher: z.literal('AES-256-GCM'),
      managedKey: z.string().check(z.minLength(100), z.maxLength(2048)),
      payload: encryptedIndex,
    }),
  }),
  fullWrite,
]);
const enrichInputSchema = z.strictObject({
  word: z.string().check(z.minLength(1), z.maxLength(60)),
  definition: z.optional(z.string().check(z.minLength(1), z.maxLength(400))),
});

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const diagnostic = z.strictObject({
  surface: z.enum(['studio', 'worker', 'extension']),
  kind: z.enum(['error', 'rejection']),
});
export interface ApiDeps {
  clientFailure?: (reference: string, failure: z.infer<typeof diagnostic>) => void;
  release?: string;
  report?: (event: FailureTrace) => void;
  fetchFn?: typeof fetch;
  verifyKey?: JWTVerifyGetKey;
  now?: () => number;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

function makeCookie(name: string, value: string, maxAge: number, allowInsecureLocal: boolean) {
  const finalName = allowInsecureLocal ? name.replace(/^__Host-/, '') : name;
  const secure = allowInsecureLocal ? '' : '; Secure';
  return `${finalName}=${value}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${maxAge}`;
}

function readCookie(req: IncomingMessage, name: string, allowInsecureLocal: boolean) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[allowInsecureLocal ? name.replace(/^__Host-/, '') : name];
}

function todayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function clientIp(req: IncomingMessage): string {
  // No trusted proxy chain is configured. Forwarding headers are client input.
  return req.socket.remoteAddress ?? 'unknown';
}

async function readJsonBody(req: IncomingMessage, limit: number): Promise<unknown> {
  const contentType = req.headers['content-type'] ?? '';
  if (contentType.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'Content-Type must be application/json.');
  }
  const contentLength = req.headers['content-length'];
  if (contentLength !== undefined) {
    const parsed = Number(contentLength);
    if (!Number.isInteger(parsed) || parsed < 0)
      throw new HttpError(400, 'Invalid content length.');
    if (parsed > limit) throw new HttpError(413, 'Request payload is too large.');
  }
  const chunks: Buffer[] = [];
  let total = 0;
  let body: Buffer | undefined;
  try {
    for await (const chunk of req) {
      chunks.push(chunk);
      total += chunk.length;
      if (total > limit) throw new HttpError(413, 'Request payload is too large.');
    }
    body = Buffer.concat(chunks);
    try {
      return JSON.parse(body.toString('utf8'));
    } catch {
      throw new HttpError(400, 'Malformed JSON body.');
    }
  } finally {
    body?.fill(0);
    for (const chunk of chunks) chunk.fill(0);
  }
}

export function createApiHandler(config: ApiConfig, store: ApiStore, deps: ApiDeps = {}) {
  const fetchFn = deps.fetchFn ?? fetch;
  const verifyKey = deps.verifyKey ?? DEFAULT_JWKS;
  const now = deps.now ?? Date.now;
  const bucketSecret = createHmac('sha256', config.sessionKey ?? randomBytes(32))
    .update('gloss/rate-limit/v1')
    .digest();

  const sessionKey = config.sessionKey;
  const addressKey = sessionKey
    ? (email: string) =>
        createHmac('sha256', sessionKey)
          .update('gloss/friend-discovery/v1\0')
          .update(email.trim().toLowerCase())
          .digest('hex')
    : undefined;

  async function sealFlow(flow: z.infer<typeof flowSchema>) {
    if (!config.sessionKey) throw new HttpError(503, 'Google sign-in is not configured.');
    const value = await new EncryptJWT(flow)
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuer(FLOW_COOKIE)
      .setAudience(config.apiOrigin)
      .setIssuedAt()
      .setExpirationTime(Math.floor(now() / 1000) + 600)
      .encrypt(config.sessionKey);
    return makeCookie(FLOW_COOKIE, value, 600, config.allowInsecureLocalCookies);
  }

  async function unsealFlow(req: IncomingMessage) {
    if (!config.sessionKey) return null;
    const raw = readCookie(req, FLOW_COOKIE, config.allowInsecureLocalCookies);
    if (!raw) return null;
    try {
      const { payload } = await jwtDecrypt(raw, config.sessionKey, {
        issuer: FLOW_COOKIE,
        audience: config.apiOrigin,
        keyManagementAlgorithms: ['dir'],
        contentEncryptionAlgorithms: ['A256GCM'],
        requiredClaims: ['exp'],
      });
      return flowSchema.safeParse(payload).data ?? null;
    } catch {
      return null;
    }
  }

  function extractSessionToken(req: IncomingMessage): string | null {
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      const token = auth.slice(7).trim();
      return token.length >= 24 ? token : null;
    }
    return readCookie(req, SESSION_COOKIE, config.allowInsecureLocalCookies) ?? null;
  }

  async function requireAuth(
    req: IncomingMessage,
  ): Promise<{ user: UserRow; tokenHash: Uint8Array; session: SessionRow }> {
    const token = extractSessionToken(req);
    if (!token) throw new HttpError(401, 'Sign in required.');
    const tokenHash = sessionHash(config, req, token);
    if (!tokenHash) throw new HttpError(401, 'Session expired or revoked.');
    const active = await store.getActiveSessionByHash(tokenHash, now());
    if (!active) throw new HttpError(401, 'Session expired or revoked.');
    return { user: active.user, tokenHash, session: active.session };
  }

  async function enforceRateLimit(bucket: string, limit: number, windowMs: number) {
    const key = createHmac('sha256', bucketSecret).update(bucket).digest('hex');
    const result = await store.consumeRateLimit(key, limit, windowMs, now());
    if (!result.allowed) throw new HttpError(429, 'Too many requests. Please slow down.');
  }

  return async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const trace = requestTrace(req.method, deps.report);
    let path = '';
    res.setHeader(referenceHeader, trace.reference);
    res.setHeader('Cache-Control', 'no-store');
    if (!config.allowInsecureLocalCookies)
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');

    const origin = req.headers.origin;
    const isAllowedOrigin = typeof origin === 'string' && config.allowedOrigins.has(origin);
    if (origin) {
      res.setHeader('Vary', 'Origin');
      if (isAllowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
        res.setHeader('Access-Control-Expose-Headers', referenceHeader);
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
    }

    const send = (status: number, body: unknown) => {
      if (status >= 400) trace.failure(path, status);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    try {
      const method = req.method ?? 'GET';
      const url = new URL(req.url ?? '/', config.apiOrigin);
      path = url.pathname;

      if (method === 'OPTIONS') {
        if (origin && !isAllowedOrigin) throw new HttpError(403, 'Origin not allowed.');
        res.writeHead(204);
        res.end();
        return;
      }

      // Cookie-authenticated writes require a trusted origin, even if it was stripped.
      // Non-browser clients can authenticate without cookies using an opaque bearer.
      if (
        method !== 'GET' &&
        !isAllowedOrigin &&
        (origin !== undefined || req.headers.cookie) &&
        !installationRequest(config, req, path)
      ) {
        throw new HttpError(403, 'Origin not allowed.');
      }

      if (method === 'POST' && path === '/v1/diagnostics' && deps.clientFailure) {
        const { user, session } = await requireAuth(req);
        await enforceRateLimit('diagnostic:' + user.id, 5, 60000);
        const item = diagnostic.safeParse(await readJsonBody(req, 128));
        if (!item.success) throw new HttpError(400, 'Invalid report.');
        if ((item.data.surface === 'studio') !== (session.kind === 'web'))
          throw new HttpError(403, 'Wrong client.');
        deps.clientFailure(trace.reference, item.data);
        return send(202, { ok: true });
      }
      if (method === 'GET' && path === '/v1/health') {
        if (deps.release && /^[a-f0-9]{40}$/.test(deps.release))
          res.setHeader('X-Gloss-Release', deps.release);
        return send(200, {
          ok: true,
          features: {
            auth: Boolean(config.google),
            managedWordbooks: Boolean(config.libraryKey),
            aiCoach: Boolean(config.ai),
            speechAssessment: Boolean(config.speech),
            dictionaryProxy: true,
            encryptedVaultSync: true,
            libraryRecords: true,
            libraryPages: true,
            friends: Boolean(store.account),
            accountInvites: Boolean(store.account),
          },
        });
      }

      if (method === 'POST' && path === '/v1/auth/google/start') {
        if (!config.google) return send(503, { configured: false });
        if (!isAllowedOrigin) throw new HttpError(403, 'Origin not allowed.');
        await enforceRateLimit(`auth:${clientIp(req)}`, 20, 60_000);
        const flow = {
          state: randomBytes(32).toString('base64url'),
          nonce: randomBytes(32).toString('base64url'),
          verifier: randomBytes(32).toString('base64url'),
        };
        const params = new URLSearchParams({
          response_type: 'code',
          client_id: config.google.clientId,
          redirect_uri: `${config.apiOrigin}/v1/auth/google/callback`,
          scope: 'openid email',
          state: flow.state,
          nonce: flow.nonce,
          code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
        });
        res.setHeader('Set-Cookie', await sealFlow(flow));
        return send(200, { url: `${GOOGLE_AUTH_URL}?${params}` });
      }

      if (method === 'GET' && path === '/v1/auth/google/callback') {
        const clearFlow = makeCookie(FLOW_COOKIE, '', 0, config.allowInsecureLocalCookies);
        try {
          if (!config.google) throw new Error('unconfigured');
          const flow = await unsealFlow(req);
          const code = url.searchParams.get('code');
          if (!flow || !code || flow.state !== url.searchParams.get('state')) {
            throw new Error('invalid_flow');
          }
          const tokenRes = await fetchFn(GOOGLE_TOKEN_URL, {
            method: 'POST',
            signal: AbortSignal.timeout(10_000),
            redirect: 'error',
            body: new URLSearchParams({
              client_id: config.google.clientId,
              client_secret: config.google.clientSecret,
              code,
              grant_type: 'authorization_code',
              code_verifier: flow.verifier,
              redirect_uri: `${config.apiOrigin}/v1/auth/google/callback`,
            }),
          });
          if (!tokenRes.ok) throw new Error('token_exchange_failed');
          const token = tokenResponseSchema.parse(await tokenRes.json());
          const { payload } = await jwtVerify(token.id_token, verifyKey, {
            issuer: ['accounts.google.com', 'https://accounts.google.com'],
            audience: config.google.clientId,
            algorithms: ['RS256'],
            requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
          });
          if (
            !payload.sub ||
            payload.nonce !== flow.nonce ||
            (payload.azp && payload.azp !== config.google.clientId) ||
            typeof payload.email !== 'string' ||
            payload.email_verified !== true
          ) {
            throw new Error('identity_check_failed');
          }
          const user = await store.upsertGoogleUser(payload.sub, payload.email);
          const rawSessionToken = randomBytes(32).toString('base64url');
          await store.createSession(
            user.id,
            sha256(rawSessionToken),
            now() + config.sessionTtlSeconds * 1000,
          );
          const sessionCookie = makeCookie(
            SESSION_COOKIE,
            rawSessionToken,
            config.sessionTtlSeconds,
            config.allowInsecureLocalCookies,
          );
          res.writeHead(303, {
            'Set-Cookie': [clearFlow, sessionCookie],
            Location: `${config.webOrigin}/#sync`,
          });
          res.end();
        } catch {
          res.writeHead(303, {
            'Set-Cookie': [clearFlow],
            Location: `${config.webOrigin}/#sync-error`,
          });
          res.end();
        }
        return;
      }

      if (method === 'POST' && path === '/v1/auth/pair') {
        if (origin !== config.webOrigin || req.headers.authorization)
          throw new HttpError(403, 'Use the Gloss website to link an extension.');
        const { user, session, tokenHash } = await requireAuth(req);
        if (session.kind === 'extension')
          throw new HttpError(403, 'Use the Gloss website to link an extension.');
        const hasBody =
          req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0;
        const request = pairRequest.safeParse(hasBody ? await readJsonBody(req, 1024) : {});
        if (!request.success) throw new HttpError(400, 'Invalid approval request.');
        const { owner, installation } = request.data;
        if (owner && owner !== user.id) throw new HttpError(409, 'Account changed.');
        if (installation && (!owner || !supportsInstallation(config, installation.origin)))
          throw new HttpError(403, 'Installation approval unavailable.');
        await enforceRateLimit('pair:' + user.id, 5, 60_000);
        const code = randomBytes(24).toString('base64url');
        const issued = await store.issueSession(
          tokenHash,
          {
            kind: 'pair',
            tokenHash: pairingHash(code, installation),
            expiresAt: now() + 120_000,
          },
          now(),
        );
        if (!issued) throw new HttpError(401, 'Session expired or revoked.');
        return send(200, { code });
      }
      if (method === 'POST' && path === '/v1/auth/redeem') {
        if (
          !origin ||
          origin === config.webOrigin ||
          req.headers.cookie ||
          req.headers.authorization
        )
          throw new HttpError(403, 'Extension required.');
        await enforceRateLimit('redeem:' + clientIp(req), 15, 60_000);
        const parsed = redeemRequest.safeParse(await readJsonBody(req, 1024));
        if (!parsed.success) throw new HttpError(400, 'Invalid linking code.');
        const { code, verifier } = parsed.data;
        if (verifier ? !supportsInstallation(config, origin) : !isAllowedOrigin)
          throw new HttpError(403, 'Extension required.');
        const installation = verifier
          ? { origin, challenge: sha256(verifier).toString('base64url') }
          : undefined;
        const token = (installation ? 'fx.' : '') + randomBytes(32).toString('base64url');
        const digest = installation ? installationHash(origin, token) : sha256(token);
        const issued = await store.issueSession(
          pairingHash(code, installation),
          {
            kind: 'extension',
            tokenHash: digest,
            expiresAt: now() + 30 * 86400000,
          },
          now(),
        );
        if (!issued) throw new HttpError(401, 'Linking code expired or already used.');
        return send(200, { token });
      }
      if (
        (path === '/v1/friends' || path === '/v1/devices') &&
        (method === 'GET' || method === 'POST')
      ) {
        const { user, session } = await requireAuth(req);
        if (!store.account) throw new HttpError(503, 'Account storage unavailable.');
        await enforceRateLimit('account:' + user.id, 100, 60_000);
        if (path === '/v1/friends') {
          if (method === 'GET') {
            const view = url.searchParams.get('view');
            if (view === 'name')
              return send(200, {
                owner: user.id,
                name: await store.account(user.id, (q) => q.sharedName()),
              });
            if (view === 'updates')
              return send(200, {
                owner: user.id,
                update: await store.account(user.id, (q) => q.updates()),
              });
            if (view === null)
              return send(200, {
                owner: user.id,
                circle: await store.account(user.id, (q) => q.circle(addressKey?.(user.email))),
              });
            const list = socialList.safeParse(view);
            const before = z.uuid().safeParse(url.searchParams.get('before'));
            if (!list.success || !before.success) throw new HttpError(400, 'Invalid page.');
            return send(200, {
              owner: user.id,
              page: await store.account(user.id, (q) => q.more(list.data, before.data)),
            });
          }
          const parsed = socialWrite.safeParse(await readJsonBody(req, 4096));
          if (!parsed.success) throw new HttpError(400, 'Invalid friend action.');
          const { owner, change } = parsed.data;
          if (owner !== user.id) throw new HttpError(409, 'Account changed.');
          if (change.action === 'invite' || change.action === 'email')
            await enforceRateLimit('invite:' + user.id, 20, 3600000);
          if (change.action === 'preview')
            await enforceRateLimit('preview:' + user.id, 60, 3600000);
          return send(200, await store.account(owner, (q) => q.change(change, addressKey)));
        }
        if (req.headers.authorization || session.kind === 'extension')
          throw new HttpError(403, 'Manage sessions on the website.');
        if (method === 'GET') {
          const before = z.nullable(z.uuid()).safeParse(url.searchParams.get('before'));
          if (!before.success) throw new HttpError(400, 'Invalid device page.');
          return send(200, {
            owner: user.id,
            ...(await store.account(user.id, (q) =>
              q.devices(session.id, before.data ?? undefined),
            )),
          });
        }
        if (origin !== config.webOrigin) throw new HttpError(403, 'Website required.');
        const parsed = deviceAction.safeParse(await readJsonBody(req, 1024));
        if (!parsed.success) throw new HttpError(400, 'Invalid account action.');
        const action = parsed.data;
        if (action.owner !== user.id) throw new HttpError(409, 'Account changed.');
        if (action.action === 'delete') {
          if (session.kind !== 'web' || !session.createdAt || now() - session.createdAt > 600000)
            return send(200, { ok: false, reauth: true });
          await store.account(user.id, (q) => q.erase());
        } else {
          await store.account(user.id, (q) =>
            q.revoke(action.action === 'all' ? { all: true } : { only: action.id }),
          );
        }
        return send(200, { ok: true });
      }
      if (method === 'GET' && path === '/v1/library/access') {
        const { user, session } = await requireAuth(req);
        const web =
          session.kind === 'web' &&
          !req.headers.authorization &&
          (!origin || origin === config.webOrigin);
        const extension =
          session.kind === 'extension' && req.headers.authorization && !req.headers.cookie;
        if (!web && !extension) throw new HttpError(403, 'Sign in to open this wordbook.');
        await enforceRateLimit('access:' + user.id, 90, 60_000);
        const master = config.libraryKey;
        if (!master) throw new HttpError(503, 'Account storage unavailable.');
        const row = await store.getLibraryHeader(user.id);
        const header = row?.header ? JSON.parse(row.header) : null;
        const ownerId = user.id;
        const version = row?.version ?? 0;
        if (header?.schemaVersion === 2) {
          const secret = await openLibraryKey(master, ownerId, header.managedKey);
          return send(200, { ownerId, version, managedKey: header.managedKey, secret });
        }
        if (row && (!web || url.searchParams.get('migrate') !== '1'))
          return send(200, { ownerId, version, legacy: true });
        return send(200, {
          ownerId,
          version,
          ...(await issueLibraryKey(master, ownerId, version)),
        });
      }
      if (path === '/v1/library' && (method === 'GET' || method === 'PUT')) {
        const { user, session } = await requireAuth(req);
        await enforceRateLimit('library:' + user.id, 180, 60_000);
        if (method === 'GET') {
          if (url.searchParams.get('view') === 'version') {
            const version = await store.getLibraryVersion(user.id);
            return send(200, { ownerId: user.id, library: version === null ? null : { version } });
          }
          const since = Number(url.searchParams.get('since') ?? 0);
          if (!Number.isSafeInteger(since) || since < 0)
            throw new HttpError(400, 'Invalid library revision.');
          return send(200, { ownerId: user.id, library: await store.getLibrary(user.id, since) });
        }
        const body = await readJsonBody(req, 16 * 1024 * 1024);
        if (oversizedLibraryPatch(body)) throw new HttpError(413, 'Too many library records.');
        const parsed = libraryPutSchema.safeParse(body);
        if (!parsed.success) throw new HttpError(400, 'Invalid encrypted library.');
        const { expectedVersion, patch } = parsed.data;
        const update = parsed.data;
        const rotate = 'rotate' in update && update.rotate;
        if (
          rotate &&
          (!patch ||
            !expectedVersion ||
            session.kind === 'extension' ||
            req.headers.authorization ||
            origin !== config.webOrigin ||
            !store.account)
        )
          throw new HttpError(403, 'Use the website to change credentials.');
        if ('envelope' in update && (update.envelope.format === 'gloss-library') !== !!patch)
          throw new HttpError(400, 'Invalid library format.');
        if (('index' in update ? update.ownerId : update.envelope.ownerId) !== user.id)
          throw new HttpError(403, 'Account changed.');
        if ('envelope' in update && update.envelope.schemaVersion === 2) {
          if (!config.libraryKey) throw new HttpError(503, 'Account storage unavailable.');
          if (expectedVersion > 0 && (!rotate || session.kind !== 'web'))
            throw new HttpError(403, 'Use the website to migrate your wordbook.');
          try {
            await openLibraryKey(
              config.libraryKey,
              user.id,
              update.envelope.managedKey,
              expectedVersion,
            );
          } catch {
            throw new HttpError(400, 'Invalid wordbook key.');
          }
        }
        let write: LibraryWrite;
        if ('index' in update) write = { index: update.index };
        else if (patch && (!expectedVersion || rotate)) {
          const { payload, ...header } = update.envelope;
          if (!encryptedIndex.safeParse(payload).success)
            throw new HttpError(400, 'Invalid library index.');
          write = { header: JSON.stringify(header), index: payload };
        } else write = JSON.stringify(update.envelope);
        const version = await store.putLibrary(
          user.id,
          expectedVersion,
          write,
          patch,
          rotate ? session.id : undefined,
        );
        if (!version) throw new HttpError(409, 'Reload the current library.');
        return send(200, { version });
      }
      if (method === 'GET' && path === '/v1/auth/me') {
        const { user, session } = await requireAuth(req);
        const browserSession =
          session.kind === 'web' && !req.headers.authorization
            ? { id: session.id, expiresAt: session.expiresAt }
            : undefined;
        return send(200, { user: { id: user.id, email: user.email }, browserSession });
      }

      if (method === 'POST' && path === '/v1/auth/logout') {
        const token = extractSessionToken(req);
        const digest = token && sessionHash(config, req, token);
        if (digest) await store.revokeSessionByHash(digest, now());
        if (!req.headers.authorization)
          res.setHeader('Set-Cookie', [
            makeCookie(SESSION_COOKIE, '', 0, config.allowInsecureLocalCookies),
            makeCookie(FLOW_COOKIE, '', 0, config.allowInsecureLocalCookies),
          ]);
        return send(200, { ok: true });
      }

      if (path === '/v1/vault' && (method === 'GET' || method === 'PUT')) {
        const { user } = await requireAuth(req);
        await enforceRateLimit(`vault:${user.id}`, 60, 60_000);
        if (method === 'GET') {
          const vault = await store.getVault(user.id);
          return send(200, { vault });
        }
        const parsed = vaultPutSchema.safeParse(await readJsonBody(req, JSON_BODY_LIMIT));
        if (!parsed.success) throw new HttpError(400, 'Invalid vault header.');
        const { expectedVersion = 0, ...header } = parsed.data;
        const saved = await store.putVault(
          { userId: user.id, ...header, updatedAt: now() },
          expectedVersion,
        );
        if (!saved) throw new HttpError(409, 'Vault version conflict. Reload the current header.');
        return send(200, { vault: saved });
      }

      if (method === 'GET' && path === '/v1/records') {
        const { user } = await requireAuth(req);
        await enforceRateLimit(`records:${user.id}`, 120, 60_000);
        const rawSince = url.searchParams.get('since');
        const sinceMs = rawSince !== null ? Number(rawSince) : undefined;
        if (sinceMs !== undefined && (!Number.isSafeInteger(sinceMs) || sinceMs < 0)) {
          throw new HttpError(400, 'Invalid since cursor.');
        }
        const rawType = url.searchParams.get('type');
        let recordType: RecordType | undefined;
        if (rawType !== null) {
          const typeCheck = recordTypeSchema.safeParse(rawType);
          if (!typeCheck.success) throw new HttpError(400, 'Invalid record type.');
          recordType = typeCheck.data;
        }
        const rows = await store.listRecords(user.id, { after: sinceMs, recordType });
        const records = rows.slice(0, RECORD_PAGE_SIZE);
        return send(200, {
          records,
          cursor: records.at(-1)?.revision ?? sinceMs ?? 0,
          hasMore: rows.length > records.length,
        });
      }

      const recordMatch = /^\/v1\/records\/([A-Za-z0-9_.:-]{1,128})$/.exec(path);
      if (method === 'PUT' && recordMatch) {
        const { user } = await requireAuth(req);
        await enforceRateLimit(`records:${user.id}`, 120, 60_000);
        const parsed = recordPutSchema.safeParse(await readJsonBody(req, JSON_BODY_LIMIT));
        if (!parsed.success) throw new HttpError(400, 'Invalid encrypted record.');
        const result = await store.putRecord(user.id, {
          recordId: recordMatch[1],
          ...parsed.data,
        });
        if (!result.ok) {
          return send(409, { error: 'Record version conflict.', current: result.record });
        }
        return send(200, { record: result.record });
      }

      const dictionary = /^\/v1\/dictionary\/([^/]+)(\/lexical)?$/.exec(path);
      if (method === 'GET' && dictionary) {
        await enforceRateLimit(`dict:${clientIp(req)}`, 90, 60_000);
        let word: string;
        try {
          word = decodeURIComponent(dictionary[1]);
        } catch {
          throw new HttpError(400, 'Invalid word or phrase.');
        }
        if (!isLookupCandidate(word)) throw new HttpError(400, 'Invalid word or phrase.');
        const lookup = dictionary[2] ? lookupLexicalRelations : lookupWordCached;
        return send(200, await lookup(word, store, config, fetchFn));
      }

      // Only a server-sourced public definition is eligible for the shared cache.
      if (method === 'POST' && path === '/v1/ai/enrich') {
        if (!config.ai) return send(503, { configured: false });
        const { user } = await requireAuth(req);
        await enforceRateLimit(`ai:${user.id}`, 20, 60_000);
        const parsed = enrichInputSchema.safeParse(await readJsonBody(req, JSON_BODY_LIMIT));
        if (!parsed.success) throw new HttpError(400, 'Invalid word enrichment request.');
        const word = sanitizeWord(parsed.data.word);
        if (!isLookupCandidate(word)) throw new HttpError(400, 'Invalid word or phrase.');
        const wordKey = word.toLowerCase();
        const publicLookup = parsed.data.definition === undefined;
        let definition = parsed.data.definition?.trim();
        if (publicLookup) {
          const cached = isPublicWord(wordKey)
            ? await store.getDictionaryCache(wordKey, now())
            : null;
          if (cached?.enrichmentJson) {
            return send(200, { cached: true, enrichment: cached.enrichmentJson });
          }
          const entry =
            cached?.entryJson ?? (await lookupWordCached(wordKey, store, config, fetchFn)).data;
          definition = Array.isArray(entry)
            ? entry[0]?.meanings[0]?.definitions[0]?.definition.trim().slice(0, 400)
            : undefined;
          if (!definition) throw new HttpError(404, 'No public definition available.');
        }
        if (!definition) throw new HttpError(400, 'Enter a definition.');
        const quota = await store.consumeAiQuota(user.id, todayKey(now()), config.ai.dailyQuota);
        if (!quota.allowed) throw new HttpError(429, 'Daily AI quota reached.');
        const enrichment = await enrichWordPhraseology(
          publicLookup ? wordKey : word,
          definition,
          config.ai,
          fetchFn,
        );
        if (publicLookup && isPublicWord(wordKey))
          await store.patchDictionaryEnrichment(wordKey, enrichment);
        return send(200, { cached: false, enrichment });
      }

      if (method === 'POST' && path === '/v1/ai/evaluate-sentence') {
        if (!config.ai) return send(503, { configured: false });
        const { user } = await requireAuth(req);
        await enforceRateLimit(`ai:${user.id}`, 20, 60_000);
        const parsed = sentenceEvalInputSchema.safeParse(await readJsonBody(req, JSON_BODY_LIMIT));
        if (!parsed.success) throw new HttpError(400, 'Invalid sentence evaluation request.');
        const quota = await store.consumeAiQuota(user.id, todayKey(now()), config.ai.dailyQuota);
        if (!quota.allowed) throw new HttpError(429, 'Daily AI quota reached.');
        const evaluation = await evaluateSentence(parsed.data, config.ai, fetchFn);
        return send(200, { evaluation, remainingToday: config.ai.dailyQuota - quota.used });
      }

      if (method === 'POST' && path === '/v1/speech/assess') {
        if (!config.speech) return send(503, { configured: false });
        const { user } = await requireAuth(req);
        await enforceRateLimit(`speech:${user.id}`, 15, 60_000);
        const parsed = speechAssessRequestSchema.safeParse(
          await readJsonBody(req, SPEECH_BODY_LIMIT),
        );
        const invalid = 'Send up to 30 seconds of mono 16 kHz, 16-bit PCM WAV audio.';
        if (!parsed.success) throw new HttpError(400, invalid);
        const speech = config.speech;
        const result = await assessPronunciationEphemeral(
          parsed.data,
          speech,
          (seconds) =>
            store.consumeSpeechQuota(user.id, todayKey(now()), seconds, speech.dailySecondsQuota),
          fetchFn,
        );
        if (result.status === 'invalid') throw new HttpError(400, invalid);
        if (result.status === 'quota')
          throw new HttpError(429, 'Daily speech assessment quota reached.');
        return send(200, {
          assessment: result.assessment,
          remainingSecondsToday: result.remainingSecondsToday,
        });
      }

      return send(404, { error: 'Not found.' });
    } catch (error) {
      if (error instanceof LibraryConflict)
        return send(409, { error: 'Reload the current library.' });
      if (error instanceof AccountLimitError)
        return send(413, { error: 'Account record storage limit reached.' });
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      return send(500, { error: 'Internal server error.' });
    }
  };
}
