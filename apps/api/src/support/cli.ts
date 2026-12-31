import { createRemoteJWKSet } from 'jose';
import { Pool } from 'pg';
import { databaseConfig } from '../database.ts';
import { support } from './access.ts';
import { findEvent } from './event.ts';

function required(key: string) {
  const value = process.env[key];
  if (!value) throw Error();
  return value;
}

async function main() {
  const issuer = required('GLOSS_STAFF_ISSUER');
  const keys = new URL(required('GLOSS_STAFF_JWKS'));
  if (
    keys.protocol !== 'https:' ||
    keys.origin !== new URL(issuer).origin ||
    keys.username ||
    keys.password
  )
    throw Error();
  const pool = new Pool(databaseConfig(required('GLOSS_SUPPORT_DATABASE_URL'), true, '1'));
  try {
    const role = await pool.query(
      "SELECT current_user='gloss_support' AND NOT has_table_privilege(current_user,'account_libraries','SELECT') AS allowed",
    );
    if (!role.rows[0]?.allowed) throw Error();
    const [ticket, action, owner, device, ...extra] = process.argv.slice(2);
    const input = {
      action,
      ...(owner ? (action === 'trace' ? { reference: owner } : { owner }) : {}),
      ...(device ? { device } : {}),
      ...(extra.length ? { invalid: true } : {}),
    };
    const result = await support(
      {
        issuer,
        verify: createRemoteJWKSet(keys),
        staff: required('GLOSS_STAFF_IDS').split(','),
        async audit(...args) {
          const { rows } = await pool.query(
            'SELECT gloss_ops.record_event($1,$2,$3,$4,$5) AS allowed',
            args,
          );
          return rows[0].allowed === true;
        },
        async execute(command) {
          if (command.action === 'trace') return findEvent(command.reference, process.env);
          if (command.action === 'health') {
            const { rows } = await pool.query(`SELECT relname, n_live_tup::bigint AS estimated_rows
           FROM pg_stat_user_tables WHERE schemaname='public' AND relname IN
           ('users','account_libraries','friendships','library_words','library_practice_sessions') ORDER BY relname`);
            return { database: 'reachable', estimates: rows };
          }
          const { rows } = await pool.query('SELECT gloss_ops.devices($1,$2,$3) AS result', [
            command.owner,
            command.action,
            command.action === 'revoke' ? command.device : null,
          ]);
          return rows[0].result;
        },
      },
      required('GLOSS_STAFF_TOKEN'),
      ticket ?? '',
      input,
    );
    console.log(JSON.stringify(result));
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error(
    'Operation unavailable or denied. Check the staff grant and audit trail before retrying.',
  );
  process.exitCode = 1;
});
