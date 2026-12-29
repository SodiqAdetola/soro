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
import type { z } from 'zod';
import { UsageError, type Context, type Outcome } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { refuse, requireMaintainer } from './auth.ts';
import { createEstimateStore } from './estimates.ts';
import { createBuildStore, createJobRunner } from './jobs.ts';
import type { BridgeConfig, Operation, PaidState, Roots, RunCommand } from './operation.ts';
import { audioReviewOperations } from './ops/audio-review.ts';
import { dashboardOperations } from './ops/dashboard.ts';
import { decisionOperations } from './ops/decisions.ts';
import { designOperations } from './ops/design.ts';
import { lessonOperations } from './ops/lessons.ts';
import { paidOperations } from './ops/paid.ts';
import { previewOperations } from './ops/preview.ts';
import { releaseOperations } from './ops/release.ts';
import { reportOperations } from './ops/reports.ts';
import { savedRunOperations } from './ops/saved-runs.ts';
import { sessionOperations } from './ops/session.ts';
import { spotCheckOperations } from './ops/spot-check.ts';
import { textReviewOperations } from './ops/text-review.ts';
import type { ApiHandler, ApiRequest, ApiResult } from './server.ts';

export {
  operation,
  type BridgeConfig,
  type Gateway,
  type OpArgs,
  type Operation,
  type PaidState,
  type Roots,
  type RunCommand,
} from './operation.ts';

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

/** Failures that code older than the files it reads can cause. */
const FILE_FAILURES = /^(CRASH|PROMPT_NOT_FOUND|[A-Z_]+_(INVALID|SCHEMA))$/;

/** The console keeps the code it started with, so once Soro is updated under it, it can refuse
 * files that are fine. Then that is said first, and the command's own errors follow. */
function explainOutdated(outcome: Outcome, config: BridgeConfig): Outcome {
  if (outcome.ok || !outcome.errors.some((e) => FILE_FAILURES.test(e.code))) return outcome;
  if (!config.outdated?.()) return outcome;
  const message = 'Soro was updated after this console started. Stop it and start it again.';
  return { ...outcome, errors: [{ code: 'CONSOLE_OUTDATED', message }, ...outcome.errors] };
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
      return explainOutdated(await command.run(values, ctx), config);
    } catch (e) {
      const usage = e instanceof UsageError;
      return explainOutdated(
        {
          ok: false,
          errors: [{ code: usage ? 'USAGE' : 'CRASH', message: (e as Error).message }],
          warnings: [],
        },
        config,
      );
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
  const now = config.now ?? (() => Date.now());
  const paid: PaidState = {
    estimates: createEstimateStore(now),
    jobs: createJobRunner({ config, now, runner: (token) => commandRunner(config, token) }),
    builds: createBuildStore(now),
    keychain: config.keychain ?? (async () => ({ ok: false, code: 'KEY_UNAVAILABLE' })),
    now,
  };
  return async (req: ApiRequest): Promise<ApiResult> => {
    // The one operation before sign-in: the backend's public values, so the console can sign the
    // reviewer in (server.ts has already checked Host, Origin and the console token).
    if (req.method === 'GET' && req.path === '/config') {
      return {
        status: 200,
        body: { ok: true, data: config.publicConfig, errors: [], warnings: [] },
      };
    }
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
      paid,
    });
    if (op.saves && auth.session.isMaintainer) {
      const courseId =
        (body.data as { courseId?: string } | undefined)?.courseId ?? params.courseId;
      config.saver?.changed({
        token: auth.token,
        reason: op.saves,
        ...(courseId ? { courseId } : {}),
      });
    }
    return 'status' in result ? result : { status: 200, body: result };
  };
}

/** Every operation of the bridge (contracts/local-api.md), in one table. */
export const OPERATIONS: readonly Operation[] = [
  ...sessionOperations,
  ...decisionOperations,
  ...textReviewOperations,
  ...audioReviewOperations,
  ...dashboardOperations,
  ...lessonOperations,
  ...paidOperations,
  ...savedRunOperations,
  ...spotCheckOperations,
  ...reportOperations,
  ...designOperations,
  ...previewOperations,
  ...releaseOperations,
];
