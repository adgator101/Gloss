import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ShortcutClaims } from '../src/services/shortcut.ts';

it('delivers a shortcut only once and only to the chosen tab', () => {
  const claims = new ShortcutClaims();
  const id = claims.begin(4, 0);
  assert.equal(claims.claim(undefined, id, 1), false);
  assert.equal(claims.claim(7, id, 2), false);
  assert.equal(claims.claim(4, id, 3), true);
  assert.equal(claims.claim(4, id, 4), false);
});

it('ignores expired shortcuts, superseded selections and messages from closed tabs', () => {
  const claims = new ShortcutClaims();
  const expired = claims.begin(4, 0);
  assert.equal(claims.claim(4, expired, 2000), false);
  const first = claims.begin(4, 2500);
  const second = claims.begin(4, 2501);
  assert.equal(claims.claim(4, first, 2502), false);
  assert.equal(claims.claim(4, second, 2502), true);
  const closed = claims.begin(1, 2503);
  claims.close(1);
  assert.equal(claims.claim(1, closed, 2504), false);
});
