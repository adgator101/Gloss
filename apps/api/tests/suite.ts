import type { FailureTrace } from '../src/trace.ts';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { maxRecords } from '@gloss/core/libraryRecords';
import { loadConfig } from '../src/config.ts';
import { createApiHandler } from '../src/server.ts';
import { assessPronunciationEphemeral } from '../src/services/speechCoach.ts';
import type { ApiStore } from '../src/store.ts';

function pcmWav(samples: number) {
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  return wav;
}

export async function startFixture(
  store: ApiStore,
  overrides: Record<string, string | undefined> = {},
  now = Date.now,
) {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  publicJwk.kid = 'test-key';
  const verifyKey = createLocalJWKSet({ keys: [publicJwk] });

  const sessionKey = randomBytes(32).toString('base64url');
  let lastNonce = '';
  let lastFetchUrl = '';
  let lastFetchInit: RequestInit | undefined;
  let nextSub = 'google-sub-1';
  let nextEmail = 'learner@example.com';

  const fetchFn: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    lastFetchUrl = url;
    lastFetchInit = init;

    if (url === 'https://oauth2.googleapis.com/token') {
      const params = new URLSearchParams(String(init?.body ?? ''));
      const verifier = params.get('code_verifier') ?? '';
      assert.ok(verifier.length >= 20);
      const idToken = await new SignJWT({
        sub: nextSub,
        email: nextEmail,
        email_verified: true,
        nonce: lastNonce,
        azp: 'google-client-123',
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer('https://accounts.google.com')
        .setAudience('google-client-123')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey);
      return Response.json({
        access_token: 'access-tok-xyz',
        id_token: idToken,
        token_type: 'Bearer',
      });
    }

    if (url.startsWith('https://api.dictionaryapi.dev/')) {
      if (url.endsWith('/nomatch')) return Response.json([], { status: 404 });
      if (url.endsWith('/wiktword')) return new Response('Not found', { status: 404 });
      return Response.json([
        {
          word: url.endsWith('/short%20phrase') ? 'short phrase' : 'lucid',
          phonetics: [{ text: '/ˈluː.sɪd/', audio: 'https://cdn.example.com/lucid-us.mp3' }],
          meanings: [
            {
              partOfSpeech: 'adjective',
              definitions: [{ definition: 'Clear and easy to understand.' }],
            },
          ],
        },
      ]);
    }

    if (url.startsWith('https://en.wiktionary.org/')) {
      if (url.endsWith('/nomatch')) return new Response('', { status: 404 });
      const headers = new Headers(init?.headers);
      assert.match(headers.get('User-Agent') ?? '', /^GlossAPI\//);
      return Response.json({
        en: [{ partOfSpeech: 'noun', definitions: [{ definition: '<b>Fallback</b> meaning.' }] }],
      });
    }

    if (url.startsWith('https://api.datamuse.com/')) {
      const parsed = new URL(url);
      if (parsed.searchParams.has('rel_syn')) return Response.json([{ word: 'clear' }]);
      if (parsed.searchParams.has('rel_ant')) return Response.json([{ word: 'muddy' }]);
      if (parsed.searchParams.has('rel_rhy')) return Response.json([{ word: 'druid' }]);
      if (parsed.searchParams.has('ml')) return Response.json([{ word: 'transparent' }]);
      return Response.json([]);
    }

    if (url.endsWith('/chat/completions')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages: Array<{ content: string }>;
      };
      if (body.messages[0].content.includes('lexicographer')) {
        return Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  cefrLevel: 'C1',
                  register: 'formal',
                  collocations: ['lucid explanation', 'lucid style'],
                  idioms: [],
                  wordFamily: ['lucid', 'lucidity', 'lucidly'],
                  speakingPrompt: body.messages[1].content.includes('private phrase')
                    ? 'private phrase'
                    : 'Describe a lucid explanation that helped you recently.',
                }),
              },
            },
          ],
        });
      }
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                correctUsage: true,
                grammarScore: 5,
                naturalnessScore: 5,
                feedback: 'Clear and idiomatic usage.',
                improvedSentence: 'She gave a lucid explanation of the architecture.',
                collocationTip: 'Pair lucid with explanation, style, or interval.',
              }),
            },
          },
        ],
      });
    }

    if (url.includes('.stt.speech.microsoft.com/')) {
      return Response.json({
        RecognitionStatus: 'Success',
        DisplayText: 'Lucid',
        NBest: [
          {
            PronunciationAssessment: {
              PronScore: 92,
              AccuracyScore: 94,
              FluencyScore: 90,
              CompletenessScore: 100,
              ProsodyScore: 88,
            },
            Words: [
              {
                Word: 'lucid',
                PronunciationAssessment: { AccuracyScore: 94, ErrorType: 'None' },
                Phonemes: [{ Phoneme: 'l', PronunciationAssessment: { AccuracyScore: 95 } }],
              },
            ],
          },
        ],
      });
    }

    return new Response('Unhandled mock URL', { status: 500 });
  };

  const config = loadConfig({
    GLOSS_API_ORIGIN: 'http://127.0.0.1:0',
    GLOSS_WEB_ORIGIN: 'https://studio.example.com',
    GLOSS_EXTENSION_ORIGINS: 'chrome-extension://abcdefghijklmnop',
    GLOSS_SESSION_KEY: sessionKey,
    GLOSS_LIBRARY_KEY: randomBytes(32).toString('base64url'),
    GOOGLE_CLIENT_ID: 'google-client-123',
    GOOGLE_CLIENT_SECRET: 'google-secret-abc',
    OPENAI_API_KEY: 'sk-test-placeholder-key',
    OPENAI_BASE_URL: 'https://ai.example.com/v1',
    AI_DAILY_QUOTA: '2',
    AZURE_SPEECH_KEY: 'azure-test-key',
    AZURE_SPEECH_REGION: 'eastus',
    SPEECH_DAILY_SECONDS_QUOTA: '10',
    ...overrides,
  });

  const reports: unknown[] = [];
  const failures: FailureTrace[] = [];
  const handler = createApiHandler(config, store, {
    fetchFn,
    verifyKey,
    now,
    report: (event) => failures.push(event),
    clientFailure: (id, report) => reports.push({ id, report }),
  });
  const server: Server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = `http://127.0.0.1:${addr.port}`;
  config.apiOrigin = base;
  config.allowInsecureLocalCookies = true;

  async function signIn(sub: string, email: string): Promise<string> {
    nextSub = sub;
    nextEmail = email;
    const startRes = await fetch(`${base}/v1/auth/google/start`, {
      method: 'POST',
      headers: { Origin: config.webOrigin },
    });
    assert.equal(startRes.status, 200);
    const flowCookie = startRes.headers.getSetCookie()[0].split(';')[0];
    const { url } = (await startRes.json()) as { url: string };
    const authUrl = new URL(url);
    lastNonce = authUrl.searchParams.get('nonce') ?? '';
    const state = authUrl.searchParams.get('state') ?? '';
    const challenge = authUrl.searchParams.get('code_challenge') ?? '';
    assert.ok(challenge.length > 20);
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');

    const cbRes = await fetch(`${base}/v1/auth/google/callback?code=auth-code-1&state=${state}`, {
      headers: { Cookie: flowCookie },
      redirect: 'manual',
    });
    assert.equal(cbRes.status, 303);
    assert.equal(cbRes.headers.get('location'), config.webOrigin + '/#sync');
    const sessionCookie = cbRes.headers
      .getSetCookie()
      .find((c) => c.startsWith('gloss-api-session='))
      ?.split(';')[0];
    assert.ok(sessionCookie);
    return sessionCookie;
  }

  return {
    reports,
    failures,
    base,
    config,
    oauthForBrowser(nonce: string, sub: string, email = 'learner@example.com') {
      lastNonce = nonce;
      nextEmail = email;
      nextSub = sub;
    },
    store,
    signIn,
    getLastFetch: () => ({ url: lastFetchUrl, init: lastFetchInit }),
    close: () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

export function testApi(name: string, createStore: () => ApiStore) {
  describe(name, () => {
    let fx: Awaited<ReturnType<typeof startFixture>>;

    before(async () => {
      fx = await startFixture(createStore());
    });
    after(async () => {
      await fx?.close();
    });

    it('binds Firefox approval, redemption and later requests to the agreed installation', async () => {
      const website = fx.config.webOrigin;
      const first = 'moz-extension://df5bc725-25a2-418f-ab40-853c8b5ea92e';
      const second = 'moz-extension://71309294-75fc-4d67-bd65-43262e877f30';
      const base = fx.base + '/v1/auth/';
      const Cookie = await fx.signIn('firefox-approval', 'firefox@example.test');
      const { user } = (await (await fetch(base + 'me', { headers: { Cookie } })).json()) as {
        user: { id: string };
      };
      const verifier = randomBytes(32).toString('base64url');
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      const pair = (origin: string) =>
        fetch(base + 'pair', {
          method: 'POST',
          headers: { Cookie, Origin: website, 'Content-Type': 'application/json' },
          body: JSON.stringify({ owner: user.id, installation: { origin, challenge } }),
        });
      assert.equal((await pair(first)).status, 403);
      fx.config.firefoxApproval = true;
      try {
        assert.equal((await pair(website)).status, 400);
        const { code } = (await (await pair(first)).json()) as { code: string };
        const redeem = (Origin: string, proof?: string) =>
          fetch(base + 'redeem', {
            method: 'POST',
            headers: { Origin, 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, verifier: proof }),
          });
        assert.equal((await redeem(second, verifier)).status, 401);
        assert.equal((await redeem(first, randomBytes(32).toString('base64url'))).status, 401);
        assert.equal((await redeem(first)).status, 403);
        const grant = await redeem(first, verifier);
        assert.equal(grant.status, 200);
        assert.equal(grant.headers.get('access-control-allow-origin'), null);
        assert.equal((await redeem(first, verifier)).status, 401);
        const { token } = (await grant.json()) as { token: string };
        const Authorization = 'Bearer ' + token;
        const me = (id: string) =>
          fetch(base + 'me', { headers: { Authorization, 'X-Gloss-Installation': id } });
        assert.equal((await me(first)).status, 200);
        assert.equal((await me(second)).status, 401);
        const logout = (headers: Record<string, string>) =>
          fetch(base + 'logout', { method: 'POST', headers: { Authorization, ...headers } });
        assert.equal((await logout({ Origin: first, Cookie })).status, 403);
        assert.equal((await logout({ Origin: second, 'X-Gloss-Installation': first })).status, 200);
        assert.equal((await me(first)).status, 200);
        assert.equal((await logout({ Origin: first })).status, 200);
        assert.equal((await me(first)).status, 401);
        assert.equal((await fetch(base + 'me', { headers: { Cookie } })).status, 200);
      } finally {
        fx.config.firefoxApproval = false;
      }
    });

    it('issues single-use extension grants, isolates library writes and rejects stale account data', async () => {
      const alice = await fx.signIn('library-1', 'alice@example.org');
      const bob = await fx.signIn('library-2', 'bob@example.org');
      const origin = 'https://studio.example.com';
      const headers = { Cookie: alice, Origin: origin, 'Content-Type': 'application/json' };
      const extension = 'chrome-extension://abcdefghijklmnop';
      const url = fx.base + '/v1/library';
      const versionUrl = url + '?view=version';
      const auth = fx.base + '/v1/auth/';
      assert.equal((await fetch(url)).status, 401);
      assert.equal(
        (await fetch(auth + 'pair', { method: 'POST', headers: { Cookie: alice } })).status,
        403,
      );
      const grant = await fetch(auth + 'pair', { method: 'POST', headers });
      assert.equal(grant.status, 200);
      const { code } = (await grant.json()) as { code: string };
      const redeem = (Origin: string) =>
        fetch(auth + 'redeem', {
          method: 'POST',
          headers: { Origin, 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
      assert.equal((await redeem(origin)).status, 403);
      assert.equal(
        (await fetch(url, { headers: { Authorization: 'Bearer ' + code } })).status,
        401,
      );
      const results = await Promise.all([redeem(extension), redeem(extension)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
      const { token } = (await results.find((r) => r.ok)!.json()) as { token: string };
      const extHeaders = { Origin: extension, Authorization: 'Bearer ' + token };
      const { ownerId, library } = (await (await fetch(url, { headers: extHeaders })).json()) as {
        ownerId: string;
        library: unknown;
      };
      assert.equal(library, null);
      const wrap = { iv: 'a'.repeat(16), ciphertext: 'b'.repeat(64) };
      const envelope = {
        ownerId,
        format: 'gloss-sync-vault',
        schemaVersion: 1,
        cipher: 'AES-256-GCM',
        kdf: { name: 'PBKDF2-SHA256', iterations: 600000, salt: 'a'.repeat(24) },
        passphraseWrap: wrap,
        recoveryWrap: wrap,
        payload: wrap,
      };
      const write = (Cookie: string, expectedVersion: number, data: unknown = envelope) =>
        fetch(url, {
          method: 'PUT',
          headers: { ...headers, Cookie },
          body: JSON.stringify({ expectedVersion, envelope: data }),
        });
      assert.equal((await write(alice, 0, { ...envelope, savedWords: [] })).status, 400);
      assert.equal((await write(alice, 0)).status, 200);
      assert.equal((await write(bob, 0)).status, 403);
      const changed = { ...envelope, recoveryWrap: { ...wrap, iv: 'x'.repeat(16) } };
      assert.equal((await write(alice, 1, changed)).status, 409);
      const updates = await Promise.all([write(alice, 1), write(alice, 1)]);
      assert.deepEqual(updates.map((r) => r.status).sort(), [200, 409]);
      const read = (await (await fetch(url, { headers: extHeaders })).json()) as {
        library: { version: number };
      };
      assert.equal(read.library.version, 2);
      assert.deepEqual(await (await fetch(versionUrl, { headers: extHeaders })).json(), {
        ownerId,
        library: { version: 2 },
      });
      const other = (await (await fetch(versionUrl, { headers: { Cookie: bob } })).json()) as {
        ownerId: string;
        library: unknown;
      };
      assert.equal(other.library, null);
      assert.notEqual(other.ownerId, ownerId);
      const indexed = { ...envelope, format: 'gloss-library' };
      const row = { kind: 'stats', ...wrap };
      const convert = (insert: unknown[], remove: unknown[] = []) =>
        fetch(url, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            expectedVersion: 2,
            envelope: indexed,
            patch: { insert, remove },
          }),
        });
      assert.equal((await write(alice, 2, indexed)).status, 400);
      assert.equal((await convert([{ ...row, totalReviews: 35 }])).status, 400);
      assert.equal((await convert([row, row])).status, 400);
      const tooMany = Array(maxRecords + 1).fill(null);
      assert.equal((await convert(tooMany)).status, 413);
      assert.equal((await convert([], tooMany)).status, 413);
      assert.equal(await fx.store.getLibraryVersion(ownerId), 2);
      assert.equal((await convert([row, { ...row, iv: 'd'.repeat(16) }])).status, 413);
      assert.equal((await convert([row])).status, 200);
      assert.equal((await write(alice, 3)).status, 409);
      const changes = (since: number) => fetch(url + '?since=' + since, { headers: extHeaders });
      assert.equal((await changes(-1)).status, 400);
      for (const since of [2, 3]) {
        const result = (await (await changes(since)).json()) as { library: { records: unknown[] } };
        assert.deepEqual(result.library.records, since === 2 ? [row] : []);
      }
      const edit = {
        expectedVersion: 3,
        ownerId,
        index: { ...wrap, iv: 'i'.repeat(16) },
        patch: {
          insert: [
            { ...wrap, kind: 'page', iv: 'p'.repeat(16) },
            { ...wrap, kind: 'history', iv: 'h'.repeat(16) },
          ],
          remove: [],
        },
      };
      const save = (body: unknown) =>
        fetch(url, { method: 'PUT', headers, body: JSON.stringify(body) });
      assert.equal((await save({ ...edit, ownerId: other.ownerId })).status, 403);
      assert.equal((await save({ ...edit, expectedVersion: 0 })).status, 400);
      assert.equal((await save({ ...edit, envelope: indexed })).status, 400);
      assert.equal(
        (await save({ ...edit, index: { ...wrap, ciphertext: 'x'.repeat(24) } })).status,
        400,
      );
      const race = await Promise.all([save(edit), save(edit)]);
      assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
      const delta = await fx.store.getLibrary(ownerId, 3);
      assert.deepEqual(JSON.parse(delta!.envelope), { ...indexed, payload: edit.index });
      assert.deepEqual(delta!.records?.map((r) => r.kind).sort(), ['history', 'page']);
      assert.equal(
        (await save({ expectedVersion: 4, envelope: indexed, patch: { insert: [], remove: [] } }))
          .status,
        409,
      );
      assert.equal(
        (await fetch(auth + 'logout', { method: 'POST', headers: extHeaders })).status,
        200,
      );
      assert.equal((await fetch(url, { headers: extHeaders })).status, 401);
      assert.equal((await fetch(versionUrl, { headers: extHeaders })).status, 401);
    });

    it('paginates by committed revision even when a device clock goes backwards', async () => {
      const user = await fx.store.upsertGoogleUser('revisions', 'revisions@example.com');
      const entry = {
        recordType: 'word' as const,
        expectedVersion: 0,
        iv: 'a'.repeat(16),
        ciphertext: 'b'.repeat(64),
        deleted: false,
        updatedAtMs: 5000,
      };
      for (let n = 0; n < 22; n++)
        await fx.store.putRecord(user.id, { ...entry, recordId: 'word' + n });
      const Cookie = await fx.signIn('revisions', 'revisions@example.com');
      async function page(after: number) {
        const result = await fetch(fx.base + '/v1/records?since=' + after, { headers: { Cookie } });
        return result.json() as Promise<{
          records: { recordId: string; deleted: boolean }[];
          cursor: number;
          hasMore: boolean;
        }>;
      }
      const first = await page(0);
      assert.equal(first.hasMore, true);
      assert.equal(first.records.length, 20);
      const second = await page(first.cursor);
      assert.equal(second.records.length, 2);
      await fx.store.putRecord(user.id, {
        ...entry,
        recordId: 'word0',
        expectedVersion: 1,
        updatedAtMs: 1,
        deleted: true,
      });
      const last = await page(second.cursor);
      assert.equal(last.records.length, 1);
      assert.equal(last.records[0].deleted, true);
      assert.ok(last.cursor > second.cursor);
    });

    it('never exposes the workstation sign-in route in the deployable handler', async () => {
      const response = await fetch(fx.base + '/v1/local/session', {
        method: 'POST',
        headers: {
          Origin: fx.config.webOrigin,
          'Content-Type': 'application/json',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: '{}',
      });
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('set-cookie'), null);
      const me = await fetch(fx.base + '/v1/auth/me');
      assert.equal(me.status, 401);
      assert.equal(me.headers.get('x-gloss-development'), null);
    });

    it('correlates failures without logging caller IDs, credentials or learner data', async () => {
      const supplied = '0123456789abcdefabcd';
      const res = await fetch(fx.base + '/v1/records/private-word?email=learner@example.org', {
        method: 'PUT',
        headers: {
          Origin: 'https://studio.example.com',
          'X-Gloss-Request-Id': supplied,
          Authorization: 'Bearer private-access-token',
          Cookie: 'secret=private-cookie',
        },
        body: 'private-ciphertext',
      });
      assert.equal(res.status, 401);
      const reference = res.headers.get('x-gloss-request-id');
      assert.match(reference!, /^[a-f0-9]{20}$/);
      assert.notEqual(reference, supplied);
      assert.equal(res.headers.get('access-control-expose-headers'), 'X-Gloss-Request-Id');
      const trace = fx.failures.at(-1)!;
      assert.ok(Number.isFinite(Date.parse(trace.timestamp)));
      assert.ok(Number.isInteger(trace.durationMs) && trace.durationMs >= 0);
      assert.deepEqual(trace, {
        event: 'request_failed',
        route: '/v1/records/:id',
        method: 'PUT',
        status: 401,
        code: 'signed_out',
        reference,
        durationMs: trace.durationMs,
        timestamp: trace.timestamp,
      });
    });

    it('accepts only authenticated diagnostic categories, dropping untrusted fields', async () => {
      const send = (body: unknown, Cookie = '') =>
        fetch(fx.base + '/v1/diagnostics', {
          method: 'POST',
          headers: {
            Origin: 'https://studio.example.com',
            Cookie,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
      const report = { surface: 'studio', kind: 'error' };
      assert.equal((await send(report)).status, 401);
      const cookie = await fx.signIn('telemetry', 'telemetry@example.org');
      assert.equal((await send({ ...report, url: 'private' }, cookie)).status, 400);
      assert.equal((await send({ ...report, surface: 'worker' }, cookie)).status, 403);
      const result = await send(report, cookie);
      assert.equal(result.status, 202);
      assert.deepEqual(fx.reports, [{ id: result.headers.get('X-Gloss-Request-Id'), report }]);
    });

    it('reports health features and enforces strict CORS allow-list', async () => {
      const res = await fetch(`${fx.base}/v1/health`, {
        headers: { Origin: 'https://studio.example.com' },
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('access-control-allow-origin'), 'https://studio.example.com');
      const body = (await res.json()) as { ok: boolean; features: Record<string, boolean> };
      assert.equal(body.ok, true);
      assert.equal(body.features.encryptedVaultSync, true);
      assert.equal(body.features.libraryRecords, true);
      assert.equal(body.features.aiCoach, true);
      assert.equal(body.features.speechAssessment, true);

      const evil = await fetch(`${fx.base}/v1/auth/google/start`, {
        method: 'POST',
        headers: { Origin: 'https://evil.example.net' },
      });
      assert.equal(evil.status, 403);
    });

    it('denies cookie writes with a missing origin and rejects unexpected media types', async () => {
      const Cookie = await fx.signIn('origin-user', 'origin@example.com');
      const missing = await fetch(`${fx.base}/v1/auth/logout`, {
        method: 'POST',
        headers: { Cookie },
      });
      assert.equal(missing.status, 403);
      const me = await fetch(`${fx.base}/v1/auth/me`, { headers: { Cookie } });
      assert.equal(me.status, 200);
      const wrongType = await fetch(`${fx.base}/v1/vault`, {
        method: 'PUT',
        headers: {
          Cookie,
          Origin: 'https://studio.example.com',
          'Content-Type': 'application/json-extra',
        },
        body: '{}',
      });
      assert.equal(wrongType.status, 415);
    });

    it('limits account key delivery to active sessions and binds the wrapped key to its owner', async () => {
      const endpoint = fx.base + '/v1/library/access';
      const first = await fx.signIn('key-one', 'one@example.test');
      const second = await fx.signIn('key-two', 'two@example.test');
      const get = (Cookie: string, Origin?: string) =>
        fetch(endpoint, { headers: { Cookie, ...(Origin ? { Origin } : {}) } });
      assert.equal((await fetch(endpoint)).status, 401);
      assert.equal((await get(first, 'https://unrelated.example')).status, 403);
      const res = await get(first);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      type Access = { secret: string; managedKey: string; ownerId: string };
      const a = (await res.json()) as Access;
      const b = (await (await get(second)).json()) as Access;
      assert.ok(a.secret && b.secret && a.secret !== b.secret);
      const put = (managedKey: string) =>
        fetch(fx.base + '/v1/library', {
          method: 'PUT',
          headers: {
            Cookie: first,
            Origin: fx.config.webOrigin,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            expectedVersion: 0,
            patch: { insert: [], remove: [] },
            envelope: {
              format: 'gloss-library',
              schemaVersion: 2,
              cipher: 'AES-256-GCM',
              ownerId: a.ownerId,
              managedKey,
              payload: {
                iv: randomBytes(12).toString('base64'),
                ciphertext: randomBytes(96).toString('base64'),
              },
            },
          }),
        });
      assert.equal((await put(b.managedKey)).status, 400);
      assert.equal((await put(a.managedKey)).status, 200);
      const stored = await fx.store.getLibrary(a.ownerId);
      assert.ok(stored && !JSON.stringify(stored).includes(a.secret));
      assert.ok(((await (await get(first)).json()) as Access).secret === a.secret);
      await fetch(fx.base + '/v1/auth/logout', {
        method: 'POST',
        headers: { Cookie: first, Origin: fx.config.webOrigin },
      });
      assert.equal((await get(first)).status, 401);
    });

    it('creates DB-backed revocable session via OAuth PKCE and invalidates immediately on logout', async () => {
      const cookie = await fx.signIn('sub-auth-test', 'alice@example.com');
      const me = await fetch(`${fx.base}/v1/auth/me`, { headers: { Cookie: cookie } });
      assert.equal(me.status, 200);
      const rawToken = cookie.split('=')[1];
      const active = await fx.store.getActiveSessionByHash(
        createHash('sha256').update(rawToken).digest(),
      );
      assert.ok(active);
      assert.deepEqual(await me.json(), {
        user: { id: active.user.id, email: 'alice@example.com' },
        browserSession: { id: active.session.id, expiresAt: active.session.expiresAt },
      });

      const logout = await fetch(`${fx.base}/v1/auth/logout`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: 'https://studio.example.com' },
      });
      assert.equal(logout.status, 200);

      const afterLogout = await fetch(`${fx.base}/v1/auth/me`, { headers: { Cookie: cookie } });
      assert.equal(afterLogout.status, 401);
    });

    it('stores E2EE vault headers, enforces optimistic locking (409), and isolates tenants', async () => {
      const alice = await fx.signIn('sub-alice', 'alice2@example.com');
      const bob = await fx.signIn('sub-bob', 'bob@example.com');

      function putVault(expectedVersion?: number, wrap = 'c') {
        return fetch(`${fx.base}/v1/vault`, {
          method: 'PUT',
          headers: {
            Cookie: alice,
            Origin: 'https://studio.example.com',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            expectedVersion,
            schemaVersion: 1,
            cipher: 'AES-256-GCM',
            kdfParams: { name: 'PBKDF2-SHA256', iterations: 600_000, salt: 'a'.repeat(24) },
            passphraseWrap: { iv: 'b'.repeat(16), ciphertext: wrap.repeat(64) },
            recoveryWrap: { iv: 'd'.repeat(16), ciphertext: 'e'.repeat(64) },
          }),
        });
      }
      assert.equal((await putVault(2)).status, 409);
      const created = await putVault();
      assert.equal(created.status, 200);
      assert.equal(((await created.json()) as { vault: { version: number } }).vault.version, 1);
      assert.equal((await putVault()).status, 409);
      const writers = await Promise.all([putVault(1, 'a'), putVault(1, 'b')]);
      assert.deepEqual(writers.map((r) => r.status).sort(), [200, 409]);
      assert.equal((await putVault(1, 'z')).status, 409);
      const read = (Cookie: string) => fetch(`${fx.base}/v1/vault`, { headers: { Cookie } });
      const { vault } = (await (await read(alice)).json()) as {
        vault: { version: number; passphraseWrap: { ciphertext: string } };
      };
      assert.equal(vault.version, 2);
      assert.equal(vault.passphraseWrap.ciphertext, (writers[0].ok ? 'a' : 'b').repeat(64));
      assert.deepEqual(await (await read(bob)).json(), { vault: null });

      const createRecord = await fetch(`${fx.base}/v1/records/word-1`, {
        method: 'PUT',
        headers: {
          Cookie: alice,
          Origin: 'https://studio.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          recordType: 'word',
          expectedVersion: 0,
          iv: 'f'.repeat(16),
          ciphertext: 'g'.repeat(40),
          deleted: false,
          updatedAtMs: 1000,
        }),
      });
      assert.equal(createRecord.status, 200);
      assert.equal(
        ((await createRecord.json()) as { record: { version: number } }).record.version,
        1,
      );

      // Concurrent stale write must return 409 Conflict instead of overwriting.
      const conflict = await fetch(`${fx.base}/v1/records/word-1`, {
        method: 'PUT',
        headers: {
          Cookie: alice,
          Origin: 'https://studio.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          recordType: 'word',
          expectedVersion: 0,
          iv: 'h'.repeat(16),
          ciphertext: 'i'.repeat(40),
          deleted: false,
          updatedAtMs: 1001,
        }),
      });
      assert.equal(conflict.status, 409);

      // Tenant isolation: Bob sees zero of Alice's records.
      const bobList = await fetch(`${fx.base}/v1/records`, { headers: { Cookie: bob } });
      assert.equal(bobList.status, 200);
      assert.equal(((await bobList.json()) as { records: unknown[] }).records.length, 0);
    });

    it('caches dictionary lookups, sends Wiktionary User-Agent, and enriches Datamuse relations', async () => {
      const first = await fetch(`${fx.base}/v1/dictionary/lucid`);
      assert.equal(first.status, 200);
      assert.equal(((await first.json()) as { cached: boolean }).cached, false);

      const second = await fetch(`${fx.base}/v1/dictionary/lucid`);
      assert.equal(second.status, 200);
      assert.equal(((await second.json()) as { cached: boolean }).cached, true);

      const wikt = await fetch(`${fx.base}/v1/dictionary/wiktword`);
      assert.equal(wikt.status, 200);
      assert.equal(((await wikt.json()) as { source: string }).source, 'wiktionary');

      const lex = await fetch(`${fx.base}/v1/dictionary/lucid/lexical`);
      assert.equal(lex.status, 200);
      const lexData = (await lex.json()) as {
        lexical: {
          synonyms: string[];
          antonyms: string[];
          rhymes: string[];
          relatedConcepts: string[];
        };
      };
      assert.deepEqual(lexData.lexical.synonyms, ['clear']);
      assert.deepEqual(lexData.lexical.antonyms, ['muddy']);
      assert.deepEqual(lexData.lexical.rhymes, ['druid']);
      assert.deepEqual(lexData.lexical.relatedConcepts, ['transparent']);
    });

    it('does not store misses, phrases or inexact results in the shared dictionary', async () => {
      for (const word of ['nomatch', 'short phrase', 'lucidity']) {
        const response = await fetch(fx.base + '/v1/dictionary/' + encodeURIComponent(word));
        assert.equal(response.status, 200);
        const item = (await response.json()) as { source: string; cached: boolean };
        assert.equal(item.cached, false);
        assert.equal(item.source, word === 'nomatch' ? 'not-found' : 'free-dictionary');
        assert.equal(await fx.store.getDictionaryCache(word), null);
      }
      for (const key of [
        '%ZZ',
        '12345',
        'a'.repeat(61),
        'one%20two%20three%20four%20five%20six%20seven',
      ]) {
        const response = await fetch(fx.base + '/v1/dictionary/' + key);
        assert.equal(response.status, 400);
      }
    });

    it('evaluates sentences and caches phraseology enrichment while enforcing daily AI quota', async () => {
      const cookie = await fx.signIn('sub-ai', 'ai@example.com');
      const evalRes = await fetch(`${fx.base}/v1/ai/evaluate-sentence`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: 'https://studio.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          word: 'lucid',
          definition: 'Clear and easy to understand.',
          sentence: 'Her explanation was lucid and concise.',
        }),
      });
      assert.equal(evalRes.status, 200);
      const evalBody = (await evalRes.json()) as {
        evaluation: { correctUsage: boolean };
        remainingToday: number;
      };
      assert.equal(evalBody.evaluation.correctUsage, true);
      assert.equal(evalBody.remainingToday, 1);

      const enrichRes = await fetch(`${fx.base}/v1/ai/enrich`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: 'https://studio.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ word: 'lucid', definition: 'Clear and easy to understand.' }),
      });
      assert.equal(enrichRes.status, 200);
      assert.equal(
        ((await enrichRes.json()) as { enrichment: { cefrLevel: string } }).enrichment.cefrLevel,
        'C1',
      );

      // Second uncached enrichment hits daily quota of 2 -> 429
      const overQuota = await fetch(`${fx.base}/v1/ai/evaluate-sentence`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: 'https://studio.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          word: 'deft',
          definition: 'Skillful and quick.',
          sentence: 'A deft edit fixed the sentence.',
        }),
      });
      assert.equal(overQuota.status, 429);
    });

    it('keeps custom definitions out of public enrichment results and bills each private request', async () => {
      const alice = await fx.signIn('sub-private', 'private@example.com');
      const bob = await fx.signIn('sub-public', 'public@example.com');
      const enrich = (Cookie: string, definition?: string) =>
        fetch(`${fx.base}/v1/ai/enrich`, {
          method: 'POST',
          headers: {
            Cookie,
            Origin: 'https://studio.example.com',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ word: 'Lucid', definition }),
        });
      await fetch(`${fx.base}/v1/dictionary/lucid`);
      const personal = await enrich(alice, 'private phrase');
      assert.equal(personal.headers.get('cache-control'), 'no-store');
      assert.match(await personal.text(), /private phrase/);
      assert.equal((await fx.store.getDictionaryCache('lucid'))?.enrichmentJson, null);
      assert.equal(JSON.parse(String(fx.getLastFetch().init?.body)).store, false);
      const shared = await enrich(bob);
      assert.equal(shared.status, 200);
      assert.doesNotMatch(await shared.text(), /private phrase/);
      assert.match(String(fx.getLastFetch().init?.body), /Clear and easy to understand/);
      const personalAgain = await enrich(alice, 'private phrase');
      assert.match(await personalAgain.text(), /private phrase/);
      assert.equal((await enrich(alice, 'private phrase')).status, 429);
      const cached = (await (await enrich(bob)).json()) as {
        cached: boolean;
        enrichment: { speakingPrompt: string };
      };
      assert.equal(cached.cached, true);
      assert.doesNotMatch(cached.enrichment.speakingPrompt, /private phrase/);
      assert.equal((await enrich(alice, '   ')).status, 400);
    });

    it('measures PCM duration before accepting audio and reserving seconds', async () => {
      const Cookie = await fx.signIn('sub-speech', 'speech@example.com');
      const assess = (
        audio: Buffer,
        durationSeconds?: number,
        mimeType = 'audio/wav',
        extra = '',
      ) =>
        fetch(`${fx.base}/v1/speech/assess`, {
          method: 'POST',
          headers: {
            Cookie,
            Origin: 'https://studio.example.com',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            referenceText: 'lucid',
            mimeType,
            durationSeconds,
            audioBase64: audio.toString('base64') + extra,
          }),
        });
      const six = pcmWav(16_000 * 6);
      assert.equal((await assess(six, 6, 'text/plain')).status, 400);
      assert.equal((await assess(Buffer.alloc(100))).status, 400);
      assert.equal((await assess(six, 1)).status, 400);
      assert.equal((await assess(six, 6, 'audio/wav', '!')).status, 400);
      const stereo = pcmWav(1000);
      stereo.writeUInt16LE(2, 22);
      assert.equal((await assess(stereo)).status, 400);
      assert.equal((await assess(six.subarray(0, six.length - 2))).status, 400);
      assert.equal((await assess(pcmWav(16_000 * 30 + 1))).status, 400);
      assert.equal((await assess(pcmWav(16_000 * 40))).status, 413);
      // Even the first request must fit the ten-second daily quota.
      assert.equal((await assess(pcmWav(16_000 * 11))).status, 429);
      const okRes = await assess(six);
      assert.equal(okRes.status, 200);
      const body = (await okRes.json()) as {
        assessment: {
          overallScore: number;
          words: Array<{ phonemes: Array<{ phoneme: string }> }>;
        };
        remainingSecondsToday: number;
      };
      assert.equal(body.assessment.overallScore, 92);
      assert.equal(body.assessment.words[0].phonemes[0].phoneme, 'l');
      assert.equal(body.remainingSecondsToday, 4);
      const sent = fx.getLastFetch().init;
      assert.match(new Headers(sent?.headers).get('content-type') ?? '', /audio\/wav/);
      assert.ok(Buffer.isBuffer(sent?.body) && sent.body.every((byte) => byte === 0));
      assert.equal((await assess(pcmWav(16_000 * 4 + 1))).status, 429);
      assert.equal((await assess(pcmWav(16_000 * 4), 4)).status, 200);
    });

    it('wipes the submitted PCM buffer when the provider fails', async () => {
      let sent: Uint8Array | undefined;
      await assert.rejects(
        assessPronunciationEphemeral(
          {
            referenceText: 'lucid',
            mimeType: 'audio/wav',
            audioBase64: pcmWav(200).toString('base64'),
          },
          { key: 'fake', region: 'eastus', dailySecondsQuota: 10 },
          async (seconds) => ({ allowed: true, used: seconds }),
          async (_url, init) => {
            assert.ok(Buffer.isBuffer(init?.body));
            assert.equal(init.body.toString('ascii', 0, 4), 'RIFF');
            sent = init.body;
            throw new Error('Provider offline');
          },
        ),
        /Provider offline/,
      );
      assert.ok(sent && sent.every((byte) => byte === 0));
    });

    it('returns 503 configured:false when optional AI and speech keys are absent', async () => {
      const bare = await startFixture(createStore(), { OPENAI_API_KEY: '', AZURE_SPEECH_KEY: '' });
      try {
        const res = await fetch(`${bare.base}/v1/ai/evaluate-sentence`, {
          method: 'POST',
          headers: { Origin: 'https://studio.example.com', 'Content-Type': 'application/json' },
          body: '{}',
        });
        assert.equal(res.status, 503);
        assert.equal(((await res.json()) as { configured: boolean }).configured, false);

        const sp = await fetch(`${bare.base}/v1/speech/assess`, {
          method: 'POST',
          headers: { Origin: 'https://studio.example.com', 'Content-Type': 'application/json' },
          body: '{}',
        });
        assert.equal(sp.status, 503);
        assert.equal(((await sp.json()) as { configured: boolean }).configured, false);
      } finally {
        await bare.close();
      }
    });

    it('limits auth requests by the peer address regardless of forwarding headers', async () => {
      const time = Date.now() + 120_000;
      const isolated = await startFixture(createStore(), {}, () => time);
      try {
        for (let i = 0; i <= 20; i++) {
          const res = await fetch(`${isolated.base}/v1/auth/google/start`, {
            method: 'POST',
            headers: { Origin: 'https://studio.example.com', 'X-Forwarded-For': `192.0.2.${i}` },
          });
          assert.equal(res.status, i < 20 ? 200 : 429);
          await res.body?.cancel();
        }
      } finally {
        await isolated.close();
      }
    });
  });
}
