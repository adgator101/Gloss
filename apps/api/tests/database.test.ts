import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PostgresApiStore, type SqlPool } from '../src/store.ts';

for (const rollbackFails of [false, true]) {
  test(
    rollbackFails
      ? 'discards connections after a failed rollback'
      : 'releases a connection after a successful rollback',
    async () => {
      const calls: string[] = [];
      const pool: SqlPool = {
        async query() {
          throw new Error('Missing transaction');
        },
        async connect() {
          return {
            async query(text) {
              calls.push(text);
              if (text.startsWith('SELECT set_config')) throw new Error('Scope failed');
              if (rollbackFails && text === 'ROLLBACK') throw new Error('Connection lost');
              return { rows: [], rowCount: 0 };
            },
            release(discard) {
              calls.push(discard ? 'discard' : 'release');
            },
          };
        },
      };
      await assert.rejects(new PostgresApiStore(pool).getLibraryVersion('test'), /Scope failed/);
      assert.deepEqual(calls, [
        'BEGIN',
        'SELECT set_config($1, $2, true)',
        'ROLLBACK',
        rollbackFails ? 'discard' : 'release',
      ]);
    },
  );
}
