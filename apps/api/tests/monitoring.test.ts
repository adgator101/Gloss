import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { monitoring, metrics } from '../src/monitoring.ts';
import { requestTrace } from '../src/trace.ts';

const dsn = 'https://' + 'a'.repeat(32) + '@o1.ingest.us.sentry.io/42';

test('reporting defaults off and sends allowlisted envelopes without exception or request details', async () => {
  assert.equal(monitoring(), undefined);
  assert.throws(() => monitoring('https://unexpected.test/1'));
  const sent: string[] = [];
  const monitor = monitoring(dsn, async (url, init) => {
    assert.equal(String(url), 'https://o1.ingest.us.sentry.io/api/42/envelope/');
    sent.push(String(init?.body));
    return new Response();
  })!;
  const trace = requestTrace('GET', monitor.report);
  trace.failure('/v1/dictionary/private?email=private', 503);
  monitor.client('a'.repeat(20), { surface: 'extension', kind: 'rejection' });
  await setImmediate();
  assert.equal(sent.length, 2);
  assert.ok(sent[0].includes(trace.reference));
  assert.ok(sent[0].includes('/v1/dictionary/:word'));
  assert.doesNotMatch(sent.join(''), /private|email|Bearer|stacktrace|username|ingest/);
});
test('a failing sink is bounded and does not interrupt local performance counters', async () => {
  const monitor = monitoring(dsn, async () => {
    throw Error('offline');
  })!;
  for (let n = 0; n < 50; n++) monitor.client('a'.repeat(20), { surface: 'worker', kind: 'error' });
  await setImmediate();
  assert.equal(monitor.takeDropped(), 50);
  const stats = metrics();
  stats.record(200, 10);
  stats.record(500, 1010);
  assert.deepEqual(stats.flush(), {
    event: 'api_window',
    requests: 2,
    errors: 1,
    slow: 1,
    meanMs: 510,
  });
  assert.equal(stats.flush().requests, 0);
});
