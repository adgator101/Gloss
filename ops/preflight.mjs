import { loadConfig } from '../apps/api/src/config.ts';
import { databaseConfig } from '../apps/api/src/database.ts';
import { monitoring } from '../apps/api/src/monitoring.ts';
import { deploymentTarget } from './deploy.mjs';

// Never print thrown errors here. URL and provider errors may include credentials.
export function preflight(env, target = 'runtime') {
  const failures = [];
  function check(label, verify) {
    let valid;
    try {
      valid = verify();
    } catch {
      valid = false;
    }
    if (!valid) failures.push(label);
  }
  if (target === 'deploy') {
    check('GITHUB_SHA, GLOSS_STUDIO_ORIGIN or RENDER_DEPLOY_HOOK', () => deploymentTarget(env));
  } else if (target === 'runtime') {
    check(
      'NODE_ENV=production and GLOSS_SERVE_STUDIO=1',
      () => env.NODE_ENV === 'production' && env.GLOSS_SERVE_STUDIO === '1',
    );
    check('Exact matching HTTPS origins for API, web and Studio', () => {
      const origin = new URL(env.GLOSS_STUDIO_ORIGIN);
      return (
        origin.protocol === 'https:' &&
        [env.GLOSS_API_ORIGIN, env.GLOSS_WEB_ORIGIN, env.GLOSS_STUDIO_ORIGIN].every(
          (value) => value === origin.origin,
        )
      );
    });
    check(
      'Google credentials, session key and allowed origins',
      () => loadConfig({ ...env, NODE_ENV: 'production' }).google,
    );
    check('Independent persistent GLOSS_LIBRARY_KEY', () => loadConfig(env).libraryKey);
    check('Runtime DATABASE_URL with verified TLS and valid pool size', () => {
      const config = databaseConfig(env.DATABASE_URL, true, env.GLOSS_DB_POOL_SIZE);
      return new URL(config.connectionString).username === 'gloss_runtime';
    });
    check(
      'Remove deployment, staff, migration and backup credentials from the web service',
      () =>
        !Object.keys(env).some(
          (key) =>
            env[key] &&
            /^(?:GLOSS_STAFF_|GLOSS_SUPPORT_DATABASE_URL$|GLOSS_SENTRY_READER$|GLOSS_MIGRATION_URL$|RENDER_DEPLOY_HOOK$|PGPASSWORD$)/.test(
              key,
            ),
        ),
    );
    check(
      'Optional Sentry ingestion configuration',
      () => !env.GLOSS_SENTRY_DSN || monitoring(env.GLOSS_SENTRY_DSN),
    );
  } else failures.push('Expected runtime or deploy');
  return failures;
}
if (import.meta.main) {
  const failures = preflight(process.env, process.argv[2]);
  if (failures.length) {
    for (const label of failures) console.error('Check ' + label);
    process.exitCode = 1;
  } else
    console.log(
      'Configuration format checks passed. Connectivity and external credentials still need verification.',
    );
}
