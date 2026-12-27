// The backend error model (contracts/backend-api.md "Error model"; constitution Principle V).
// Every function returns `{error: {code, messageKey}}`. `messageKey` is a locale key the app
// translates; functions never return user-facing English.

export const ERROR_CODES = [
  'RATE_LIMITED',
  'OFFLINE_REQUIRED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'BUDGET_EXCEEDED',
  'VALIDATION',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

const STATUS: Record<ErrorCode, number> = {
  RATE_LIMITED: 429,
  OFFLINE_REQUIRED: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  BUDGET_EXCEEDED: 503,
  VALIDATION: 400,
};

/** The locale key for an error code, in frontend/locales/<locale>/errors.json. */
export const messageKeyFor = (code: ErrorCode) => `errors.backend.${code}`;

export class HttpError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly options: { status?: number; retryAfterSeconds?: number; details?: unknown } = {},
  ) {
    super(code);
  }
}

export type ErrorBody = {
  error: { code: ErrorCode; messageKey: string; retryAfterSeconds?: number; details?: unknown };
};

export function errorResponse(code: ErrorCode, options: HttpError['options'] = {}): Response {
  const body: ErrorBody = { error: { code, messageKey: messageKeyFor(code) } };
  if (options.retryAfterSeconds !== undefined)
    body.error.retryAfterSeconds = options.retryAfterSeconds;
  if (options.details !== undefined) body.error.details = options.details;
  const headers = new Headers({ 'content-type': 'application/json' });
  if (options.retryAfterSeconds !== undefined)
    headers.set('retry-after', String(options.retryAfterSeconds));
  return new Response(JSON.stringify(body), { status: options.status ?? STATUS[code], headers });
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

/** Wraps a handler so that a thrown HttpError becomes an error response. Anything else
 * propagates, so the platform logs it and returns a 500 without leaking details. */
export function withErrors(
  handler: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      return await handler(req);
    } catch (e) {
      if (e instanceof HttpError) return errorResponse(e.code, e.options);
      throw e;
    }
  };
}
