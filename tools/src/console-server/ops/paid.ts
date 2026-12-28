// Drafting and synthesis, in two steps (spec 002 T069; contracts/local-api.md "Drafting and
// synthesis" and "Local server security" step 6; research D6, D7). Owner-only.
//
// POST /estimates  runs `draft --estimate` or `content synthesize --estimate`: no provider call,
//                  no key. The estimate is held for 10 minutes, single use, for this caller.
// POST /jobs       needs `confirmed: true` and that estimate's ID, every time. In this order:
//                  CONFIRMATION_REQUIRED, JOB_RUNNING, ESTIMATE_STALE (unknown, used, expired or
//                  another's), SESSION_EXPIRING (the session ends within 5 minutes), then the
//                  estimate is run again: ESTIMATE_STALE if what the run would do has changed,
//                  OVER_CAP if it no longer fits, UNREVIEWED_DRAFT if the unit has an earlier draft
//                  still undecided and the request does not say `replaceUnreviewed: true`
//                  (drafting again supersedes it; added 2026-12-27), APPROVED_DRAFT if the unit's
//                  newest draft of that task has approved items and the request does not say
//                  `replaceApproved: true` (drafting a finished step again; added the same day).
//                  Only then is the key read
//                  from the Keychain, once, for this job (KEY_UNAVAILABLE without one).
// GET /jobs        the caller's jobs for a unit since the console started, newest first.
// GET /jobs/:jobId the job's state; the poll's token replaces the job's.
import { SENTENCE_TARGET_MAX } from '@soro/content-schema';
import { z } from 'zod';
import type { Values } from '../../lib/command.ts';
import { refuse } from '../auth.ts';
import { estimateHash } from '../estimates.ts';
import { operation } from '../operation.ts';
import type { ApiResult } from '../server.ts';
import { courseFor } from './common.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
const SESSION_MARGIN_MS = 5 * 60_000;

const conflict = (code: string, message: string): ApiResult => {
  const r = refuse(409, code, message);
  return { status: r.status, body: r.outcome };
};

export const estimateBody = z.strictObject({
  operation: z.enum(['draft.item', 'draft.sentence', 'draft.alternatives', 'synthesize']),
  courseId: id,
  unitId: id.optional(),
  sentenceId: id.optional(),
  learningItemId: id.optional(),
  direction: z.enum(['targetToBase', 'baseToTarget']).optional(),
  count: z.int().min(1).max(SENTENCE_TARGET_MAX).optional(),
  /** `draft.sentence`: draft the unit's sentences again instead of adding to them. */
  replace: z.boolean().optional(),
  redoRequested: z.boolean().optional(),
});

type EstimateRequest = z.infer<typeof estimateBody>;

/** The command and its values for a run (without --estimate). */
function commandFor(b: EstimateRequest): { command: string; values: Values } {
  if (b.operation === 'synthesize') {
    return {
      command: 'content synthesize',
      values: {
        course: b.courseId,
        ...(b.unitId ? { unit: b.unitId } : {}),
        ...(b.redoRequested ? { 'redo-requested': true } : {}),
      },
    };
  }
  return {
    command: 'draft',
    values: {
      course: b.courseId,
      task: b.operation,
      ...(b.unitId ? { unit: b.unitId } : {}),
      ...(b.sentenceId ? { sentence: b.sentenceId } : {}),
      ...(b.learningItemId ? { 'learning-item': b.learningItemId } : {}),
      ...(b.direction ? { direction: b.direction } : {}),
      ...(b.count !== undefined ? { count: String(b.count) } : {}),
      ...(b.replace ? { replace: true } : {}),
    },
  };
}

export const paidOperations = [
  operation({
    method: 'POST',
    path: '/estimates',
    gateway: 'O',
    body: estimateBody,
    async handle({ body, session, config, run, paid }) {
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      const { command, values } = commandFor(body);
      const r = await run(command, { ...values, estimate: true });
      if (!r.ok) return r;
      const data = r.data as Record<string, unknown>;
      const stored = paid.estimates.put({
        userId: session.userId,
        operation: body.operation,
        command,
        values,
        data,
      });
      // The rendered prompt stays on this computer's side: it is part of the hash, not shown.
      const { prompt: _prompt, ...shown } = data;
      return {
        ...r,
        data: {
          ...shown,
          estimateId: stored.estimateId,
          expiresAt: new Date(stored.expiresAt).toISOString(),
        },
      };
    },
  }),
  operation({
    method: 'POST',
    path: '/jobs',
    gateway: 'O',
    body: z.strictObject({
      estimateId: z.string().max(100),
      confirmed: z.unknown().optional(),
      /** The caller confirmed that drafting again supersedes the unit's undecided draft. */
      replaceUnreviewed: z.boolean().optional(),
      /** The caller confirmed drafting again a step whose draft is already approved. */
      replaceApproved: z.boolean().optional(),
    }),
    async handle({ body, session, token, run, paid }) {
      if (body.confirmed !== true) {
        return conflict('CONFIRMATION_REQUIRED', 'Confirm this run in the dialog, every time.');
      }
      if (paid.jobs.running()) return conflict('JOB_RUNNING', 'A paid run is already in progress.');
      const est = paid.estimates.take(body.estimateId, session.userId);
      if (!est)
        return conflict('ESTIMATE_STALE', 'This estimate is no longer valid. Estimate again.');
      if (Date.parse(session.expiresAt) - paid.now() < SESSION_MARGIN_MS) {
        return conflict(
          'SESSION_EXPIRING',
          'Your session ends in a few minutes. Sign in again first.',
        );
      }
      const again = await run(est.command, { ...est.values, estimate: true });
      if (!again.ok) return again;
      const data = again.data as Record<string, unknown>;
      if (estimateHash(data) !== est.hash) {
        return conflict('ESTIMATE_STALE', 'What this run would do has changed. Estimate again.');
      }
      if (data.fits !== true) return conflict('OVER_CAP', 'This run no longer fits under the cap.');
      if (data.unreviewedDraft && body.replaceUnreviewed !== true) {
        return conflict(
          'UNREVIEWED_DRAFT',
          'This unit has an earlier draft that is not reviewed yet. Confirm that this run replaces it.',
        );
      }
      if (data.approvedDraft && body.replaceApproved !== true) {
        return conflict(
          'APPROVED_DRAFT',
          'This step is already drafted and approved. Confirm that you want to draft it again.',
        );
      }
      const key = await paid.keychain();
      if (!key.ok) {
        return conflict(
          'KEY_UNAVAILABLE',
          'No provider key in the Keychain (soro-gemini-api-key).',
        );
      }
      const job = paid.jobs.start({
        userId: session.userId,
        token,
        operation: est.operation,
        command: est.command,
        values: est.values,
        key: key.key,
        courseId: String(est.values.course),
        reviewerId: session.reviewerId,
      });
      return { status: 202, body: { ok: true, data: job, errors: [], warnings: [] } };
    },
  }),
  operation({
    method: 'GET',
    path: '/jobs',
    gateway: 'O',
    query: z.strictObject({ courseId: id, unitId: id }),
    async handle({ query, session, paid }) {
      const jobs = paid.jobs.list(session.userId, query.courseId, query.unitId);
      return { ok: true, data: { jobs }, errors: [], warnings: [] };
    },
  }),
  operation({
    method: 'GET',
    path: '/jobs/:jobId',
    gateway: 'O',
    async handle({ params, session, token, paid }) {
      const job = paid.jobs.poll(params.jobId!, session.userId, token);
      if (!job) {
        const r = refuse(404, 'JOB_NOT_FOUND', 'No such job.');
        return { status: r.status, body: r.outcome };
      }
      return { ok: true, data: job, errors: [], warnings: [] };
    },
  }),
];
