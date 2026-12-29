export const referenceHeader = 'X-Gloss-Request-Id';

export function failureCode(status: number) {
  switch (status) {
    case 401:
      return 'signed_out';
    case 403:
      return 'forbidden';
    case 404:
      return 'missing';
    case 408:
    case 504:
      return 'timeout';
    case 409:
      return 'conflict';
    case 413:
      return 'limit';
    case 429:
      return 'rate_limit';
    default:
      return status >= 500 ? 'unavailable' : 'invalid_request';
  }
}

type Code =
  | ReturnType<typeof failureCode>
  | 'offline'
  | 'invalid_reply'
  | 'server_update'
  | 'local';

// Only use client-authored copy here. Never pass a response body or exception message.
export class UserError extends Error {
  readonly code: Code;
  readonly reference?: string;
  readonly retryable: boolean;

  constructor(message: string, code: Code = 'local', reference?: string | null) {
    super(message);
    this.name = 'UserError';
    this.code = code;
    if (reference && /^[a-f0-9]{20}$/.test(reference)) this.reference = reference;
    this.retryable = [
      'offline',
      'timeout',
      'unavailable',
      'rate_limit',
      'invalid_reply',
      'server_update',
    ].includes(code);
  }
}

export function userMessage(cause: unknown, fallback: string) {
  if (!(cause instanceof UserError)) return fallback;
  return cause.reference ? `${cause.message} Reference ${cause.reference}` : cause.message;
}
