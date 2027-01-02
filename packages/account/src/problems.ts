import { failureCode, referenceHeader, UserError } from '@gloss/core/errors';

export class SignedOut extends UserError {
  development = false;
  needsLink = true;
  constructor(message = 'Sign in again to continue.') {
    super(message, 'signed_out');
  }
}

const messages = {
  signed_out: 'Sign in again to continue.',
  forbidden: 'Gloss could not verify your access. Sign in again.',
  missing: 'This service is unavailable. Refresh Gloss and try again.',
  timeout: 'Gloss took too long to respond. Try again.',
  conflict: 'Your wordbook changed on another device. Reload before saving.',
  limit: 'The encrypted wordbook exceeds the account size limit.',
  rate_limit: 'Too many requests. Wait a minute and try again.',
  unavailable: 'Gloss is temporarily unavailable. Try again in a moment.',
  invalid_request: 'Gloss couldn’t accept this change. Refresh and try again.',
};

export function connectionProblem(cause: unknown) {
  if (cause instanceof DOMException && cause.name === 'TimeoutError')
    return new UserError(messages.timeout, 'timeout');
  return new UserError('Cannot reach Gloss. Reconnect and try again.', 'offline');
}

export function responseProblem(response: Response, path: string) {
  const code = failureCode(response.status);
  const reference = response.headers.get(referenceHeader);
  if (path === 'auth/redeem' && [400, 401].includes(response.status))
    return new UserError(
      'This code is invalid, expired or already used. Get a new code in Account.',
      'invalid_request',
    );
  if (path === 'local/session' && [400, 401, 403].includes(response.status))
    return new UserError(
      'This sign-in link is invalid, expired or already used. Generate a new link.',
      code,
      reference,
    );
  if (code === 'signed_out') {
    const error = new SignedOut();
    error.development =
      ['localhost', '127.0.0.1'].includes(globalThis.location?.hostname) &&
      response.headers.get('X-Gloss-Development') === 'private-postgres' &&
      response.headers.get('X-Gloss-Google') !== 'enabled';
    return error;
  }
  return new UserError(messages[code], code, reference);
}

export async function readReply<T>(response: Response): Promise<T> {
  if (response.headers.get('content-type')?.includes('application/json')) {
    try {
      const value: unknown = await response.json();
      if (value && typeof value === 'object' && !Array.isArray(value)) return value as T;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError')
        throw connectionProblem(error);
    }
  }
  throw new UserError('Gloss sent an incomplete reply. Try again.', 'invalid_reply');
}
