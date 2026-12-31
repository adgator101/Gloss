import { jwtVerify, type JWTVerifyGetKey } from 'jose';
import * as z from 'zod/mini';

const reference = z.string().check(z.regex(/^[a-f0-9]{20}$/));
export const operation = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('health') }),
  z.strictObject({ action: z.literal('trace'), reference }),
  z.strictObject({ action: z.literal('sessions'), owner: z.uuid() }),
  z.strictObject({ action: z.literal('revoke'), owner: z.uuid(), device: z.uuid() }),
  z.strictObject({ action: z.literal('revoke-all'), owner: z.uuid() }),
]);
export type Operation = z.infer<typeof operation>;
type Outcome = 'denied' | 'started' | 'finished' | 'failed';
export interface SupportAccess {
  issuer: string;
  verify: JWTVerifyGetKey;
  staff: string[];
  audit: (
    actor: string,
    ticket: string,
    action: string,
    target: string,
    result: Outcome,
  ) => Promise<boolean>;
  execute: (command: Operation) => Promise<unknown>;
}

export async function support(
  access: SupportAccess,
  token: string,
  ticket: string,
  input: unknown,
) {
  const parsed = operation.safeParse(input);
  const request = parsed.data;
  const target =
    request && 'reference' in request
      ? request.reference
      : request && 'owner' in request
        ? request.owner + (request.action === 'revoke' ? '/' + request.device : '')
        : '-';
  const incident = /^CASE-[0-9]{1,12}$/.test(ticket) ? ticket : '-';
  let actor = 'unknown';
  const record = (outcome: Outcome) =>
    access.audit(actor, incident, request?.action ?? 'invalid', target, outcome);
  try {
    const { payload } = await jwtVerify(token, access.verify, {
      issuer: access.issuer,
      audience: 'gloss-operations',
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'iat', 'exp'],
      maxTokenAge: 600,
    });
    if (payload.sub && /^[a-zA-Z0-9_-]{1,80}$/.test(payload.sub)) actor = payload.sub;
    if (
      !request ||
      incident === '-' ||
      actor === 'unknown' ||
      !access.staff.includes(actor) ||
      !Array.isArray(payload.amr) ||
      !payload.amr.includes('mfa') ||
      !payload.exp ||
      !payload.iat ||
      payload.exp - payload.iat > 600 ||
      typeof payload.scope !== 'string' ||
      !payload.scope.split(' ').includes('gloss:' + request.action)
    )
      throw Error();
  } catch {
    await record('denied');
    throw Error('Staff authorization denied.');
  }
  if (!(await record('started'))) throw Error('Operation rate limited.');
  let response: unknown;
  try {
    response = await access.execute(request);
  } catch {
    await record('failed');
    throw Error('Support operation failed. Verify the outcome before repeating.');
  }
  await record('finished');
  return response;
}
