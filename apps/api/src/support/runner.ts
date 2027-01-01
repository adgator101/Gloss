import { createRemoteJWKSet } from 'jose';
import { Pool } from 'pg';
import { databaseConfig } from '../database.ts';
import { support, verifyStaff } from './access.ts';
import { findEvent } from './event.ts';
import { operations, SetupError } from './operations.ts';
export { SetupError };

const settings = [
  'GLOSS_SUPPORT_DATABASE_URL',
  'GLOSS_STAFF_ISSUER',
  'GLOSS_STAFF_JWKS',
  'GLOSS_STAFF_IDS',
  'GLOSS_STAFF_TOKEN',
] as const;

export function dashboardMode(env: NodeJS.ProcessEnv, live: boolean) {
  const development = !env.NODE_ENV || env.NODE_ENV === 'development';
  const configured = Object.keys(env).some(
    (key) =>
      key.startsWith('GLOSS_STAFF_') ||
      key === 'GLOSS_SUPPORT_DATABASE_URL' ||
      key === 'GLOSS_SENTRY_READER',
  );
  if (development && !live && !configured) return 'sample';
  const missing = settings.filter((key) => !env[key]?.trim());
  if (missing.length) throw new SetupError('Live dashboard requires ' + missing.join(', ') + '.');
  return 'live';
}

function required(key: (typeof settings)[number]) {
  const value = process.env[key];
  if (!value?.trim()) throw new SetupError('Missing ' + key + '.');
  return value;
}

export async function openRunner() {
  const issuer = required('GLOSS_STAFF_ISSUER');
  const jwks = required('GLOSS_STAFF_JWKS');
  const keys = URL.parse(jwks);
  const identity = URL.parse(issuer);
  if (
    !keys ||
    !identity ||
    identity.username ||
    identity.password ||
    keys.protocol !== 'https:' ||
    keys.origin !== identity.origin ||
    keys.username ||
    keys.password
  )
    throw new SetupError(
      'Check the staff issuer and JWKS URLs. Both must use the same HTTPS origin.',
    );
  const staff = required('GLOSS_STAFF_IDS')
    .split(',')
    .map((id) => id.trim());
  if (staff.some((id) => !/^[a-zA-Z0-9_-]{1,80}$/.test(id)))
    throw new SetupError('Check the staff ID allowlist.');
  const token = required('GLOSS_STAFF_TOKEN');
  let config;
  try {
    config = databaseConfig(required('GLOSS_SUPPORT_DATABASE_URL'), true, '1');
  } catch {
    throw new SetupError(
      'Check GLOSS_SUPPORT_DATABASE_URL. Use PostgreSQL with sslmode=verify-full.',
    );
  }
  const pool = new Pool(config);
  pool.on('error', () => console.error('Support database connection lost.'));
  try {
    const access = {
      issuer,
      verify: createRemoteJWKSet(keys),
      staff,
      ...(await operations(pool, (reference) => findEvent(reference, process.env))),
    };
    return {
      async expires() {
        try {
          return (await verifyStaff(access, token)).expires;
        } catch {
          throw new SetupError(
            'Cannot verify the staff grant. Check MFA, allowed ID, token expiry, scopes and issuer.',
          );
        }
      },
      run: (ticket: string, input: unknown) => support(access, token, ticket, input),
      close: () => pool.end(),
    };
  } catch (error) {
    await pool.end();
    if (error instanceof SetupError) throw error;
    throw new SetupError(
      'Cannot verify the support database. Check connectivity, TLS and support role setup.',
    );
  }
}
