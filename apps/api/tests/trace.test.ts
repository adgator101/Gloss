import assert from 'node:assert/strict';
import { it } from 'node:test';
import { requestTrace, type FailureTrace } from '../src/trace.ts';

it('restricts dynamic paths, methods and routine signed-out probes', () => {
  const events: FailureTrace[] = [];
  const trace = requestTrace('PRIVATE', (event) => events.push(event));
  trace.failure('/v1/auth/me', 401);
  assert.equal(events.length, 0);
  trace.failure('/v1/dictionary/private-word/lexical', 500);
  trace.failure('/private-route', 404);
  assert.deepEqual(
    events.map((e) => [e.method, e.route]),
    [
      ['OTHER', '/v1/dictionary/:word'],
      ['OTHER', 'unknown'],
    ],
  );
  assert.notEqual(trace.reference, requestTrace().reference);
});

it('keeps a failing diagnostic sink out of the response path', () => {
  const trace = requestTrace('PUT', () => {
    throw new Error('sink unavailable');
  });
  assert.doesNotThrow(() => trace.failure('/v1/library', 500));
});
