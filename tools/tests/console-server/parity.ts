// The parity harness (spec 002 T029; SC-005; research D16): runs a CLI command line through
// `main([...])` and the matching bridge request through the bridge, each against its own fresh
// copy of the same setup and a recording fake backend, and returns both sides' backend requests
// (method, URL, body, Authorization) and Outcome. A story's parity test asserts they are equal.
import type { Command } from '../../src/lib/command.ts';
import type { FetchFn } from '../../src/lib/backend.ts';
import { main } from '../../src/cli.ts';
import { OPERATIONS, type Operation, type Roots } from '../../src/console-server/routes.ts';
import { captureIo, type Call, type Headers } from '../helpers/fake-backend.ts';
import { fakeSupabase, reviewerToken, USERS } from './auth-fixtures.ts';
import { BACKEND_ENV, outcomeOf, repoRoot, testApi } from './bridge.ts';

export type Side = {
  outcome: { ok: boolean; data?: unknown; errors: unknown[]; warnings: unknown[] };
  /** Backend requests other than the bridge's own session checks. */
  calls: (Call & { authorization: string | undefined })[];
  status?: number;
};

const AUTH_PATHS = new Set(['/auth/v1/user', '/rest/v1/content_reviewers']);

/** A check run's ID ends in a random UUID (`check.<item>.v<n>.<uuid>`): the same on both sides
 * once that part is replaced. */
const stable = <T>(v: T): T =>
  JSON.parse(
    JSON.stringify(v).replace(
      /("runId":"[^"]*?)[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g,
      '$1<uuid>',
    ),
  ) as T;

function recorder(handler: (call: Call, headers: Headers) => { status?: number; body: unknown }) {
  const backend = fakeSupabase(USERS, (call, headers) => handler(call, headers));
  const calls = () =>
    backend.calls
      .map((c, i) => ({ ...c, authorization: backend.headers[i]!.authorization }))
      .filter((c) => !AUTH_PATHS.has(new URL(c.url).pathname));
  return { fetch: backend.fetchFn, calls };
}

const rootsEnv = (roots: Roots) => ({
  ...(roots.courses ? { SORO_COURSES_ROOT: roots.courses } : {}),
  ...(roots.drafts ? { SORO_DRAFTS_ROOT: roots.drafts } : {}),
  ...(roots.cache ? { SORO_AUDIO_CACHE: roots.cache } : {}),
});

export async function parity(opts: {
  /** The command line, without `--json`. */
  argv: string[];
  request: { method: 'GET' | 'POST'; path: string; body?: unknown };
  /** The commands, built with the side's fetch. */
  commands: (fetch: FetchFn) => Command[];
  /** Answers every backend request other than the session checks. */
  backend?: (call: Call, headers: Headers) => { status?: number; body: unknown };
  /** As `backend`, but made fresh for each side (for a backend that keeps state). */
  freshBackend?: () => (call: Call, headers: Headers) => { status?: number; body: unknown };
  /** A fresh copy of the roots (and any other state) for each side. */
  setup?: () => Roots;
  token?: string;
  operations?: readonly Operation[];
  env?: Record<string, string>;
  homeDir?: string;
}): Promise<{ cli: Side; bridge: Side }> {
  const token = opts.token ?? reviewerToken;
  const handler = () => opts.freshBackend?.() ?? opts.backend ?? (() => ({ body: null }));
  const homeDir = opts.homeDir ?? '/nonexistent-home';

  const cliRoots = opts.setup?.() ?? {};
  const cliBackend = recorder(handler());
  const io = captureIo();
  await main(
    [...opts.argv, '--json'],
    {
      repoRoot,
      env: { ...BACKEND_ENV, ...opts.env, ...rootsEnv(cliRoots), SORO_ADMIN_ACCESS_TOKEN: token },
      homeDir,
    },
    io.io,
    opts.commands(cliBackend.fetch),
  );
  const { command: _, ...cliOutcome } = io.last() as Side['outcome'] & { command: string };

  const bridgeRoots = opts.setup?.() ?? {};
  const bridgeBackend = recorder(handler());
  const api = testApi({
    fetch: bridgeBackend.fetch,
    commands: opts.commands(bridgeBackend.fetch),
    operations: opts.operations ?? OPERATIONS,
    roots: bridgeRoots,
    homeDir,
    ...(opts.env ? { env: opts.env } : {}),
  });
  const r = await api(opts.request.method, opts.request.path, token, opts.request.body);
  return {
    cli: { outcome: stable(cliOutcome), calls: stable(cliBackend.calls()) },
    bridge: {
      outcome: stable(outcomeOf(r)),
      calls: stable(bridgeBackend.calls()),
      status: r.status,
    },
  };
}

/** Replaces each side's own temporary paths with a placeholder, for comparing outcomes. */
export const withoutPaths = (value: unknown, ...roots: (string | undefined)[]): unknown =>
  JSON.parse(
    roots
      .filter((r): r is string => !!r)
      .reduce((s, r) => s.split(r).join('<root>'), JSON.stringify(value)),
  );
