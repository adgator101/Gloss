import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import * as z from 'zod/mini';
import type { ApiConfig } from './config.ts';

const firefoxOrigin =
  /^moz-extension:\/\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const proof = z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/));
export const pairRequest = z.strictObject({
  owner: z.optional(z.uuid()),
  installation: z.optional(
    z.strictObject({
      origin: z.string().check(z.regex(firefoxOrigin)),
      challenge: proof,
    }),
  ),
});
export const redeemRequest = z.strictObject({
  code: z.string().check(z.regex(/^[\w-]{32}$/)),
  verifier: z.optional(proof),
});

export function supportsInstallation(config: ApiConfig, origin: unknown): origin is string {
  return (
    typeof origin === 'string' &&
    firefoxOrigin.test(origin) &&
    (config.firefoxApproval || config.allowedOrigins.has(origin))
  );
}

// Firefox host permissions work without CORS. Only a cookie-free redemption
// or a scoped bearer can use this path. Never add an origin to the CORS list.
export function installationRequest(config: ApiConfig, req: IncomingMessage, path: string) {
  if (req.headers.cookie !== undefined || !supportsInstallation(config, req.headers.origin))
    return false;
  if (path === '/v1/auth/redeem') return req.method === 'POST' && !req.headers.authorization;
  return (
    (req.method === 'PUT' || req.method === 'POST') &&
    req.headers.authorization?.startsWith('Bearer fx.')
  );
}

export function sha256(value: string) {
  return createHash('sha256').update(value).digest();
}

// Session, pairing and installation digests are disjoint even if supplied
// with the same input. The database contains no Firefox installation IDs.
export function pairingHash(code: string, installation?: { origin: string; challenge: string }) {
  const input = installation
    ? JSON.stringify([code, installation.origin, installation.challenge])
    : code;
  return Buffer.concat([Buffer.from([1]), sha256(input)]);
}
export function installationHash(origin: string, token: string) {
  return Buffer.concat([Buffer.from([2]), sha256(JSON.stringify([origin, token]))]);
}
export function sessionHash(config: ApiConfig, req: IncomingMessage, token: string) {
  if (!token.startsWith('fx.')) return sha256(token);
  if (req.headers.cookie !== undefined || !req.headers.authorization) return null;
  // Firefox omits Origin on extension GET requests. Writes must always
  // match the browser's own Origin, regardless of custom headers.
  const origin =
    req.headers.origin ?? (req.method === 'GET' ? req.headers['x-gloss-installation'] : undefined);
  return supportsInstallation(config, origin) ? installationHash(origin, token) : null;
}
