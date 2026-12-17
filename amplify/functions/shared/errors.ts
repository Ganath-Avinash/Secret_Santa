import type { ApiErrorCode } from '../../../src/domain/types';

export type ErrorCode = ApiErrorCode | 'INTERNAL';

export const STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID: 400,
  CONFLICT: 409,
  NO_VALID_DRAW: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

/** An error the caller may see. The message is written for people and never holds private data. */
export class HttpError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'HttpError';
    this.code = code;
  }
  get status(): number {
    return STATUS_BY_CODE[this.code];
  }
}

/** Thrown by a Store when a conditional write is rejected (or a transaction is cancelled by a conflict). */
export class ConditionFailedError extends Error {
  constructor(message = 'condition failed') {
    super(message);
    this.name = 'ConditionFailedError';
  }
}

export const invalid = (m: string) => new HttpError('INVALID', m);
export const forbidden = (m = 'You do not have access to this.') => new HttpError('FORBIDDEN', m);
export const notFound = (m = 'Not found.') => new HttpError('NOT_FOUND', m);
export const conflict = (m: string) => new HttpError('CONFLICT', m);
