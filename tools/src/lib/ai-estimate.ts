// What a set of text calls could cost at most (spec 002 T066; shared 2026-12-29): the route, the
// guard's per-call estimate for each rendered prompt, the upper bound over every attempt the client
// may make (a schema failure is retried up to MAX_RETRIES times), and the cap in force. Makes no
// call and needs no key.
import { createGoogleText, createRouter, MAX_RETRIES } from '@soro/ai';
import { capFor, micro, type CapStatus } from '../commands/budget.ts';
import { loadRouting, loadTextPricing, routingOverrides } from './ai.ts';
import { failed, type Context, type Outcome } from './command.ts';

export type CallEstimate = {
  route: { provider: string; model: string };
  calls: number;
  attemptsPerCall: number;
  /** The first call's upper bound, one attempt; null when the route has no known price. */
  perCallUsd: number | null;
  estimateUsd: number | null;
  cap?: CapStatus;
  fits: boolean;
};

const round6 = (n: number) => (Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : null);

/** The language's route for a task. */
export function routeFor(
  ctx: Context,
  root: string,
  task: string,
  languageCode: string,
): { ok: true; route: { provider: string; model: string } } | { ok: false; outcome: Outcome } {
  try {
    const routed = createRouter({
      defaults: loadRouting(ctx),
      overrides: Object.fromEntries(
        Object.entries(routingOverrides(root)).filter(([code]) => code === languageCode),
      ),
      providers: ['google', 'fixture'],
    }).resolve(task, languageCode);
    if (!routed.ok) {
      return {
        ok: false,
        outcome: failed('UNSUPPORTED_LANGUAGE', `no provider is routed for ${task}`),
      };
    }
    return { ok: true, route: { provider: routed.route.provider, model: routed.route.model } };
  } catch (e) {
    return { ok: false, outcome: failed('ROUTING_INVALID', (e as Error).message) };
  }
}

export function estimateCalls(a: {
  ctx: Context;
  route: { provider: string; model: string };
  task: string;
  env: string;
  now: Date;
  /** One rendered prompt for each call. */
  prompts: readonly string[];
}): CallEstimate {
  const google = createGoogleText({
    env: {},
    fetchFn: () => Promise.reject(new Error('an estimate makes no call')),
    pricing: loadTextPricing(a.ctx).google,
    now: () => a.now,
  });
  const costOf = (prompt: string) =>
    a.route.provider === 'fixture'
      ? 0
      : a.route.provider === 'google'
        ? google.estimateCostUsd({ model: a.route.model, prompt })
        : Number.POSITIVE_INFINITY;
  const attemptsPerCall = MAX_RETRIES + 1;
  const estimateUsd = a.prompts.reduce((sum, p) => sum + costOf(p) * attemptsPerCall, 0);
  const cap = capFor(a.ctx, a.task, a.env, a.now);
  return {
    route: a.route,
    calls: a.prompts.length,
    attemptsPerCall,
    perCallUsd: a.prompts.length ? round6(costOf(a.prompts[0]!)) : 0,
    estimateUsd: round6(estimateUsd),
    ...(cap ? { cap } : {}),
    fits: !!cap && Number.isFinite(estimateUsd) && micro(estimateUsd) <= micro(cap.leftUsd),
  };
}
