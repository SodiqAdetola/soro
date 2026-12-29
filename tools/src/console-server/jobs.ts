// Paid jobs (spec 002 T068; research D6; data-model.md `Job`): drafting or synthesis, then the
// checks on what it produced, then assignment to the caller for review. In memory, one paid job at
// a time. The provider key and AI_LIVE are given to the paid step only; the checks and the
// assignment run without them. Each step uses the job's current access token: a poll by the same
// reviewer with a newer token replaces it, so a long run does not outlive the session it started
// with. The actual cost is read back from the cost log: the entries for the job's tasks appended
// since it started.
// After drafting, the unit's goal and scenario go to review too (unit-texts.ts).
//
// A job succeeds only when the run produced items and they were checked and put in the caller's
// review queue; `result` says how many at each step. A run whose record cannot be read, or that
// produced nothing, fails (RUN_RECORD_MISSING, NOTHING_PRODUCED), saying what it cost. A run that
// was written but refused by the backend, or whose items could not all be checked and put in
// review, fails with RUN_NOT_SUBMITTED, naming the refusal: it is saved, so it is not paid for
// again (`soro draft submit`; 2026-12-28).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { costLogPath, jsonlCostLog } from '../lib/ai.ts';
import type { Outcome, Values } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import type { BridgeConfig, RunCommand } from './operation.ts';
import { checkAndAssign } from './queue-run.ts';
import { queueUnitTexts } from './unit-texts.ts';

export type JobState = 'running' | 'succeeded' | 'failed';

export type JobView = {
  jobId: string;
  operation: string;
  courseId: string;
  unitId?: string;
  /** `synthesize` with the clips sent back in review. */
  redoRequested?: boolean;
  state: JobState;
  startedAt: string;
  progress: { done: number; total: number };
  outcome?: Outcome;
  actualUsd?: number;
  /** What the run did: items it produced, items checked, items put in the review queue, and items
   * held back as system faults, if any. */
  result?: { produced: number; checked: number; assigned: number; heldBack?: number };
};

type Job = JobView & { userId: string; token: string; startMs: number };

const TASK_OF: Record<string, string[]> = {
  synthesize: ['tts.synthesize'],
  'draft.item': ['draft.item'],
  'draft.sentence': ['draft.sentence'],
  'draft.alternatives': ['draft.alternatives'],
};

/** What the run said it left out, for a run with nothing to review. */
const reasons = (warnings: Issue[]) =>
  [...new Set(warnings.flatMap((w) => (w.message ? [w.message] : [])))].join('; ') ||
  'there was nothing left to make';

export function createJobRunner(deps: {
  config: BridgeConfig;
  now: () => number;
  runner: (token: string) => RunCommand;
}) {
  const jobs = new Map<string, Job>();
  const view = ({ userId: _u, token: _t, startMs: _s, ...v }: Job): JobView => v;

  /** The unit's goal and scenario go to review with its first drafts (ops/lessons.ts). The run is
   * done and paid for by now, so nothing here fails it: making the lessons asks for them again. */
  async function unitTexts(job: Job, p: { reviewerId: string }, step: RunCommand) {
    const root = deps.config.roots.courses;
    if (!job.unitId || !job.operation.startsWith('draft.') || !root) return;
    try {
      const file = path.join(root, job.courseId, 'course.json');
      const { baseLanguage } = JSON.parse(readFileSync(file, 'utf8')) as { baseLanguage: string };
      await queueUnitTexts(step, {
        courseId: job.courseId,
        unitId: job.unitId,
        reviewerId: p.reviewerId,
        baseLanguage,
      });
    } catch {
      // As above.
    }
  }

  async function pipeline(
    job: Job,
    p: { command: string; values: Values; key: string; courseId: string; reviewerId: string },
  ) {
    const step = (name: string, values: Values, extraEnv?: Record<string, string>) =>
      deps.runner(job.token)(name, values, extraEnv);
    const log = jsonlCostLog(costLogPath({ ...deps.config.ctx, env: deps.config.ctx.env }));
    // Entries appended after this point are this job's (one paid job at a time). The log's times
    // are whole seconds, so comparing them with the job's start would drop a call made in the
    // same second.
    const logged = log.read().length;
    const result: NonNullable<JobView['result']> = { produced: 0, checked: 0, assigned: 0 };
    const finish = (state: JobState, outcome: Outcome) => {
      const tasks = TASK_OF[job.operation] ?? [];
      const spent = log
        .read()
        .slice(logged)
        .filter((e) => tasks.includes(e.task))
        .reduce((s, e) => s + e.costUsd, 0);
      Object.assign(job, { state, outcome, result, actualUsd: Math.round(spent * 1e6) / 1e6 });
      deps.config.saver?.changed({
        token: job.token,
        courseId: job.courseId,
        reason: job.operation === 'synthesize' ? 'a voicing run' : 'a drafting run',
      });
    };
    const fail = (code: string, message: string, data?: unknown) =>
      finish('failed', {
        ok: false,
        ...(data !== undefined ? { data } : {}),
        errors: [{ code, message }],
        warnings: [],
      });
    const notSubmitted = (o: Outcome, data?: unknown) =>
      fail(
        'RUN_NOT_SUBMITTED',
        `The run is saved but not in review: ${o.errors.map((e) => [e.code, e.itemId, e.message].filter(Boolean).join(' ')).join('; ')}`,
        data,
      );
    // Once the run's file is known to be written, any later failure leaves a saved, paid-for run.
    let saved = false;
    try {
      // 1. The paid step: the only one with the key and AI_LIVE.
      const paid = await step(p.command, p.values, { GEMINI_API_KEY: p.key, AI_LIVE: '1' });
      job.progress = { done: 1, total: 3 };
      if (!paid.ok) {
        return paid.warnings.some((w) => w.code === 'DRAFT_WRITTEN')
          ? notSubmitted(paid, paid.data)
          : finish('failed', paid);
      }
      // The run's record: the file the command says it wrote (else the drafts root's).
      const data = (paid.data ?? {}) as { runId?: unknown; file?: unknown };
      const file =
        typeof data.file === 'string'
          ? data.file
          : typeof data.runId === 'string' && deps.config.roots.drafts
            ? path.join(deps.config.roots.drafts, p.courseId, `${data.runId}.json`)
            : undefined;
      if ((data as { drafted?: unknown }).drafted === 0) {
        return fail('NOTHING_PRODUCED', reasons(paid.warnings), paid.data);
      }
      if (!file || !existsSync(file)) {
        return fail(
          'RUN_RECORD_MISSING',
          `The run's record was not found${file ? ` at ${file}` : ''}, so nothing was checked or put in review.`,
          paid.data,
        );
      }
      saved = true;
      const items =
        (
          JSON.parse(readFileSync(file, 'utf8')) as {
            items?: { itemId: string; languageCode: string }[];
          }
        ).items ?? [];
      result.produced = new Set(items.map((i) => i.itemId)).size;
      if (!items.length) {
        return fail('NOTHING_PRODUCED', reasons(paid.warnings), paid.data);
      }
      // 2 and 3. The checks on what it produced, then into the caller's review queue, except shared
      // tiles that are already approved. Only a text run lists the items it reused: a voicing run's
      // `reused` is how many clips came from the cache (2026-12-28: reading it as a list crashed).
      const reused = (data as { reused?: unknown }).reused;
      const approved = new Set(
        (Array.isArray(reused) ? (reused as { itemId: string; status: string }[]) : [])
          .filter((i) => i.status === 'approved')
          .map((i) => i.itemId),
      );
      const refused = await checkAndAssign(step, {
        check: items,
        assign: items.map((i) => i.itemId).filter((id) => !approved.has(id)),
        reviewerId: p.reviewerId,
        onChecked: (n) => (result.checked += n),
        onAllChecked: () => (job.progress = { done: 2, total: 3 }),
        onFaults: (ids) => (result.heldBack = ids.length),
        onAssigned: (n) => (result.assigned = n),
      });
      if (refused) return notSubmitted(refused, paid.data);
      await unitTexts(job, p, step);
      job.progress = { done: 3, total: 3 };
      finish('succeeded', paid);
    } catch (e) {
      const crash = {
        ok: false,
        errors: [{ code: 'CRASH', message: (e as Error).message }],
        warnings: [],
      };
      if (saved) notSubmitted(crash);
      else finish('failed', crash);
    }
  }

  return {
    /** Whether a paid job is running: only one at a time. */
    running: () => [...jobs.values()].some((j) => j.state === 'running'),
    start(p: {
      userId: string;
      token: string;
      operation: string;
      command: string;
      values: Values;
      key: string;
      courseId: string;
      reviewerId: string;
    }): JobView {
      const startMs = deps.now();
      const job: Job = {
        jobId: randomUUID(),
        operation: p.operation,
        courseId: p.courseId,
        ...(typeof p.values.unit === 'string' ? { unitId: p.values.unit } : {}),
        ...(p.values['redo-requested'] ? { redoRequested: true } : {}),
        state: 'running',
        startedAt: new Date(startMs).toISOString(),
        progress: { done: 0, total: 3 },
        userId: p.userId,
        token: p.token,
        startMs,
      };
      jobs.set(job.jobId, job);
      void pipeline(job, p);
      return view(job);
    },
    /** The caller's jobs for a unit since the console started, newest first, so a page opened again
     * shows a run still going, or how the last one ended. */
    list(userId: string, courseId: string, unitId: string): JobView[] {
      return [...jobs.values()]
        .filter((j) => j.userId === userId && j.courseId === courseId && j.unitId === unitId)
        .reverse()
        .map(view);
    },
    /** The job, for its owner; a newer token replaces the job's. */
    poll(jobId: string, userId: string, token: string): JobView | undefined {
      const job = jobs.get(jobId);
      if (!job || job.userId !== userId) return undefined;
      if (job.state === 'running') job.token = token;
      return view(job);
    },
  };
}

export type JobRunner = ReturnType<typeof createJobRunner>;

/** Release builds awaiting the maintainer's confirmation (spec 002 T092; data-model.md §3):
 * 30 minutes, single use, for the caller who built, with a fingerprint of the course's files so a
 * publish after the course changed is refused. */
export const BUILD_TTL_MS = 30 * 60_000;

export type StoredBuild = {
  buildId: string;
  userId: string;
  courseId: string;
  out: string;
  fingerprint: string;
  expiresAt: number;
};

export function createBuildStore(now: () => number) {
  const held = new Map<string, StoredBuild>();
  return {
    put(b: Omit<StoredBuild, 'buildId' | 'expiresAt'>): StoredBuild {
      const stored = { ...b, buildId: randomUUID(), expiresAt: now() + BUILD_TTL_MS };
      held.set(stored.buildId, stored);
      return stored;
    },
    take(buildId: string, userId: string): StoredBuild | undefined {
      const b = held.get(buildId);
      held.delete(buildId);
      return b && b.userId === userId && b.expiresAt > now() ? b : undefined;
    },
  };
}

export type BuildStore = ReturnType<typeof createBuildStore>;
