// The dashboard's data (spec 002 T060; contracts/local-api.md "Session and dashboard"):
// `GET /courses/:courseId/status` runs `soro status` (review-only), `GET /budget` runs
// `soro budget status` (owner-only). `POST /content/pull` runs `soro content pull` (owner-only;
// added 2026-12-27): it brings a unit's approved words, phrases and sentences into the course
// files, which drafting sentences and voicing read, so the draft page runs it before those steps.
import { z } from 'zod';
import { operation } from '../operation.ts';
import { courseFor } from './common.ts';

export const dashboardOperations = [
  // `soro doctor` (added 2026-12-29): read-only. What it finds is its answer, so a fault it reports
  // is not a refusal of the call.
  operation({
    method: 'GET',
    path: '/doctor',
    gateway: 'O',
    async handle({ run }) {
      const r = await run('doctor', {});
      return r.data ? { ...r, ok: true, errors: [] } : r;
    },
  }),
  // Whether the last changes are in the content repository (saver.ts; added 2026-12-29).
  operation({
    method: 'GET',
    path: '/content/saved',
    gateway: 'O',
    handle: ({ config }) =>
      Promise.resolve({
        ok: true,
        data: config.saver?.state() ?? { state: 'idle' },
        errors: [],
        warnings: [],
      }),
  }),
  operation({
    method: 'GET',
    path: '/courses/:courseId/status',
    gateway: 'R',
    query: z.strictObject({
      unitId: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
        .optional(),
    }),
    async handle({ params, query, session, config, run }) {
      const course = courseFor(config, session, params.courseId!);
      if (!course.ok) return course.result;
      return run('status', {
        course: params.courseId,
        ...(query.unitId ? { unit: query.unitId } : {}),
      });
    },
  }),
  operation({
    method: 'GET',
    path: '/budget',
    gateway: 'O',
    query: z.strictObject({
      month: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .optional(),
    }),
    handle: ({ query, run }) => run('budget status', query.month ? { month: query.month } : {}),
  }),
  operation({
    method: 'POST',
    path: '/content/pull',
    saves: 'approved content',
    gateway: 'O',
    body: z.strictObject({ courseId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/) }),
    async handle({ body, session, config, run }) {
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      return run('content pull', { course: body.courseId });
    },
  }),
];
