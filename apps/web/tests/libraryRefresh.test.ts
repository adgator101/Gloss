import assert from 'node:assert/strict';
import { it } from 'node:test';
import { isNewerRevision } from '../src/library.ts';

it('rejects a late refresh after a newer save, account switch or sign-out', () => {
  const requested = { ownerId: 'alice', version: 2 };
  const received = { ownerId: 'alice', version: 3 };
  assert.equal(isNewerRevision(requested, received), true);
  assert.equal(isNewerRevision(received, received), false);
  assert.equal(isNewerRevision({ ownerId: 'alice', version: 4 }, received), false);
  assert.equal(isNewerRevision({ ownerId: 'bob', version: 1 }, received), false);
  assert.equal(isNewerRevision(undefined, received), false);
});
