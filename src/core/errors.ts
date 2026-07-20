// Error model per spec §11.13. UI receives sanitized code+message only.

export const ErrorCodes = {
  ERR_VALIDATION: 'ERR_VALIDATION',
  ERR_PERMISSION_REQUIRED: 'ERR_PERMISSION_REQUIRED',
  ERR_PERMISSION_DENIED: 'ERR_PERMISSION_DENIED',
  ERR_DNR_COMPILE: 'ERR_DNR_COMPILE',
  ERR_DNR_QUOTA: 'ERR_DNR_QUOTA',
  ERR_DNR_REGEX_UNSUPPORTED: 'ERR_DNR_REGEX_UNSUPPORTED',
  ERR_STORAGE_READ: 'ERR_STORAGE_READ',
  ERR_STORAGE_WRITE: 'ERR_STORAGE_WRITE',
  ERR_IMPORT_INVALID: 'ERR_IMPORT_INVALID',
  ERR_IMPORT_TOO_LARGE: 'ERR_IMPORT_TOO_LARGE',
  ERR_SECRET_MISSING: 'ERR_SECRET_MISSING',
  ERR_TAB_NOT_FOUND: 'ERR_TAB_NOT_FOUND',
  ERR_UNSUPPORTED_URL: 'ERR_UNSUPPORTED_URL',
  ERR_CONFLICT: 'ERR_CONFLICT',
  ERR_UNKNOWN: 'ERR_UNKNOWN',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
}

/** Sanitize an arbitrary thrown value for transport to UI: never leak values/stack. */
export function sanitizeError(error: unknown): { code: ErrorCode; message: string } {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    return { code: ErrorCodes.ERR_UNKNOWN, message: error.message.slice(0, 300) };
  }
  return { code: ErrorCodes.ERR_UNKNOWN, message: 'Unexpected error' };
}
