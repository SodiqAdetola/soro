// Making a unit's lessons (added 2026-12-29): the step between approved audio and the spot check,
// which only the command line had. No AI and no cost. It brings approved content into the course
// (`soro content pull`), makes the unit's goal and scenario if they are not there (`soro unit
// texts`) and, once those are approved, generates the lessons (`soro course generate --unit`).
//
// The generator also reports the section's review, which needs every unit of the section: only what
// is wrong with this unit refuses the call.
import { operation } from '../operation.ts';
import { queueUnitTexts } from '../unit-texts.ts';
import { courseFor } from './common.ts';

export const lessonOperations = [
  operation({
    method: 'POST',
    path: '/courses/:courseId/units/:unitId/lessons',
    saves: 'lessons',
    gateway: 'O',
    async handle({ params, session, config, run }) {
      const course = courseFor(config, session, params.courseId!);
      if (!course.ok) return course.result;
      const at = { courseId: params.courseId!, unitId: params.unitId! };
      const pulled = await run('content pull', { course: at.courseId });
      if (!pulled.ok) return pulled;
      const texts = await queueUnitTexts(run, {
        ...at,
        reviewerId: session.reviewerId,
        baseLanguage: course.baseLanguage,
      });
      if (!texts.ok) return texts.outcome;
      if (texts.waiting) {
        return {
          ok: true,
          data: { made: false, textsToReview: texts.waiting },
          errors: [],
          warnings: [],
        };
      }
      const r = await run('course generate', { course: at.courseId, unit: at.unitId });
      const errors = r.errors.filter((e) => e.unitId === at.unitId || (!e.unitId && !e.sectionId));
      return errors.length
        ? { ok: false, errors, warnings: r.warnings }
        : { ok: true, data: { made: true, textsToReview: 0 }, errors: [], warnings: r.warnings };
    },
  }),
];
