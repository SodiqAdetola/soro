// Saved runs that never reached review (added 2026-12-28; contracts/local-api.md "Drafting and
// synthesis"). A run is written to the drafts folder as soon as it is paid for; when a later step
// fails, its items can be put in review from there. Owner-only. No provider call, no key, no cost.
//
// GET  /courses/:courseId/units/:unitId/saved-runs  `draft pending`: how many items wait, by run.
// POST the same path                                submits, checks and assigns to the caller what
//                                                   each run still needs, oldest run first.
import type { PendingRun } from '../../commands/draft.ts';
import type { Outcome } from '../../lib/command.ts';
import { refuse } from '../auth.ts';
import { operation, type OpArgs } from '../operation.ts';
import { checkAndAssign } from '../queue-run.ts';
import type { ApiResult } from '../server.ts';
import { courseFor } from './common.ts';

type Args = OpArgs<undefined, undefined>;

async function pendingRuns({
  config,
  session,
  params,
  run,
}: Args): Promise<{ ok: true; runs: PendingRun[] } | { ok: false; result: Outcome | ApiResult }> {
  const course = courseFor(config, session, params.courseId!);
  if (!course.ok) return course;
  const r = await run('draft pending', { course: params.courseId!, unit: params.unitId! });
  if (!r.ok) return { ok: false, result: r };
  return { ok: true, runs: (r.data as { runs: PendingRun[] }).runs };
}

const path = '/courses/:courseId/units/:unitId/saved-runs';

export const savedRunOperations = [
  operation({
    method: 'GET',
    path,
    gateway: 'O',
    async handle(args) {
      // A run still going is not a run left behind.
      if (args.paid.jobs.running()) {
        return { ok: true, data: { runs: [] }, errors: [], warnings: [] };
      }
      const p = await pendingRuns(args);
      if (!p.ok) return p.result;
      return {
        ok: true,
        data: {
          runs: p.runs.map(({ runId, task, createdAt, items }) => ({
            runId,
            task,
            createdAt,
            items: items.length,
          })),
        },
        errors: [],
        warnings: [],
      };
    },
  }),
  operation({
    method: 'POST',
    path,
    saves: 'a saved run',
    gateway: 'O',
    async handle(args) {
      const { params, session, run, paid } = args;
      if (paid.jobs.running()) {
        const r = refuse(409, 'JOB_RUNNING', 'A paid run is already in progress.');
        return { status: r.status, body: r.outcome };
      }
      const p = await pendingRuns(args);
      if (!p.ok) return p.result;
      let assigned = 0;
      for (const saved of p.runs) {
        if (saved.items.some((i) => i.needs === 'submit')) {
          const r = await run('draft submit', { course: params.courseId!, run: saved.runId });
          if (!r.ok) return r;
        }
        const refused = await checkAndAssign(run, {
          check: saved.items.filter((i) => i.needs !== 'assign'),
          assign: saved.items.map((i) => i.itemId),
          reviewerId: session.reviewerId,
          onAssigned: (n) => (assigned += n),
        });
        if (refused) return refused;
      }
      return {
        ok: true,
        data: { runs: p.runs.map((r) => r.runId), assigned },
        errors: [],
        warnings: [],
      };
    },
  }),
];
