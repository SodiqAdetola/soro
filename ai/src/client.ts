// The `ai/` client (contracts/ai-interface.md): a TextGenerator that authorises the task for the
// caller, resolves the route from configuration, checks the budget before every provider call,
// validates the output (retrying at most twice), logs each call's cost, and returns every result
// with provenance.
import type { AiCallProvenance, AiResult, OutputSchema, TextGenerator } from './interfaces.ts';
import { type BudgetGuard } from './budget.ts';
import { renderPrompt, type PromptStore } from './prompts.ts';
import { makeProvenance } from './provenance.ts';
import type { Router } from './router.ts';
import { authorizeTask, type Caller, type TaskRegistry } from './tasks.ts';

/** A text provider adapter (`ai/src/providers/<name>/text.ts`). Adapters reach the network
 * only through `guardedFetch`. */
export interface TextProvider {
  readonly name: string;
  /** An upper estimate for one call, checked against the budget before the call. */
  estimateCostUsd(req: { model: string; prompt: string }): number;
  complete(req: {
    task: string;
    model: string;
    prompt: string;
    languageCode: string;
  }): Promise<{ text: string; costUsd: number; requestId?: string }>;
}

export const MAX_RETRIES = 2;

export function createAi(opts: {
  caller: Caller;
  tasks: TaskRegistry;
  router: Router;
  budget: BudgetGuard;
  providers: Readonly<Record<string, TextProvider>>;
  prompts: PromptStore;
  env: string;
  now: () => Date;
  newRequestId: () => string;
  /** Who is calling, for the cost log; defaults to the caller. */
  actor?: string;
}): TextGenerator {
  return {
    async generate<T>(req: {
      task: string;
      promptRef: { id: string; version: string };
      input: Record<string, unknown>;
      schema: OutputSchema<T>;
      languageCode: string;
    }): Promise<AiResult<T>> {
      const auth = authorizeTask(opts.tasks, req.task, opts.caller);
      if (!auth.ok || opts.tasks[req.task]?.kind !== 'text') {
        return { ok: false, error: 'PROVIDER_ERROR' };
      }
      const routed = opts.router.resolve(req.task, req.languageCode);
      if (!routed.ok) return { ok: false, error: 'UNSUPPORTED_LANGUAGE' };
      const { provider: providerName, model } = routed.route;
      const provider = Object.hasOwn(opts.providers, providerName)
        ? opts.providers[providerName]
        : undefined;
      if (!provider) return { ok: false, error: 'PROVIDER_ERROR' };

      let prompt: string;
      try {
        prompt = renderPrompt(
          opts.prompts.load(req.promptRef.id, req.promptRef.version).body,
          req.input,
        );
      } catch {
        return { ok: false, error: 'PROVIDER_ERROR' };
      }

      let totalCost = 0;
      let last: AiCallProvenance | undefined;
      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        const budget = await opts.budget.check(
          req.task,
          provider.estimateCostUsd({ model, prompt }),
        );
        if (!budget.ok) {
          return last
            ? { ok: false, error: 'BUDGET_EXCEEDED', provenance: last }
            : { ok: false, error: 'BUDGET_EXCEEDED' };
        }
        const started = opts.now();
        const t0 = Date.now();
        let response: Awaited<ReturnType<TextProvider['complete']>>;
        try {
          response = await provider.complete({
            task: req.task,
            model,
            prompt,
            languageCode: req.languageCode,
          });
        } catch {
          return last
            ? { ok: false, error: 'PROVIDER_ERROR', provenance: last }
            : { ok: false, error: 'PROVIDER_ERROR' };
        }
        const requestId = response.requestId ?? opts.newRequestId();
        totalCost += response.costUsd;
        const callProvenance = makeProvenance({
          provider: providerName,
          model,
          promptRef: req.promptRef,
          requestId,
          at: started,
          costUsd: response.costUsd,
          latencyMs: Date.now() - t0,
        });
        await opts.budget.record({
          requestId,
          task: req.task,
          provider: providerName,
          model,
          promptId: req.promptRef.id,
          promptVersion: req.promptRef.version,
          costUsd: response.costUsd,
          latencyMs: callProvenance.latencyMs,
          env: opts.env,
          at: callProvenance.timestamp,
          actor: opts.actor ?? opts.caller,
        });
        // The result's provenance carries the total cost of every attempt.
        last = { ...callProvenance, costUsd: Math.round(totalCost * 1e6) / 1e6 };
        let parsed: unknown;
        try {
          parsed = JSON.parse(response.text);
        } catch {
          continue;
        }
        const v = req.schema.safeParse(parsed);
        if (v.success) return { ok: true, value: v.data, provenance: last };
      }
      return { ok: false, error: 'SCHEMA_INVALID', provenance: last! };
    },
  };
}
