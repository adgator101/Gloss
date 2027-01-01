import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { auditedOperation } from './access.ts';
import { operations, SetupError } from './operations.ts';

function workstation() {
  const { username, uid } = userInfo();
  if (
    process.platform !== 'linux' ||
    uid <= 0 ||
    !/^[\w.-]+$/.test(username) ||
    (process.env.NODE_ENV && process.env.NODE_ENV !== 'development') ||
    Object.keys(process.env).some(
      (k) =>
        k.startsWith('GLOSS_STAFF_') ||
        k === 'GLOSS_SUPPORT_DATABASE_URL' ||
        k === 'DATABASE_URL' ||
        k.startsWith('PG'),
    )
  )
    throw new SetupError(
      'Use a clean local development shell without database or staff variables.',
    );
  const root = join(
    process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'),
    'gloss-studio',
  );
  const data = join(root, 'postgres');
  const checkPrivate = (path: string) => {
    const stat = lstatSync(path);
    if (!stat.isDirectory() || stat.uid !== uid || stat.mode & 0o077)
      throw new SetupError('Expected private Gloss directories owned by this user.');
  };
  checkPrivate(root);
  checkPrivate(data);
  const lines = readFileSync(join(data, 'postmaster.pid'), 'utf8').split('\n');
  const host = lines[4];
  if (
    lines[1] !== data ||
    lines[3] !== '5432' ||
    !/^\/tmp\/gloss-dev-[a-zA-Z0-9]+$/.test(host) ||
    lines[7]?.trim() !== 'ready'
  )
    throw new SetupError('Start the private Gloss database with npm run dev.');
  checkPrivate(host);
  if (readFileSync(join(data, 'pg_hba.conf'), 'utf8').trim() !== 'local all all peer map=gloss')
    throw new SetupError('The local database must use workstation peer authentication.');
  return {
    username,
    uid,
    data,
    options: {
      host,
      port: 5432,
      database: 'postgres',
      ssl: false,
      max: 1,
      connectionTimeoutMillis: 3000,
      statement_timeout: 10000,
    },
  };
}

export async function installLocalSupport() {
  const { username, data, options } = workstation();
  const owner = new Pool({ ...options, user: 'gloss_migration' });
  try {
    const role = await owner.query(
      `SELECT current_setting('data_directory')=$1 AND current_setting('listen_addresses')=''
       AND current_setting('ident_file')=$2 AND current_setting('hba_file')=$3
       AND inet_server_addr() IS NULL AND current_user='gloss_migration' AS safe`,
      [data, join(data, 'pg_ident.conf'), join(data, 'pg_hba.conf')],
    );
    if (!role.rows[0]?.safe)
      throw new SetupError('Expected the private Gloss workstation database.');
    const file = join(data, 'pg_ident.conf');
    const mapping = 'gloss ' + username + ' gloss_support\n';
    const base = ['gloss_runtime', 'gloss_migration']
      .map((name) => 'gloss ' + username + ' ' + name + '\n')
      .join('');
    const existing = readFileSync(file, 'utf8');
    if (lstatSync(file).isSymbolicLink() || (existing !== base && existing !== base + mapping))
      throw new SetupError('Unexpected local role mapping. Check pg_ident.conf.');
    const sql = readFileSync(new URL('../../../../ops/support.sql', import.meta.url), 'utf8');
    await owner.query(`DO $$ BEGIN
      IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='gloss_support') THEN
        CREATE ROLE gloss_support LOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
      ELSIF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='gloss_support' AND rolcanlogin AND NOT
        (rolsuper OR rolinherit OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
        AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=pg_roles.oid)) THEN
        RAISE EXCEPTION 'Unsafe support role';
      END IF;
    END $$;`);
    await owner.query(sql);
    if (existing === base) appendFileSync(file, mapping);
    await owner.query('SELECT pg_reload_conf()');
  } finally {
    await owner.end();
  }
}

export async function localRunner() {
  const { uid, options } = workstation();
  const pool = new Pool({ ...options, user: 'gloss_support' });
  pool.on('error', () => console.error('Local support connection lost.'));
  try {
    const access = await operations(pool);
    const until = Date.now() + 600000;
    const authorize = async () => {
      if (Date.now() >= until) throw Error();
      return {
        actor: 'workstation-' + uid,
        scopes: ['gloss:health', 'gloss:sessions', 'gloss:revoke', 'gloss:revoke-all'],
      };
    };
    return {
      expires: () => until,
      run: (ticket: string, input: unknown) => auditedOperation(access, authorize, ticket, input),
      close: () => pool.end(),
    };
  } catch (error) {
    await pool.end();
    if (error instanceof SetupError) throw error;
    throw new SetupError('Start npm run dev and run npm run ops:setup-local first.');
  }
}

if (import.meta.main) {
  try {
    await installLocalSupport();
    console.log('Local operator role installed. Run npm run ops:local in a private terminal.');
  } catch (error) {
    console.error(
      error instanceof SetupError
        ? error.message
        : 'Local setup failed. Start npm run dev and check the private database settings.',
    );
    process.exitCode = 1;
  }
}
