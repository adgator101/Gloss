import assert from 'node:assert/strict';
import { it } from 'node:test';
import { UserError, userMessage, referenceHeader } from '@gloss/core/errors';
import { api } from '../../../packages/account/src/account.ts';

it('only shows authored messages and server-generated reference formats', () => {
  assert.equal(userMessage(new Error('SQL details'), 'Try again.'), 'Try again.');
  assert.equal(userMessage(new UserError('Wait.', 'rate_limit', 'unsafe text'), ''), 'Wait.');
  assert.equal(
    userMessage(new UserError('Wait.', 'rate_limit', 'abcd'.repeat(5)), ''),
    'Wait. Reference ' + 'abcd'.repeat(5),
  );
});

it('distinguishes a legacy server from a rejected change', async (t) => {
  let libraryRecords = false;
  const mock = t.mock.method(globalThis, 'fetch', async (path: string) =>
    path.endsWith('/health')
      ? Response.json({ ok: true, features: { encryptedVaultSync: true, libraryRecords } })
      : Response.json({ error: 'sensitive details' }, { status: 400 }),
  );
  await assert.rejects(api('library', {}, undefined, 'PUT'), {
    code: 'server_update',
    retryable: true,
  });
  libraryRecords = true;
  await assert.rejects(api('library', {}, undefined, 'PUT'), {
    code: 'invalid_request',
    retryable: false,
  });
  assert.equal(mock.mock.callCount(), 4);
});

it('omits rejected bodies, HTML, exception text and developer instructions', async (t) => {
  const reference = 'abcd'.repeat(5);
  const cases = [
    [
      () =>
        Response.json(
          { error: 'private' },
          { status: 500, headers: { [referenceHeader]: reference } },
        ),
      'unavailable',
    ],
    [() => new Response('<html>private</html>'), 'invalid_reply'],
    [
      () => new Response('{private', { headers: { 'Content-Type': 'application/json' } }),
      'invalid_reply',
    ],
    [
      () => {
        throw new TypeError('private');
      },
      'offline',
    ],
    [
      () => {
        throw new DOMException('private', 'TimeoutError');
      },
      'timeout',
    ],
  ] as const;
  for (const [reply, code] of cases) {
    const mock = t.mock.method(globalThis, 'fetch', async () => reply());
    await assert.rejects(api('library'), (cause) => {
      assert.ok(cause instanceof UserError);
      assert.equal(cause.code, code);
      assert.equal(cause.retryable, true);
      assert.equal(cause.reference, code === 'unavailable' ? reference : undefined);
      assert.doesNotMatch(cause.message, /private|npm|repository|html/i);
      return true;
    });
    mock.mock.restore();
  }
});
