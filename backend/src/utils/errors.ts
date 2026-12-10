/**
 * Log the full PostgREST error to the server logs (Render logs in
 * production) BEFORE a service throws a generic 500 ApiError.
 * The public API response stays generic (no internals leaked to
 * the client); this line is the only place the real database
 * error — message, PostgREST code, details, hint — is visible,
 * so a 500 can actually be diagnosed from the logs.
 * Safe to call with null/undefined (no-op).
 */
export function logSupabaseError(context: string, error: unknown): void {
  if (!error || typeof error !== 'object') return;
  const e = error as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
  console.error(`[FixMe] ${context} — Supabase error:`, {
    message: typeof e.message === 'string' ? e.message : String(e.message ?? ''),
    code: e.code ?? null,
    details: e.details ?? null,
    hint: e.hint ?? null,
  });
}

/** Application error with an HTTP status. Services throw this;
 * the error-handling middleware turns it into a JSON response.
 * Never leak stack traces or database internals to clients. */
export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }

  static badRequest(message: string, code = 'BAD_REQUEST'): ApiError {
    return new ApiError(400, code, message);
  }

  static unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED'): ApiError {
    return new ApiError(401, code, message);
  }

  static forbidden(message = 'You do not have permission to do that', code = 'FORBIDDEN'): ApiError {
    return new ApiError(403, code, message);
  }

  static notFound(message = 'Not found', code = 'NOT_FOUND'): ApiError {
    return new ApiError(404, code, message);
  }

  static conflict(message: string, code = 'CONFLICT'): ApiError {
    return new ApiError(409, code, message);
  }

  static unprocessable(message: string, code = 'UNPROCESSABLE'): ApiError {
    return new ApiError(422, code, message);
  }
}
