// A fake backend for `soro` commands that call backend functions: records each request and
// answers from a handler. No network (contracts/backend-api.md; CI has no backend credentials).
import type { FetchFn } from '../../src/lib/backend.ts';
import type { Io } from '../../src/cli.ts';

export const backendEnv = {
  SORO_BACKEND_URL: 'https://project.example',
  SORO_BACKEND_PUBLISHABLE_KEY: 'sb_publishable_x',
  SORO_ADMIN_ACCESS_TOKEN: 'admin-token',
};

const parseBody = (b: unknown): unknown => {
  if (b === undefined || b === null) return undefined;
  if (typeof b !== 'string') return b;
  try {
    return JSON.parse(b);
  } catch {
    return b;
  }
};

export type Call = { url: string; method: string; body: unknown };

/** A request's headers, lower-cased. */
export type Headers = Record<string, string>;

export function fakeBackend(
  handler: (call: Call, headers: Headers) => { status?: number; body: unknown } = () => ({
    body: null,
  }),
) {
  const calls: Call[] = [];
  /** Each call's headers, in the same order as `calls`. */
  const headers: Headers[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    const call = {
      url,
      method: init.method ?? 'GET',
      body: parseBody(init.body),
    };
    const sent = Object.fromEntries(
      Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    );
    calls.push(call);
    headers.push(sent);
    const r = handler(call, sent);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  };
  return { calls, headers, fetchFn };
}

export function captureIo() {
  const out: string[] = [];
  const io: Io = { out: (s) => out.push(s), err: () => {} };
  return {
    io,
    last: () => JSON.parse(out[out.length - 1]!) as Printed,
  };
}

/** A command's outcome as `--json` prints it. */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Printed = { ok: boolean; data?: any; errors: any[]; warnings?: any[] };
/* eslint-enable @typescript-eslint/no-explicit-any */
