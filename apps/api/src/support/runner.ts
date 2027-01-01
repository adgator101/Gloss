import { createRemoteJWKSet, decodeJwt } from 'jose';
import { Pool } from 'pg';
import { databaseConfig } from '../database.ts';
import { support, type SupportAccess } from './access.ts';
import { findEvent } from './event.ts';

function required(key: string) {
  const value = process.env[key];
  if (!value) throw Error();
  return value;
}

export async function openRunner() {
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
  pool.on('error', () => console.error('Support database connection lost.'));
  try {
    const role = await pool.query(
      "SELECT current_user='gloss_support' AND NOT has_table_privilege(current_user,'account_libraries','SELECT') AS allowed",
    );
    if (!role.rows[0]?.allowed) throw Error();
    const access: SupportAccess = {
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
          const buckets = await pool.query(`SELECT bucket, requests,failures,slow,elapsed_ms,dropped
              FROM gloss_ops.minutes WHERE bucket > date_trunc('minute',now())-interval '60 minutes'
              ORDER BY bucket`);
          return {
            database: 'reachable',
            estimates: rows,
            minutes: buckets.rows,
            asOf: new Date().toISOString(),
          };
        }
        const { rows } = await pool.query('SELECT gloss_ops.devices($1,$2,$3) AS result', [
          command.owner,
          command.action,
          command.action === 'revoke' ? command.device : null,
        ]);
        return rows[0].result;
      },
    };
    const token = required('GLOSS_STAFF_TOKEN');
    return {
      // This only shortens the local UI lifetime. Every operation verifies the signature and claims.
      expires: () => Math.min(Date.now() + 600000, Number(decodeJwt(token).exp) * 1000),
      run: (ticket: string, input: unknown) => support(access, token, ticket, input),
      close: () => pool.end(),
    };
  } catch (error) {
    await pool.end();
    throw error;
  }
}
