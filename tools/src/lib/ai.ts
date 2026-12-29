// Wires `ai/` for `soro` commands (contracts/ai-interface.md): routing from
// `ai/config/routing.json` merged with each bundle's `ai-routing.json`, budgets from
// `ai/config/budgets.json` against a JSONL cost log on the developer's machine, and prompts from
// `ai/prompts/`, refusing any prompt version that is not in `versions.lock.json` (so every
// version that is ever used is locked and immutable).
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  createAi,
  createBudgetGuard,
  createGoogleText,
  createRouter,
  parsePrompt,
  PromptError,
  sumSpent,
  TASKS,
  type BudgetLimit,
  type CostEntry,
  type CostLog,
  type FetchLike,
  type PromptStore,
  type RawAnswer,
  type Route,
  type RoutingConfig,
  type TextGenerator,
  type TextProvider,
  type TextModelPricing,
  type TtsModelPricing,
} from '@soro/ai';
import { listBundles, loadBundle } from './bundle.ts';
import type { Context } from './command.ts';

export const aiDir = (ctx: Context) => path.join(ctx.repoRoot, 'ai');

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

export const loadRouting = (ctx: Context) =>
  readJson(path.join(aiDir(ctx), 'config/routing.json')) as RoutingConfig;

/** `ai/config/tts-providers.json`: text-to-speech prices per provider and model (T245). */
export function loadTtsPricing(ctx: Context): { google: Record<string, TtsModelPricing> } {
  const j = readJson(path.join(aiDir(ctx), 'config/tts-providers.json')) as {
    google: { models: Record<string, TtsModelPricing> };
  };
  return { google: j.google.models };
}

/** `ai/config/text-providers.json`: text prices, output bounds and rate limits (R-12, T134). */
export function loadTextPricing(ctx: Context): { google: Record<string, TextModelPricing> } {
  const j = readJson(path.join(aiDir(ctx), 'config/text-providers.json')) as {
    google: { models: Record<string, TextModelPricing> };
  };
  return { google: j.google.models };
}

/** Live text adapters: Google when AI_LIVE=1 and GEMINI_API_KEY are set, otherwise none. */
export function liveTextProviders(
  ctx: Context,
  fetchFn: FetchLike = (u, i) => fetch(u, i),
): TextProviders {
  if (ctx.env.AI_LIVE !== '1' || !ctx.env.GEMINI_API_KEY) return {};
  return {
    google: createGoogleText({ env: ctx.env, fetchFn, pricing: loadTextPricing(ctx).google }),
  };
}

export const loadBudgetLimits = (ctx: Context) =>
  (readJson(path.join(aiDir(ctx), 'config/budgets.json')) as { limits: BudgetLimit[] }).limits;

/** Every bundle's `ai-routing.json` overrides, by language code. */
export function routingOverrides(contentRoot: string): Record<string, Record<string, Route>> {
  const out: Record<string, Record<string, Route>> = {};
  for (const code of listBundles(contentRoot)) {
    const r = loadBundle(contentRoot, code);
    if (r.ok && r.value.aiRouting) out[code] = r.value.aiRouting.tasks;
  }
  return out;
}

/** The cost log on this machine: `SORO_COST_LOG`, or `~/.soro/ai-calls.jsonl`. */
export const costLogPath = (ctx: Context) =>
  ctx.env.SORO_COST_LOG ?? path.join(ctx.homeDir, '.soro', 'ai-calls.jsonl');

export function jsonlCostLog(file: string): CostLog & { read(): CostEntry[] } {
  const read = (): CostEntry[] =>
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter((l) => l.trim())
          .map((l) => JSON.parse(l) as CostEntry)
      : [];
  return {
    read,
    spent: async (q) => sumSpent(read(), q),
    append: async (entry) => {
      mkdirSync(path.dirname(file), { recursive: true });
      appendFileSync(file, JSON.stringify(entry) + '\n');
    },
  };
}

/** Where every paid text answer is kept as it came, beside the cost log: an answer that could not be
 * used was still paid for (2026-12-28: three were lost). */
export const answersDir = (ctx: Context) => path.join(path.dirname(costLogPath(ctx)), 'ai-answers');

/** Keeps an answer. A failure to write it never fails the run that paid for it. */
export function keepAnswer(ctx: Context, answer: RawAnswer): void {
  try {
    mkdirSync(answersDir(ctx), { recursive: true });
    const name = answer.requestId.replace(/[^A-Za-z0-9_-]/g, '_');
    const at = answer.at.replace(/[-:TZ]/g, '').slice(0, 14);
    writeFileSync(
      path.join(answersDir(ctx), `${at}-${name}.json`),
      JSON.stringify(answer, null, 2) + '\n',
      { mode: 0o600 },
    );
  } catch {
    // The run goes on with the answer it has.
  }
}

export type PromptLock = Record<string, string>;

export const loadPromptLock = (ctx: Context): PromptLock =>
  (readJson(path.join(aiDir(ctx), 'prompts/versions.lock.json')) as { versions: PromptLock })
    .versions;

/** Prompts from `ai/prompts/`, refusing a version that is not locked or whose file changed. */
export function fsPromptStore(ctx: Context): PromptStore {
  const lock = loadPromptLock(ctx);
  return {
    load(id, version) {
      if (!/^[A-Za-z0-9._-]+$/.test(id) || !/^[1-9]\d*$/.test(version)) {
        throw new PromptError(`bad prompt reference ${id}/${version}`);
      }
      const file = path.join(aiDir(ctx), 'prompts', id, `${version}.md`);
      const bytes = readFileSync(file);
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (lock[`${id}/${version}`] !== hash) {
        throw new PromptError(`prompt ${id}/${version} is not locked (ai/prompts/README.md)`);
      }
      return parsePrompt(bytes.toString('utf8'));
    },
  };
}

/** The latest locked version of a prompt. */
export function latestPromptVersion(ctx: Context, id: string): string | undefined {
  const versions = Object.keys(loadPromptLock(ctx))
    .filter((k) => k.startsWith(`${id}/`))
    .map((k) => Number(k.slice(id.length + 1)));
  return versions.length ? String(Math.max(...versions)) : undefined;
}

/** Text provider adapters available to `tools/`. Live adapters are added once R-12 (T134)
 * chooses one; until then nothing is routed and drafting fails closed. */
export type TextProviders = Readonly<Record<string, TextProvider>>;

export function toolsAi(opts: {
  ctx: Context;
  contentRoot: string;
  env: string;
  providers: TextProviders;
  now: () => Date;
  log?: CostLog;
  /** Only this language's bundle routing is loaded (and checked against the registered
   * adapters), so another language routed to an adapter that is not loaded here (for example
   * Google without its key) does not block this one. */
  languageCode?: string;
}): TextGenerator {
  const log = opts.log ?? jsonlCostLog(costLogPath(opts.ctx));
  return createAi({
    caller: 'tools',
    tasks: TASKS,
    router: createRouter({
      defaults: loadRouting(opts.ctx),
      overrides: Object.fromEntries(
        Object.entries(routingOverrides(opts.contentRoot)).filter(
          ([code]) => opts.languageCode === undefined || code === opts.languageCode,
        ),
      ),
      providers: Object.keys(opts.providers),
    }),
    budget: createBudgetGuard({
      limits: loadBudgetLimits(opts.ctx),
      log,
      env: opts.env,
      now: opts.now,
    }),
    providers: opts.providers,
    prompts: fsPromptStore(opts.ctx),
    env: opts.env,
    now: opts.now,
    newRequestId: randomUUID,
    onAnswer: (a) => keepAnswer(opts.ctx, a),
  });
}
