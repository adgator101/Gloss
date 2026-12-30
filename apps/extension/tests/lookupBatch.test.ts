import assert from 'node:assert/strict';
import { it } from 'node:test';
import { lookupBatch } from '../src/services/lookupBatch.ts';
import type { Area } from '../src/services/accountStorage.ts';
import { matchingContext } from '../src/services/selectionContext.ts';

it('drops unrelated and fused table fragments from navigation and previously saved reviews', () => {
  assert.equal(
    matchingContext('traversal', '…CAAlphabetically firstADDOnly unvisited neighbourDB…'),
    undefined,
  );
  assert.equal(matchingContext('art', 'The party went well.'), undefined);
  assert.equal(matchingContext('traversal', 'Graph traversal.'), 'Graph traversal.');
  assert.equal(
    matchingContext('traversal', 'ABOnly visitedNodeStartGoBackNext traversal'),
    undefined,
  );
  assert.equal(matchingContext('break the ice', 'We can break the ice.'), 'We can break the ice.');
});

const lookup = async (db: Area) => {
  const stored = await db.get('count');
  const count = Number(stored.count) + 1;
  await db.set({ count });
  return count;
};
it('combines concurrent lookups in order, respecting link changes and intervening mutations', async () => {
  const commits: Array<[string, number]> = [];
  let lock: Promise<unknown> = Promise.resolve();
  const queue = lookupBatch<number>((link, apply) => {
    const next = lock.then(() =>
      apply({
        async get() {
          return { count: 0 };
        },
        async set(changes) {
          commits.push([link, Number(changes.count)]);
        },
      }),
    );
    lock = next;
    return next;
  });
  const first = queue.add('one', lookup);
  const second = queue.add('one', lookup);
  queue.separate();
  const third = queue.add('one', lookup);
  const fourth = queue.add('two', lookup);
  assert.deepEqual(await Promise.all([first, second, third, fourth]), [1, 2, 1, 1]);
  assert.deepEqual(commits, [
    ['one', 2],
    ['one', 1],
    ['two', 1],
  ]);
});
it('does not acknowledge a failed batch or replay its state into a retry', async () => {
  let attempts = 0;
  const queue = lookupBatch<number>(async (_, apply) => {
    await Promise.resolve();
    return apply({
      async get() {
        return { count: 0 };
      },
      async set() {
        if (++attempts === 1) throw new Error('offline');
      },
    });
  });
  await Promise.all([
    assert.rejects(queue.add('one', lookup), /offline/),
    assert.rejects(queue.add('one', lookup), /offline/),
  ]);
  assert.equal(await queue.add('one', lookup), 1);
  assert.equal(attempts, 2);
});
