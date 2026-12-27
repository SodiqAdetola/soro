// The bridge's operations (spec 002 T025; contracts/local-api.md). Each is a method and path,
// its gateway (R: review-only, part of a future hosted ReviewGateway; O: owner-only, maintainer
// and local build only), zod schemas for its query and body, and a function that calls one or
// more existing `soro` commands' `run(values, ctx)` in-process. A command's `Outcome` is returned
// unchanged, so a refusal carries the same code as on the command line (FR-007).
//
// Every command runs with `ctx.env` a copy of the bridge's environment that carries the caller's
// own access token as SORO_ADMIN_ACCESS_TOKEN and the configured roots. The bridge's own
// environment never holds an access token, a provider key or AI_LIVE: a confirmed paid job adds
// those to its own context only (jobs.ts).
import { z } from 'zod';
import type { FetchFn } from '../lib/backend.ts';
import {
  UsageError,
  type Command,
  type Context,
  type Outcome,
  type Values,
} from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { refuse, requireMaintainer, type Auth, type Session } from './auth.ts';
import type { ApiHandler, ApiRequest, ApiResult } from './server.ts';

export type Gateway = 'R' | 'O';

export type Roots = { courses?: string; drafts?: string; cache?: string };

export type BridgeConfig = {
  /** repoRoot and homeDir as the CLI's; env is sanitised by `bridgeEnv`. */
  ctx: Context;
  commands: readonly Command[];
  auth: Auth;
  roots: Roots;
  fetch: FetchFn;
};

export type RunCommand = (
  name: string,
  values: Values,
  extraEnv?: Record<string, string>,
) => Promise<Outcome>;

export type OpArgs<B, Q> = {
  session: Session;
  /** The caller's access token, for commands only; never returned or stored. */
  token: string;
  params: Record<string, string>;
  body: B;
  query: Q;
  run: RunCommand;
  config: BridgeConfig;
};

export type Operation<B = unknown, Q = unknown> = {
  method: 'GET' | 'POST';
  /** With `:name` segments, e.g. `/courses/:courseId/status`. */
  path: string;
  gateway: Gateway;
  body?: z.ZodType<B>;
  query?: z.ZodType<Q>;
  handle(args: OpArgs<B, Q>): Promise<Outcome | ApiResult>;
};

/** Declares an operation with its body and query types inferred from the schemas. */
export const operation = <B = undefined, Q = undefined>(op: Operation<B, Q>) =>
  op as unknown as Operation;

const SECRET_ENV = /(^AI_LIVE$|_API_KEY$|^SORO_ADMIN_ACCESS_TOKEN$)/;

/** The environment every command starts from: the process's, without any access token,
 * provider key or AI_LIVE, with the configured roots. */
export function bridgeEnv(
  env: Record<string, string | undefined>,
  roots: Roots,
): Record<string, string | undefined> {
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => !SECRET_ENV.test(k)));
  if (roots.courses) out.SORO_COURSES_ROOT = roots.courses;
  if (roots.drafts) out.SORO_DRAFTS_ROOT = roots.drafts;
  if (roots.cache) out.SORO_AUDIO_CACHE = roots.cache;
  return out;
}

/** Runs a command as `main` would, mapping a usage error or a crash to the same codes. */
export function commandRunner(config: BridgeConfig, token: string): RunCommand {
  const base = bridgeEnv(config.ctx.env, config.roots);
  return async (name, values, extraEnv = {}) => {
    const command = config.commands.find((c) => c.name === name);
    if (!command) throw new Error(`no command ${name}`);
    const ctx: Context = {
      ...config.ctx,
      env: { ...base, SORO_ADMIN_ACCESS_TOKEN: token, ...extraEnv },
    };
    try {
      return await command.run(values, ctx);
    } catch (e) {
      const usage = e instanceof UsageError;
      return {
        ok: false,
        errors: [{ code: usage ? 'USAGE' : 'CRASH', message: (e as Error).message }],
        warnings: [],
      };
    }
  };
}

function match(pattern: string, path: string): Record<string, string> | undefined {
  const p = pattern.split('/').filter(Boolean);
  const s = path.split('/').filter(Boolean);
  if (p.length !== s.length) return undefined;
  const params: Record<string, string> = {};
  for (const [i, seg] of p.entries()) {
    let actual: string;
    try {
      actual = decodeURIComponent(s[i]!);
    } catch {
      return undefined;
    }
    if (seg.startsWith(':')) params[seg.slice(1)] = actual;
    else if (seg !== actual) return undefined;
  }
  return params;
}

const validationIssues = (where: 'body' | 'query', error: z.ZodError): Issue[] =>
  error.issues.map((i) => ({
    code: 'VALIDATION',
    path: [where, ...i.path.map(String)].join('.'),
    message: i.message,
  }));

/** The API handler: the reviewer's session, then the operation (after server.ts's checks). */
export function createApi(config: BridgeConfig, operations: readonly Operation[]): ApiHandler {
  return async (req: ApiRequest): Promise<ApiResult> => {
    const auth = await config.auth.authenticate(req.headers.authorization);
    if (!auth.ok) return { status: auth.status, body: auth.outcome };
    let found: { op: Operation; params: Record<string, string> } | undefined;
    for (const op of operations) {
      if (op.method !== req.method) continue;
      const params = match(op.path, req.path);
      if (params) {
        found = { op, params };
        break;
      }
    }
    if (!found) {
      const r = refuse(404, 'NOT_FOUND', 'No such operation.');
      return { status: r.status, body: r.outcome };
    }
    const { op, params } = found;
    if (op.gateway === 'O') {
      const refused = requireMaintainer(auth.session);
      if (refused) return { status: refused.status, body: refused.outcome };
    }
    const query = op.query
      ? op.query.safeParse(Object.fromEntries(req.query))
      : { success: true as const, data: undefined };
    const body = op.body
      ? op.body.safeParse(req.body ?? {})
      : { success: true as const, data: undefined };
    const issues = [
      ...(query.success ? [] : validationIssues('query', query.error)),
      ...(body.success ? [] : validationIssues('body', body.error)),
    ];
    if (issues.length) return { status: 400, body: { ok: false, errors: issues, warnings: [] } };
    const result = await op.handle({
      session: auth.session,
      token: auth.token,
      params,
      body: body.data,
      query: query.data,
      run: commandRunner(config, auth.token),
      config,
    });
    return 'status' in result ? result : { status: 200, body: result };
  };
}
