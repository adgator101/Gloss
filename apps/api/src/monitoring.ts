import { failureCode } from '@gloss/core/errors';
import { routeName, type FailureTrace } from './trace.ts';

export type ClientFailure = {
  surface: 'studio' | 'extension' | 'worker';
  kind: 'error' | 'rejection';
};

export function safeFailure(event: FailureTrace) {
  if (
    !/^[a-f0-9]{20}$/.test(event.reference) ||
    !Number.isInteger(event.status) ||
    event.status < 400 ||
    event.status > 599 ||
    !Number.isSafeInteger(event.durationMs) ||
    event.durationMs < 0
  )
    return;
  return {
    reference: event.reference,
    route: routeName(event.route),
    method: ['GET', 'POST', 'PUT', 'OPTIONS'].includes(event.method) ? event.method : 'OTHER',
    status: event.status,
    code: failureCode(event.status),
    durationMs: event.durationMs,
  };
}

export function monitoring(dsn?: string, post = fetch) {
  if (!dsn) return;
  const url = new URL(dsn);
  if (
    url.protocol !== 'https:' ||
    !/^o\d+\.ingest(?:\.[a-z]+)?\.sentry\.io$/.test(url.hostname) ||
    url.port ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/[0-9]+$/.test(url.pathname) ||
    !/^\w{16,64}$/.test(url.username)
  )
    throw new Error('Invalid hosted Sentry DSN.');
  const endpoint = url.origin + '/api' + url.pathname + '/envelope/';
  let active = 0,
    remaining = 30,
    dropped = 0,
    reset = Date.now() + 60000;
  function deliver(reference: string, message: string, extra: Record<string, number | string>) {
    if (Date.now() >= reset) {
      remaining = 30;
      reset = Date.now() + 60000;
    }
    if (active >= 4 || remaining <= 0) {
      dropped++;
      return;
    }
    remaining--;
    active++;
    const event_id = reference.padEnd(32, '0');
    const body =
      [
        { event_id, sent_at: new Date().toISOString() },
        { type: 'event' },
        {
          event_id,
          platform: 'node',
          level: 'error',
          timestamp: Date.now() / 1000,
          message,
          fingerprint: [message],
          extra,
        },
      ]
        .map((value) => JSON.stringify(value))
        .join('\n') + '\n';
    void Promise.resolve()
      .then(() =>
        post(endpoint, {
          method: 'POST',
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(2500),
          headers: {
            'Content-Type': 'application/x-sentry-envelope',
            'X-Sentry-Auth': 'Sentry sentry_version=7, sentry_key=' + url.username,
          },
        }),
      )
      .then(async (response) => {
        if (!response.ok) dropped++;
        await response.body?.cancel();
      })
      .catch(() => {
        dropped++;
      })
      .finally(() => {
        active--;
      });
  }
  return {
    report(event: FailureTrace) {
      const clean = safeFailure(event);
      if (!clean) return;
      console.warn(
        JSON.stringify({ event: 'request_failed', timestamp: new Date().toISOString(), ...clean }),
      );
      if (clean.status >= 500)
        deliver(
          clean.reference,
          'API ' + clean.method + ' ' + clean.route + ' ' + clean.status,
          clean,
        );
    },
    client(reference: string, { surface, kind }: ClientFailure) {
      if (
        !/^[a-f0-9]{20}$/.test(reference) ||
        !['studio', 'extension', 'worker'].includes(surface) ||
        !['error', 'rejection'].includes(kind)
      )
        return;
      deliver(reference, 'Client ' + surface + ' ' + kind, { reference, surface, kind });
    },
    takeDropped() {
      const count = dropped;
      dropped = 0;
      return count;
    },
  };
}

export function metrics() {
  let count = 0,
    errors = 0,
    total = 0,
    slow = 0;
  return {
    record(status: number, elapsed: number) {
      count++;
      total += elapsed;
      if (status >= 500) errors++;
      if (elapsed >= 1000) slow++;
    },
    flush() {
      const sample = {
        event: 'api_window',
        requests: count,
        errors,
        slow,
        meanMs: count ? Math.round(total / count) : 0,
      };
      count = errors = slow = total = 0;
      return sample;
    },
  };
}
