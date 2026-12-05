// The backend transport (contracts/backend-api.md). It lives in `api/` because `backend/` names
// the server workspace. Postgres RPCs go to `/rest/v1/rpc/<name>` and Edge Functions to
// `/functions/v1/<name>`, with the learner's access token. Errors become a
// BackendError carrying the contract's code (`VALIDATION`, `FORBIDDEN`, ...) or `NETWORK`; the
// app shows the locale key, never server text (Principle V).
//
// The session comes from the identity bootstrap (T092), which registers its token provider here.
// Until then there is no token, `backend()` reports `NOT_SIGNED_IN`, and the app keeps working
// offline from installed packs; downloads and sync simply wait.
//
// Config: `extra.backendUrl` and `extra.backendPublishableKey` (app.config.ts, from
// SORO_BACKEND_URL and SORO_BACKEND_PUBLISHABLE_KEY). The publishable key is public by design.
import Constants from 'expo-constants';

export type BackendErrorCode =
  | 'RATE_LIMITED'
  | 'OFFLINE_REQUIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'BUDGET_EXCEEDED'
  | 'VALIDATION'
  | 'NETWORK'
  | 'NOT_SIGNED_IN'
  | 'NOT_CONFIGURED';

const CONTRACT_CODES = new Set<string>([
  'RATE_LIMITED',
  'OFFLINE_REQUIRED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'BUDGET_EXCEEDED',
  'VALIDATION',
]);

export class BackendError extends Error {
  constructor(
    readonly code: BackendErrorCode,
    /** From `error.retryAfterSeconds` on RATE_LIMITED (FR-043). */
    readonly retryAfterSeconds?: number,
    /** From `error.details`: issue paths and codes, never text (e.g. `invalid_code`). */
    readonly details?: { path?: string[]; code?: string }[],
  ) {
    super(code);
  }
}

export interface Backend {
  rpc<T>(name: string, args: Record<string, unknown>): Promise<T>;
  invoke<T>(fn: string, body: unknown): Promise<T>;
}

export type BackendConfig = { url: string; publishableKey: string };

/** Edge Functions run in London, next to the database (decided 2026-11-29, research R-03):
 * every invocation pins the region with `x-region`. Supabase does not fail over to another
 * region when one is pinned. Enforced by tools/tests/function-region.test.ts. */
export const FUNCTION_REGION = 'eu-west-2';
export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

let tokenProvider: (() => Promise<string | null>) | undefined;

/** Called by the identity bootstrap (T092) once a session exists. */
export function setAccessTokenProvider(provider: (() => Promise<string | null>) | undefined) {
  tokenProvider = provider;
}

export function configFromExpo(): BackendConfig | undefined {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  const url = extra.backendUrl;
  const publishableKey = extra.backendPublishableKey;
  return typeof url === 'string' && url && typeof publishableKey === 'string' && publishableKey
    ? { url: url.replace(/\/$/, ''), publishableKey }
    : undefined;
}

async function errorOf(res: Response): Promise<BackendError> {
  try {
    const body = (await res.json()) as {
      error?: { code?: unknown; retryAfterSeconds?: unknown; details?: unknown };
      message?: unknown;
    };
    // Edge Functions: {error: {code}}. RPCs via PostgREST: {message: <code>} (0004_sync_rpc.sql).
    const code = body?.error?.code ?? body?.message;
    if (typeof code === 'string' && CONTRACT_CODES.has(code)) {
      const retry = body?.error?.retryAfterSeconds;
      const details = body?.error?.details;
      return new BackendError(
        code as BackendErrorCode,
        typeof retry === 'number' ? retry : undefined,
        Array.isArray(details) ? (details as { path?: string[]; code?: string }[]) : undefined,
      );
    }
  } catch {
    // fall through
  }
  if (res.status === 401 || res.status === 403) return new BackendError('FORBIDDEN');
  if (res.status === 404) return new BackendError('NOT_FOUND');
  if (res.status === 429) return new BackendError('RATE_LIMITED');
  return new BackendError('NETWORK');
}

export function createBackend(
  config: BackendConfig,
  getToken: () => Promise<string | null>,
  fetchFn: FetchFn = (i, init) => fetch(i, init),
): Backend {
  const call = async <T>(
    path: string,
    body: unknown,
    extra: Record<string, string> = {},
  ): Promise<T> => {
    const token = await getToken();
    if (!token) throw new BackendError('NOT_SIGNED_IN');
    let res: Response;
    try {
      res = await fetchFn(`${config.url}${path}`, {
        method: 'POST',
        headers: {
          apikey: config.publishableKey,
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          ...extra,
        },
        body: JSON.stringify(body),
      });
    } catch {
      throw new BackendError('NETWORK');
    }
    if (!res.ok) throw await errorOf(res);
    return (await res.json()) as T;
  };
  return {
    rpc: (name, args) => call(`/rest/v1/rpc/${name}`, args),
    invoke: (fn, body) => call(`/functions/v1/${fn}`, body, { 'x-region': FUNCTION_REGION }),
  };
}

/** The app's backend, or an error code saying why there is none yet. */
export function backend(): Backend | BackendErrorCode {
  const config = configFromExpo();
  if (!config) return 'NOT_CONFIGURED';
  if (!tokenProvider) return 'NOT_SIGNED_IN';
  return createBackend(config, tokenProvider);
}
