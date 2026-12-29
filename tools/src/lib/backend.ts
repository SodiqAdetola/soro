// The backend client for `soro` commands (contracts/backend-api.md; contracts/tools-cli.md).
// Every command that changes server state calls a backend function with the admin's own
// session, never the database directly. Configuration, from the environment:
//   SORO_BACKEND_URL, SORO_BACKEND_PUBLISHABLE_KEY  the project (public values);
//   SORO_ADMIN_ACCESS_TOKEN                         the admin's own access token (never stored).
// CI never has these (contracts/backend-api.md): no command that CI runs uses this module.
import { failed, UsageError, type Context, type Outcome } from './command.ts';

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** Edge Functions run in London, next to the database (research R-03). */
export const FUNCTION_REGION = 'eu-west-2';

export function backendFrom(ctx: Context) {
  const url = ctx.env.SORO_BACKEND_URL?.replace(/\/$/, '');
  const key = ctx.env.SORO_BACKEND_PUBLISHABLE_KEY;
  const token = ctx.env.SORO_ADMIN_ACCESS_TOKEN;
  if (!url || !key || !token) {
    throw new UsageError(
      'set SORO_BACKEND_URL, SORO_BACKEND_PUBLISHABLE_KEY and SORO_ADMIN_ACCESS_TOKEN',
    );
  }
  return { url, key, token };
}

export async function post(
  fetchFn: FetchFn,
  ctx: Context,
  path: string,
  body: unknown,
): Promise<{ ok: true; data: unknown } | { ok: false; outcome: Outcome }> {
  const b = backendFrom(ctx);
  let res: Response;
  try {
    res = await fetchFn(`${b.url}${path}`, {
      method: 'POST',
      headers: {
        apikey: b.key,
        authorization: `Bearer ${b.token}`,
        'content-type': 'application/json',
        ...(path.startsWith('/functions/') ? { 'x-region': FUNCTION_REGION } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    return { ok: false, outcome: failed('NETWORK', (e as Error).message) };
  }
  const data = (await res.json().catch(() => null)) as {
    error?: { code?: string };
    message?: string;
  } | null;
  if (res.ok) return { ok: true, data };
  // Edge Functions: {error: {code}}; RPCs through PostgREST: {message: <code>}.
  const code = data?.error?.code ?? data?.message ?? `HTTP_${res.status}`;
  return { ok: false, outcome: failed(code, `the backend refused the request (${res.status})`) };
}

/** A PostgREST read of a table the admin's role may read (RLS applies). */
export async function get(
  fetchFn: FetchFn,
  ctx: Context,
  pathAndQuery: string,
): Promise<{ ok: true; data: unknown } | { ok: false; outcome: Outcome }> {
  const b = backendFrom(ctx);
  let res: Response;
  try {
    res = await fetchFn(`${b.url}${pathAndQuery}`, {
      method: 'GET',
      headers: { apikey: b.key, authorization: `Bearer ${b.token}` },
    });
  } catch (e) {
    return { ok: false, outcome: failed('NETWORK', (e as Error).message) };
  }
  const data = (await res.json().catch(() => null)) as { message?: string } | null;
  if (res.ok) return { ok: true, data };
  return {
    ok: false,
    outcome: failed(
      data?.message ?? `HTTP_${res.status}`,
      `the backend refused the request (${res.status})`,
    ),
  };
}

/** The most rows PostgREST returns at once (`max_rows` in backend/supabase/config.jsonc). */
export const PAGE_ROWS = 1000;

/** Every row of a read, page by page: one request alone silently stops at PAGE_ROWS. The query must
 * have an `order` that no two rows share. */
export async function getAll(
  fetchFn: FetchFn,
  ctx: Context,
  pathAndQuery: string,
): Promise<{ ok: true; data: unknown[] } | { ok: false; outcome: Outcome }> {
  const rows: unknown[] = [];
  for (;;) {
    const r = await get(
      fetchFn,
      ctx,
      rows.length ? `${pathAndQuery}&offset=${rows.length}` : pathAndQuery,
    );
    if (!r.ok) return r;
    const page = r.data as unknown[];
    rows.push(...page);
    if (page.length < PAGE_ROWS) return { ok: true, data: rows };
  }
}

/** Uploads one file to a private Storage bucket with the admin's own session (RLS applies:
 * only an admin may write the `packs` bucket). Overwrites an unreleased object. */
export async function upload(
  fetchFn: FetchFn,
  ctx: Context,
  bucket: string,
  objectPath: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<{ ok: true } | { ok: false; outcome: Outcome }> {
  const b = backendFrom(ctx);
  const url = `${b.url}/storage/v1/object/${bucket}/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: {
        apikey: b.key,
        authorization: `Bearer ${b.token}`,
        'content-type': contentType,
        'x-upsert': 'true',
      },
      body: bytes as unknown as NonNullable<RequestInit['body']>,
    });
  } catch (e) {
    return { ok: false, outcome: failed('NETWORK', (e as Error).message) };
  }
  if (res.ok) return { ok: true };
  return {
    ok: false,
    outcome: failed('UPLOAD_FAILED', `${bucket}/${objectPath} was refused (${res.status})`),
  };
}
