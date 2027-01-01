import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { support, verifyStaff, type SupportAccess } from '../src/support/access.ts';
import { findEvent } from '../src/support/event.ts';

test('operations require an MFA grant, a live role, a case and the exact scope', async () => {
  const keys = await generateKeyPair('RS256');
  const audit: string[] = [];
  let calls = 0;
  const access: SupportAccess = {
    issuer: 'https://id.example.test',
    staff: ['staff1'],
    verify: createLocalJWKSet({ keys: [await exportJWK(keys.publicKey)] }),
    audit: async (...args) => {
      audit.push(args.join(' '));
      return true;
    },
    execute: async () => ++calls,
  };
  const sign = (amr: string[], expires = '5m') =>
    new SignJWT({ amr, scope: 'gloss:health' })
      .setIssuer(access.issuer)
      .setAudience('gloss-operations')
      .setSubject('staff1')
      .setIssuedAt()
      .setExpirationTime(expires)
      .setProtectedHeader({ alg: 'RS256' })
      .sign(keys.privateKey);
  const token = await sign(['mfa']);
  assert.equal((await verifyStaff(access, token)).actor, 'staff1');
  await assert.rejects(verifyStaff(access, await sign(['pwd'])));
  await assert.rejects(verifyStaff(access, await sign(['mfa'], '30m')));
  const run = (auth = token, action = 'health', ticket = 'CASE-42') =>
    support(access, auth, ticket, { action });
  assert.equal(await run(), 1);
  await assert.rejects(run(await sign(['pwd'])));
  await assert.rejects(run(await sign(['mfa'], '-1s')));
  await assert.rejects(run(token, 'health', 'private\nvalue'));
  await assert.rejects(
    support(access, token, 'CASE-42', { action: 'revoke-all', owner: crypto.randomUUID() }),
  );
  access.staff = [];
  await assert.rejects(run());
  assert.equal(calls, 1);
  assert.match(audit[0], /started$/);
  assert.match(audit[1], /finished$/);
  assert.ok(audit.slice(2).every((line) => line.endsWith('denied') && !line.includes('private')));
  access.staff = ['staff1'];
  access.audit = async () => false;
  await assert.rejects(run(), /limited/);
  assert.equal(calls, 1);
});

test('a support lookup returns only fresh, exact, sanitized fields', async () => {
  const reference = 'a'.repeat(20);
  const env = { GLOSS_SENTRY_PROJECT: 'example/gloss', GLOSS_SENTRY_READER: 'fixture' };
  const event = {
    eventID: reference.padEnd(32, '0'),
    dateCreated: new Date().toISOString(),
    context: {
      reference,
      method: 'GET',
      route: '/v1/dictionary/private',
      status: 500,
      durationMs: 7,
      email: 'private',
    },
    tags: ['private'],
  };
  const lookup = () => findEvent(reference, env, async () => Response.json(event));
  const result = await lookup();
  assert.ok(result && 'route' in result && result.route === '/v1/dictionary/:word');
  assert.doesNotMatch(JSON.stringify(result), /private|email|tags/);
  event.dateCreated = '2001-01-01';
  assert.equal(await lookup(), null);
  event.context.reference = 'b'.repeat(20);
  await assert.rejects(lookup());
});
