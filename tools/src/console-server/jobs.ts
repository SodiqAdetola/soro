// Paid jobs (spec 002 T068; research D6; data-model.md `Job`): drafting or synthesis, then the
// checks on what it produced, then assignment to the caller for review. In memory, one paid job at
// a time. The provider key and AI_LIVE are given to the paid step only; the checks and the
// assignment run without them. Each step uses the job's current access token: a poll by the same
// reviewer with a newer token replaces it, so a long run does not outlive the session it started
// with. The actual cost is read back from the cost log.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { costLogPath, jsonlCostLog } from '../lib/ai.ts';
import type { Outcome, Values } from '../lib/command.ts';
import type { BridgeConfig, RunCommand } from './operation.ts';

export type JobState = 'running' | 'succeeded' | 'failed';

export type JobView = {
  jobId: string;
  operation: string;
  state: JobState;
  startedAt: string;
  progress: { done: number; total: number };
  outcome?: Outcome;
  actualUsd?: number;
};

type Job = JobView & { userId: string; token: string; startMs: number };

const TASK_OF: Record<string, string[]> = {
  synthesize: ['tts.synthesize'],
  'draft.item': ['draft.item'],
  'draft.sentence': ['draft.sentence'],
  'draft.alternatives': ['draft.alternatives'],
};

export function createJobRunner(deps: {
  config: BridgeConfig;
  now: () => number;
  runner: (token: string) => RunCommand;
}) {
  const jobs = new Map<string, Job>();
  const view = ({ userId: _u, token: _t, startMs: _s, ...v }: Job): JobView => v;

  async function pipeline(
    job: Job,
    p: { command: string; values: Values; key: string; courseId: string; reviewerId: string },
  ) {
    const step = (name: string, values: Values, extraEnv?: Record<string, string>) =>
      deps.runner(job.token)(name, values, extraEnv);
    const finish = (state: JobState, outcome: Outcome) => {
      const tasks = TASK_OF[job.operation] ?? [];
      const spent = jsonlCostLog(costLogPath({ ...deps.config.ctx, env: deps.config.ctx.env }))
        .read()
        .filter((e) => tasks.includes(e.task) && Date.parse(e.at) >= job.startMs)
        .reduce((s, e) => s + e.costUsd, 0);
      Object.assign(job, { state, outcome, actualUsd: Math.round(spent * 1e6) / 1e6 });
    };
    try {
      // 1. The paid step: the only one with the key and AI_LIVE.
      const paid = await step(p.command, p.values, { GEMINI_API_KEY: p.key, AI_LIVE: '1' });
      job.progress = { done: 1, total: 3 };
      if (!paid.ok) return finish('failed', paid);
      const runId = (paid.data as { runId?: unknown } | undefined)?.runId;
      const file =
        typeof runId === 'string' && deps.config.roots.drafts
          ? path.join(deps.config.roots.drafts, p.courseId, `${runId}.json`)
          : undefined;
      const items =
        file && existsSync(file)
          ? ((
              JSON.parse(readFileSync(file, 'utf8')) as {
                items?: { itemId: string; languageCode: string }[];
              }
            ).items ?? [])
          : [];
      // 2. The checks on what it produced, per language (evidence before any review).
      for (const language of [...new Set(items.map((i) => i.languageCode))]) {
        const ids = [
          ...new Set(items.filter((i) => i.languageCode === language).map((i) => i.itemId)),
        ];
        const checked = await step('check', { language, items: ids.join(',') });
        if (!checked.ok) return finish('failed', checked);
      }
      job.progress = { done: 2, total: 3 };
      // 3. Into the caller's review queue.
      if (items.length) {
        const ids = [...new Set(items.map((i) => i.itemId))];
        const assigned = await step('review assign', {
          items: ids.join(','),
          reviewer: p.reviewerId,
        });
        if (!assigned.ok) return finish('failed', assigned);
      }
      job.progress = { done: 3, total: 3 };
      finish('succeeded', paid);
    } catch (e) {
      finish('failed', {
        ok: false,
        errors: [{ code: 'CRASH', message: (e as Error).message }],
        warnings: [],
      });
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
