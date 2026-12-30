import type { PoolConfig } from 'pg';

export function databaseConfig(connectionString: string, production: boolean): PoolConfig {
  const limits = {
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    idle_in_transaction_session_timeout: 15000,
  };
  if (!production) return { ...limits, connectionString };
  const url = new URL(connectionString);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.pathname.slice(1) ||
    url.searchParams.get('sslmode') !== 'verify-full' ||
    [...url.searchParams.keys()].some((key) => key !== 'sslmode') ||
    url.searchParams.getAll('sslmode').length !== 1
  ) {
    throw new Error('Set DATABASE_URL to a PostgreSQL TCP URL with sslmode=verify-full only.');
  }
  // Do not allow connection-string options to replace the verified TLS config.
  url.search = '';
  return { ...limits, connectionString: url.href, ssl: { rejectUnauthorized: true } };
}
