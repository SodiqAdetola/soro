// `soro review spot-check record` (T278; FR-097; contracts/tools-cli.md): records a unit's spot
// check in the course's append-only `spot-checks.json`. The check lists the unit's introduced
// items, its sentences and every clip they use, worked out from the course files; `sameAsApprover`
// comes from the approval records and is never typed. Local files only: no network.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { reviewerIdSchema, spotCheckSchema } from '@soro/content-schema';
import { failed, UsageError, type Command } from '../lib/command.ts';
import { contentRoot, coursesRoot, findCourseDir, isPublicLocation } from '../lib/paths.ts';
import { approvedBy, readCourseForSpotCheck, unitScope } from '../lib/spot-check.ts';

export const spotCheckRecordCommand: Command = {
  name: 'review spot-check record',
  summary:
    "Record a unit's spot check: its items, sentences and clips. The result is passed or problemsFixed.",
  usage:
    'soro review spot-check record --course <id> --unit <id> --reviewer <rev-xx-NN> --result passed|problemsFixed [--note <text>] [--courses <dir>] [--content <dir>]',
  options: {
    course: { type: 'string' },
    unit: { type: 'string' },
    reviewer: { type: 'string' },
    result: { type: 'string' },
    note: { type: 'string' },
    courses: { type: 'string' },
    content: { type: 'string' },
  },
  async run(values, ctx) {
    for (const k of ['course', 'unit', 'reviewer', 'result'] as const) {
      if (typeof values[k] !== 'string') throw new UsageError(`--${k} is required`);
    }
    const reviewer = String(values.reviewer);
    if (!reviewerIdSchema.safeParse(reviewer).success) {
      throw new UsageError('--reviewer must be a pseudonymous reviewer ID (rev-<code>-NN)');
    }
    const result = String(values.result);
    if (result !== 'passed' && result !== 'problemsFixed') {
      throw new UsageError('--result must be passed or problemsFixed');
    }
    const dir = findCourseDir(
      contentRoot(values, ctx),
      String(values.course),
      coursesRoot(values, ctx),
    );
    if (!dir) return failed('COURSE_NOT_FOUND', String(values.course));
    if (isPublicLocation(dir, ctx)) {
      return failed('PUBLIC_REPOSITORY', `${dir} is inside this public repository`);
    }
    const c = readCourseForSpotCheck(dir);
    const unitId = String(values.unit);
    if (!c.unitIds.includes(unitId)) return failed('UNIT_NOT_FOUND', unitId);
    const scope = unitScope(c, unitId);
    const check = spotCheckSchema.parse({
      unitId,
      reviewerId: reviewer,
      at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      learningItemIds: scope.learningItemIds,
      sentenceIds: scope.sentenceIds,
      audioItemIds: scope.audioItemIds,
      result,
      sameAsApprover: approvedBy(c, scope, reviewer),
      ...(typeof values.note === 'string' ? { note: values.note } : {}),
    });
    writeFileSync(
      path.join(dir, 'spot-checks.json'),
      JSON.stringify([...c.checks, check], null, 2) + '\n',
    );
    return {
      ok: true,
      data: check,
      errors: [],
      warnings: check.sameAsApprover
        ? [
            {
              code: 'SPOT_CHECK_SAME_APPROVER',
              unitId,
              message: 'the checker also approved this content',
            },
          ]
        : [],
    };
  },
};
