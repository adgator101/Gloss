import type { Pool } from 'pg';
import type { SupportAccess } from './access.ts';

export class SetupError extends Error {}

export async function operations(
  pool: Pick<Pool, 'query'>,
  trace?: (reference: string) => Promise<unknown>,
): Promise<Pick<SupportAccess, 'audit' | 'execute'>> {
  const role = await pool.query(`SELECT current_user='gloss_support'
      AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit)
      AND NOT has_schema_privilege(current_user,'public','CREATE')
      AND NOT has_schema_privilege(current_user,'gloss_ops','CREATE')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=r.oid)
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_class t WHERE t.relnamespace='public'::regnamespace AND t.relkind IN ('r','p','v','m')
        AND has_table_privilege(current_user,t.oid,'SELECT,INSERT,UPDATE,DELETE')
      ) AND has_table_privilege(current_user,'gloss_ops.minutes','SELECT')
      AND NOT has_table_privilege(current_user,'gloss_ops.audit','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AS allowed FROM pg_catalog.pg_roles r WHERE rolname=current_user`);
  if (!role.rows[0]?.allowed)
    throw new SetupError(
      'Use the restricted gloss_support role without direct account or audit table access.',
    );
  return {
    async audit(...args) {
      const { rows } = await pool.query(
        'SELECT gloss_ops.record_event($1,$2,$3,$4,$5) AS allowed',
        args,
      );
      return rows[0].allowed === true;
    },
    async execute(command) {
      if (command.action === 'trace') {
        if (!trace) throw Error('Trace unavailable.');
        return trace(command.reference);
      }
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
}
