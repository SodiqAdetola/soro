// The dashboard's data (spec 002 T060; contracts/local-api.md "Session and dashboard"):
// `GET /courses/:courseId/status` runs `soro status` (review-only), `GET /budget` runs
// `soro budget status` (owner-only).
import { z } from 'zod';
import { operation } from '../operation.ts';
import { courseFor } from './common.ts';

export const dashboardOperations = [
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
];
