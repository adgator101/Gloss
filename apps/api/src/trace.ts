import { randomBytes } from 'node:crypto';
import { failureCode } from '@gloss/core/errors';

const routes = new Set([
  '/v1/health',
  '/v1/diagnostics',
  '/v1/friends',
  '/v1/devices',
  '/v1/auth/google/start',
  '/v1/auth/google/callback',
  '/v1/auth/pair',
  '/v1/auth/redeem',
  '/v1/auth/me',
  '/v1/auth/logout',
  '/v1/library',
  '/v1/library/access',
  '/v1/vault',
  '/v1/records',
  '/v1/ai/enrich',
  '/v1/ai/evaluate-sentence',
  '/v1/speech/assess',
]);

export function routeName(path: string) {
  if (routes.has(path)) return path;
  if (path.startsWith('/v1/records/')) return '/v1/records/:id';
  if (path.startsWith('/v1/dictionary/')) return '/v1/dictionary/:word';
  return 'unknown';
}

export type FailureTrace = {
  event: 'request_failed';
  timestamp: string;
  reference: string;
  route: string;
  method: string;
  status: number;
  code: ReturnType<typeof failureCode>;
  durationMs: number;
};

function logFailure(event: FailureTrace) {
  console.warn(JSON.stringify(event));
}

// Accept only the fields needed for correlation. Request objects, bodies and
// exceptions can contain credentials, identifiers or the learner's text.
export function requestTrace(method = '', report: (event: FailureTrace) => void = logFailure) {
  const start = performance.now();
  const reference = randomBytes(10).toString('hex');
  return {
    reference,
    failure(path: string, status: number) {
      if (status === 401 && path === '/v1/auth/me') return;
      const event: FailureTrace = {
        event: 'request_failed',
        timestamp: new Date().toISOString(),
        reference,
        route: routeName(path),
        method: ['GET', 'POST', 'PUT', 'OPTIONS'].includes(method) ? method : 'OTHER',
        status,
        code: failureCode(status),
        durationMs: Math.round(performance.now() - start),
      };
      try {
        report(event);
      } catch {
        // Diagnostics must never interrupt the response.
      }
    },
  };
}
