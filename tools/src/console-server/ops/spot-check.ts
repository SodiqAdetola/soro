// A unit's spot check (spec 002 T074; contracts/local-api.md "Spot checks"; FR-025, FR-026).
// GET runs `soro review spot-check status` with the caller as the would-be checker; POST runs
// `soro review spot-check record`. The reviewer is always the caller's own reviewer ID, from the
// session, never sent by the browser.
import { z } from 'zod';
import { operation } from '../operation.ts';
import { courseFor } from './common.ts';

export const spotCheckOperations = [
  operation({
    method: 'GET',
    path: '/courses/:courseId/units/:unitId/spot-check',
    gateway: 'R',
    async handle({ params, session, config, run }) {
      const course = courseFor(config, session, params.courseId!);
      if (!course.ok) return course.result;
      return run('review spot-check status', {
        course: params.courseId,
        unit: params.unitId,
        reviewer: session.reviewerId,
      });
    },
  }),
  operation({
    method: 'POST',
    path: '/courses/:courseId/units/:unitId/spot-check',
    saves: 'a spot check',
    gateway: 'R',
    body: z.strictObject({
      result: z.enum(['passed', 'problemsFixed']),
      note: z.string().min(1).max(500).optional(),
    }),
    async handle({ params, body, session, config, run }) {
      const course = courseFor(config, session, params.courseId!);
      if (!course.ok) return course.result;
      return run('review spot-check record', {
        course: params.courseId,
        unit: params.unitId,
        reviewer: session.reviewerId,
        result: body.result,
        ...(body.note ? { note: body.note } : {}),
      });
    },
  }),
];
