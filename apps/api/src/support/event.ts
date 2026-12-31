import * as z from 'zod/mini';
import { routeName } from '../trace.ts';

const client = z.object({
  surface: z.enum(['studio', 'extension', 'worker']),
  kind: z.enum(['error', 'rejection']),
});
const api = z.object({
  route: z.string(),
  method: z.enum(['GET', 'POST', 'PUT', 'OPTIONS', 'OTHER']),
  status: z.int().check(z.minimum(500), z.maximum(599)),
  durationMs: z.int().check(z.nonnegative()),
});

export async function findEvent(reference: string, env: NodeJS.ProcessEnv, request = fetch) {
  const project = env.GLOSS_SENTRY_PROJECT;
  const token = env.GLOSS_SENTRY_READER;
  if (
    !project ||
    !token ||
    !/^[-a-z0-9]+\/[-a-z0-9]+$/.test(project) ||
    !/^([a-f0-9]{20})$/.test(reference)
  )
    throw Error();
  const id = reference.padEnd(32, '0');
  const response = await request(
    'https://sentry.io/api/0/projects/' + project + '/events/' + id + '/',
    {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw Error();
  const event = z.object({
    eventID: z.literal(id),
    dateCreated: z.string(),
    context: z.looseObject({ reference: z.literal(reference) }),
  });
  const raw = await response.json();
  const { dateCreated, context } = event.parse(raw);
  const date = Date.parse(dateCreated);
  if (!Number.isFinite(date) || date > Date.now() + 60000 || date < Date.now() - 7 * 86400000)
    return null;
  const failure = client.safeParse(context);
  if (failure.success) return { reference, ...failure.data, time: new Date(date).toISOString() };
  const details = api.parse(context);
  return {
    reference,
    ...details,
    route: routeName(details.route),
    time: new Date(date).toISOString(),
  };
}
