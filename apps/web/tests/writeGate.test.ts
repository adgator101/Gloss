import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createWriteGate } from '../src/writeGate.ts';
it('does not queue stale writes and releases the gate after a failed save', async () => {
  const write = createWriteGate();
  let calls = 0;
  const attempt = async () => ++calls;
  const active = write(attempt);
  await assert.rejects(write(attempt), /in progress/);
  assert.equal(await active, 1);
  await assert.rejects(
    write(async () => {
      throw Error('conflict');
    }),
    /conflict/,
  );
  assert.equal(calls, 1);
  assert.equal(await write(attempt), 2);
});
