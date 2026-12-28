// `soro eval run <suite>` and `soro eval score <suite>` (T136, with the harnesses of T134 and
// T135; contracts/tools-cli.md; research A16). Evals run on demand only (never on pull requests;
// `.github/workflows/evals.yml`).
//
// Text suites live in `evals/text/<code>/suite.json` and are named by their `suiteId`:
//   soro eval run <suiteId> [--candidate <id>] [--ratings <csv>] [--fixtures <recordings.json>]
// A live run calls paid providers, so it requires AI_LIVE=1 and a provider adapter for every
// candidate. `--fixtures` replays recorded responses instead: no network, no AI_LIVE needed.
//
// The text-to-speech blind check (R-13) makes no provider calls itself; its clips are generated
// beforehand (`soro content synthesize`, through the budget guard):
//   soro eval run tts-blind --language <code> --clips <dir> --out <dir> --key <file>
//   soro eval score tts-blind --language <code> --key <file> --ratings <csv>
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AiOutputSchemaName } from '@soro/content-schema';
import {
  createAi,
  createBudgetGuard,
  createFixtureTextProvider,
  createRouter,
  memoryCostLog,
  TASKS,
  type TextProvider,
  type TextRecording,
} from '@soro/ai';
import {
  costLogPath,
  fsPromptStore,
  jsonlCostLog,
  latestPromptVersion,
  liveTextProviders,
  loadBudgetLimits,
} from '../lib/ai.ts';
import { loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import { contentRoot, coursesRoot, isInside } from '../lib/paths.ts';
import { describeConversation, describeProfile } from './draft.ts';
import {
  comparisonSheet,
  ratingSheet,
  runTextEval,
  type Candidate,
  type CandidateReport,
  type TextEvalSet,
} from '../eval-harness/text.ts';
import {
  parseRatings,
  prepareBlind,
  scoreBlind,
  type BlindKey,
  type PassBar,
  type TtsTestSet,
} from '../eval-harness/tts-blind.ts';

export type TextSuite = {
  suiteId: string;
  kind: 'text';
  languageCode: string;
  /** The learners' language, for the prompts' base-language names. */
  baseLanguage: string;
  evalSet: string;
  candidates: Candidate[];
  /** The most one run may spend per task, in US dollars (the budget guard fails closed). */
  budgetUsdPerTask: number;
  /** The most one run may spend across every candidate and task (`--max-run-usd` overrides it
   * for one run). Checked before each call with the provider's upper-bound estimate. */
  maxRunUsd?: number;
  /** Prompt versions to use instead of the latest locked one, by task. */
  promptVersions?: Record<string, string>;
};

/** `private:<path>` names a file in the private content repository (the parent of
 * `content/courses/`), for eval sets built from course content. */
export const PRIVATE_PREFIX = 'private:';

export type EvalDeps = {
  /** Live text provider adapters by name (Google from R-12, T134). */
  liveProviders: (ctx: Context) => Readonly<Record<string, TextProvider>>;
  now: () => Date;
};

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;
const evalsDir = (ctx: Context) => path.join(ctx.repoRoot, 'evals');

export function findTextSuite(
  ctx: Context,
  suiteId: string,
): { suite: TextSuite; dir: string } | undefined {
  const textDir = path.join(evalsDir(ctx), 'text');
  if (!existsSync(textDir)) return undefined;
  for (const e of readdirSync(textDir, { withFileTypes: true })) {
    const file = path.join(textDir, e.name, 'suite.json');
    if (!e.isDirectory() || !existsSync(file)) continue;
    const suite = readJson<TextSuite>(file);
    if (suite.suiteId === suiteId) return { suite, dir: path.join(textDir, e.name) };
  }
  return undefined;
}

const languageName = (code: string, displayIn: string) => {
  try {
    return new Intl.DisplayNames([displayIn], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
};

async function runText(
  values: Record<string, string | boolean | undefined>,
  ctx: Context,
  deps: EvalDeps,
  found: { suite: TextSuite; dir: string },
): Promise<Outcome> {
  const { suite, dir } = found;
  const fixtures = typeof values.fixtures === 'string' ? values.fixtures : undefined;
  if (!fixtures && ctx.env.AI_LIVE !== '1') {
    return failed(
      'AI_LIVE_REQUIRED',
      'a live eval calls paid providers: set AI_LIVE=1 (after the maintainer approves the cost), or replay --fixtures',
    );
  }
  const candidates = suite.candidates.filter(
    (c) => typeof values.candidate !== 'string' || c.id === values.candidate,
  );
  if (!candidates.length) return failed('NO_CANDIDATES', `${suite.suiteId} lists no candidates`);
  let setFile = path.join(dir, suite.evalSet);
  let privateRepo: string | undefined;
  if (suite.evalSet.startsWith(PRIVATE_PREFIX)) {
    const courses = coursesRoot(values, ctx);
    if (!courses) {
      return failed(
        'COURSES_ROOT_REQUIRED',
        `${suite.suiteId}'s eval set is private: pass --courses or set SORO_COURSES_ROOT`,
      );
    }
    privateRepo = path.resolve(courses, '../..');
    setFile = path.join(privateRepo, suite.evalSet.slice(PRIVATE_PREFIX.length));
  }
  if (!existsSync(setFile)) return failed('EVAL_SET_NOT_FOUND', setFile);
  const set = readJson<TextEvalSet>(setFile);
  if (!set.items.length) return failed('EVAL_SET_EMPTY', setFile);
  if (!fixtures && !set.verifiedBy.length) {
    return failed(
      'EVAL_SET_UNVERIFIED',
      `${setFile} has no verifiedBy: a reviewer confirms the set before any live run`,
    );
  }
  const maxRunUsd =
    typeof values['max-run-usd'] === 'string' ? Number(values['max-run-usd']) : suite.maxRunUsd;
  if (maxRunUsd !== undefined && !(maxRunUsd > 0)) {
    throw new UsageError('--max-run-usd must be a positive number of US dollars');
  }
  const outDir = path.resolve(
    typeof values.out === 'string'
      ? values.out
      : privateRepo
        ? path.join(privateRepo, 'evals/text', suite.languageCode, 'runs')
        : path.join(ctx.repoRoot, 'build/evals'),
    suite.suiteId,
  );
  if (privateRepo && isInside(outDir, ctx.repoRoot)) {
    return failed(
      'PUBLIC_REPOSITORY',
      'the eval set is private, so its reports cannot go inside this public repository',
    );
  }
  const bundle = loadBundle(contentRoot(values, ctx), suite.languageCode, { requireProfile: true });
  if (!bundle.ok) return failed('BUNDLE_INVALID', suite.languageCode);
  const profile = bundle.value.profile!;
  const baseLanguage = suite.baseLanguage;

  let providers: Readonly<Record<string, TextProvider>>;
  if (fixtures) {
    const p = createFixtureTextProvider(readJson<TextRecording[]>(path.resolve(fixtures)));
    providers = Object.fromEntries(candidates.map((c) => [c.provider, p]));
  } else {
    providers = deps.liveProviders(ctx);
    const missing = candidates.filter((c) => !Object.hasOwn(providers, c.provider));
    if (missing.length) {
      return failed(
        'NO_ADAPTER',
        `no adapter for ${missing.map((c) => c.provider).join(', ')}: implement it in ai/src/providers/<name>/text.ts first`,
      );
    }
  }
  const ratings =
    typeof values.ratings === 'string'
      ? readFileSync(path.resolve(values.ratings), 'utf8')
          .split(/\r?\n/)
          .slice(1)
          .filter((l) => l.trim())
          .map((l) => {
            const [evalId, candidate] = l.split(',');
            const rating = Number(l.slice(l.lastIndexOf(',') + 1));
            return { evalId: evalId!, candidate: candidate!, rating };
          })
          .filter((r) => r.rating >= 1 && r.rating <= 5)
      : [];

  const tasks = [...new Set(set.items.map((i) => i.task))];
  // Fixture replays cost nothing and never touch this machine's real cost log.
  const log = fixtures ? memoryCostLog() : jsonlCostLog(costLogPath(ctx));
  const reports: CandidateReport[] = [];
  // Spending of this run, across candidates and tasks, for --max-run-usd.
  let runSpent = 0;
  const micro = (n: number) => Math.round(n * 1e6);
  for (const candidate of candidates) {
    const inner = createBudgetGuard({
      limits: [
        ...tasks.map((task) => ({
          task,
          period: 'day' as const,
          limitUsd: suite.budgetUsdPerTask,
          env: 'eval',
        })),
        ...(fixtures ? [] : loadBudgetLimits(ctx)),
      ],
      log,
      env: 'eval',
      now: deps.now,
    });
    const generator = createAi({
      caller: 'tools',
      tasks: TASKS,
      router: createRouter({
        defaults: {
          tasks: Object.fromEntries(
            tasks.map((t) => [t, { provider: candidate.provider, model: candidate.model }]),
          ),
        },
        overrides: {},
        providers: Object.keys(providers),
      }),
      // The suite's per-task daily cap, on a live run every limit in budgets.json too (the monthly
      // drafting cap counts eval spending; decided 2026-12-26), and the run's own stop.
      budget: {
        async check(task, estimate) {
          if (maxRunUsd !== undefined && micro(runSpent) + micro(estimate) > micro(maxRunUsd)) {
            return { ok: false, error: 'BUDGET_EXCEEDED' };
          }
          return inner.check(task, estimate);
        },
        async record(entry) {
          runSpent += entry.costUsd;
          await inner.record(entry);
        },
      },
      providers,
      prompts: fsPromptStore(ctx),
      env: 'eval',
      now: deps.now,
      newRequestId: randomUUID,
    });
    reports.push(
      await runTextEval({
        set,
        profile,
        candidate,
        generator,
        promptVersion: (t) => suite.promptVersions?.[t] ?? latestPromptVersion(ctx, t) ?? '1',
        outputSchema: (t, v) =>
          fsPromptStore(ctx).load(t, v).frontmatter?.outputSchema as AiOutputSchemaName,
        commonInput: {
          languageName: languageName(suite.languageCode, baseLanguage),
          baseLanguageName: languageName(baseLanguage, baseLanguage),
          profileRules: describeProfile(profile),
          // What `soro draft` adds from draft.sentence 6; an item's own input takes precedence.
          conversation: describeConversation(profile),
          existingSentences: '(none)',
          stillNeeded: '(nothing more: keep them varied)',
        },
        ratings: Object.fromEntries(
          ratings.filter((r) => r.candidate === candidate.id).map((r) => [r.evalId, r.rating]),
        ),
      }),
    );
  }

  mkdirSync(outDir, { recursive: true });
  const stamp = deps.now().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const reportFile = path.join(outDir, `${stamp}${fixtures ? '-fixtures' : ''}.json`);
  writeFileSync(reportFile, JSON.stringify({ suite: suite.suiteId, reports }, null, 2) + '\n');
  const sheet = path.join(outDir, `${stamp}-ratings.csv`);
  writeFileSync(sheet, ratingSheet(reports));
  const comparison = path.join(outDir, `${stamp}${fixtures ? '-fixtures' : ''}-comparison.md`);
  writeFileSync(
    comparison,
    comparisonSheet(set, reports, { suiteId: suite.suiteId, at: deps.now().toISOString() }),
  );
  const runCostUsd = Math.round(runSpent * 1e6) / 1e6;
  return {
    ok: true,
    data: {
      suite: suite.suiteId,
      live: !fixtures,
      report: reportFile,
      ratingSheet: sheet,
      comparison,
      runCostUsd,
      ...(maxRunUsd !== undefined ? { maxRunUsd } : {}),
      summary: reports.map((r) => ({ candidate: r.candidate.id, tasks: r.tasks })),
    },
    errors: [],
    warnings: [],
  };
}

function ttsDir(ctx: Context, values: Record<string, unknown>): string {
  if (typeof values.language !== 'string') throw new UsageError('--language is required');
  return path.join(evalsDir(ctx), 'tts', values.language);
}

export function evalCommands(deps: EvalDeps): Command[] {
  const run: Command = {
    name: 'eval run',
    summary: 'Run an evaluation suite on demand (text suites call providers; needs AI_LIVE=1).',
    usage:
      'soro eval run <suite> [--candidate <id>] [--fixtures <file>] [--ratings <csv>] [--out <dir>] [--courses <dir>] [--max-run-usd <n>] | soro eval run tts-blind --language <code> --clips <dir> --out <dir> --key <file>',
    positionals: ['suite'],
    options: {
      candidate: { type: 'string' },
      fixtures: { type: 'string' },
      ratings: { type: 'string' },
      out: { type: 'string' },
      content: { type: 'string' },
      courses: { type: 'string' },
      'max-run-usd': { type: 'string' },
      language: { type: 'string' },
      clips: { type: 'string' },
      key: { type: 'string' },
    },
    async run(values, ctx) {
      const suiteId = values.suite;
      if (typeof suiteId !== 'string') throw new UsageError('name a suite');
      if (suiteId === 'tts-blind') {
        const dir = ttsDir(ctx, values);
        const { clips, out, key } = values;
        if (typeof clips !== 'string' || typeof out !== 'string' || typeof key !== 'string') {
          throw new UsageError('--clips, --out and --key are required');
        }
        const r = prepareBlind({
          clipsDir: path.resolve(clips),
          testSet: readJson<TtsTestSet>(path.join(dir, 'test-set.json')),
          outDir: path.resolve(out),
          keyFile: path.resolve(key),
          now: deps.now(),
        });
        return { ok: true, data: r, errors: [], warnings: [] };
      }
      const found = findTextSuite(ctx, suiteId);
      if (!found) return failed('SUITE_NOT_FOUND', suiteId);
      return runText(values, ctx, deps, found);
    },
  };

  const score: Command = {
    name: 'eval score',
    summary: 'Score a blind text-to-speech check against its fixed pass bar.',
    usage: 'soro eval score tts-blind --language <code> --key <file> --ratings <csv>',
    positionals: ['suite'],
    options: {
      language: { type: 'string' },
      key: { type: 'string' },
      ratings: { type: 'string' },
    },
    async run(values, ctx) {
      if (values.suite !== 'tts-blind') throw new UsageError('only tts-blind is scored here');
      const dir = ttsDir(ctx, values);
      if (typeof values.key !== 'string' || typeof values.ratings !== 'string') {
        throw new UsageError('--key and --ratings are required');
      }
      const bar = readJson<PassBar>(path.join(dir, 'bar.json'));
      if (bar.status !== 'fixed') {
        return failed(
          'BAR_NOT_FIXED',
          `fix the pass bar in ${path.join(dir, 'bar.json')} before rating starts`,
        );
      }
      const scores = scoreBlind({
        testSet: readJson<TtsTestSet>(path.join(dir, 'test-set.json')),
        key: readJson<BlindKey>(path.resolve(values.key)),
        ratings: parseRatings(readFileSync(path.resolve(values.ratings), 'utf8')),
        bar,
      });
      return { ok: true, data: { bar, scores }, errors: [], warnings: [] };
    },
  };
  return [run, score];
}

export const defaultEvalDeps = (): EvalDeps => ({
  liveProviders: (ctx) => liveTextProviders(ctx),
  now: () => new Date(),
});
