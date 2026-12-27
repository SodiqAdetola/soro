// `soro review spot-check record` (T278; FR-097; contracts/tools-cli.md): records a unit's spot
// check in the course's append-only `spot-checks.json`. The check lists the unit's introduced
// items, its sentences and every clip they use, worked out from the course files; `sameAsApprover`
// comes from the approval records and is never typed. Local files only: no network.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  reviewerIdSchema,
  spotCheckSchema,
  spotCheckCoverage,
  type SpotCheck,
} from '@soro/content-schema';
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

/** `soro review spot-check status` (spec 002 T073; FR-025, FR-026; research D12;
 * data-model.md `SpotCheckStatus`): what a unit's spot check would cover now, its last check, what
 * was added since (in scope, not covered: what makes the build call the check stale) and what was
 * corrected since (covered, with a part approved after the check), and whether the would-be
 * checker (`--reviewer`) approved any of it, worked out from the approval records. Read-only. */
export const spotCheckStatusCommand: Command = {
  name: 'review spot-check status',
  summary:
    "A unit's spot-check scope, its last check, what was added and corrected since, and whether the checker approved any of it.",
  usage:
    'soro review spot-check status --course <id> --unit <id> [--reviewer <rev-xx-NN>] [--courses <dir>] [--content <dir>]',
  options: {
    course: { type: 'string' },
    unit: { type: 'string' },
    reviewer: { type: 'string' },
    courses: { type: 'string' },
    content: { type: 'string' },
  },
  async run(values, ctx) {
    for (const k of ['course', 'unit'] as const) {
      if (typeof values[k] !== 'string') throw new UsageError(`--${k} is required`);
    }
    const reviewer = typeof values.reviewer === 'string' ? values.reviewer : undefined;
    if (reviewer !== undefined && !reviewerIdSchema.safeParse(reviewer).success) {
      throw new UsageError('--reviewer must be a pseudonymous reviewer ID (rev-<code>-NN)');
    }
    const dir = findCourseDir(
      contentRoot(values, ctx),
      String(values.course),
      coursesRoot(values, ctx),
    );
    if (!dir) return failed('COURSE_NOT_FOUND', String(values.course));
    const c = readCourseForSpotCheck(dir);
    const unitId = String(values.unit);
    if (!c.unitIds.includes(unitId)) return failed('UNIT_NOT_FOUND', unitId);
    const scope = unitScope(c, unitId);
    const last = (c.checks as SpotCheck[])
      .filter((x) => x.unitId === unitId)
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
      .at(-1);
    const coverage = spotCheckCoverage(scope, c.checks as SpotCheck[]);
    const addedSince =
      coverage.status === 'stale'
        ? coverage.added
        : coverage.status === 'missing'
          ? [...scope.learningItemIds, ...scope.sentenceIds, ...scope.audioItemIds]
          : [];
    // A covered learning item, sentence or clip is corrected since when any of its parts has an
    // approval later than the check.
    const approvedAfter = (itemId: string) => {
      const at = (c.items.get(itemId)?.approval as { approvedAt?: unknown } | undefined)
        ?.approvedAt;
      return !!last && typeof at === 'string' && at > last.at;
    };
    const strings = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    const text = (id: string) => {
      const t = c.items.get(id)?.text;
      return typeof t === 'string' ? t : '';
    };
    const partsOf = new Map<string, string[]>([
      ...c.learningItems.map(
        (l) =>
          [String(l.learningItemId), [...strings(l.formItemIds), String(l.meaningItemId)]] as [
            string,
            string[],
          ],
      ),
      ...c.sentences.map(
        (s) =>
          [
            String(s.sentenceId),
            [
              String(s.targetItemId),
              String(s.meaningItemId),
              ...strings(s.acceptedTargetItemIds),
              ...strings(s.acceptedMeaningItemIds),
              ...strings(s.targetTileItemIds),
              ...strings(s.baseTileItemIds),
            ],
          ] as [string, string[]],
      ),
    ]);
    const covered = last
      ? [...last.learningItemIds, ...last.sentenceIds, ...last.audioItemIds]
      : [];
    const correctedSince = covered.filter((id) => (partsOf.get(id) ?? [id]).some(approvedAfter));
    return {
      ok: true,
      data: {
        unitId,
        scope: {
          learningItemIds: scope.learningItemIds,
          sentenceIds: scope.sentenceIds,
          audioItemIds: scope.audioItemIds,
        },
        ...(last ? { last } : {}),
        addedSince,
        correctedSince,
        sameAsApprover: reviewer ? approvedBy(c, scope, reviewer) : (last?.sameAsApprover ?? false),
        // What the checker reads and hears, as stored (FR-019).
        content: {
          learningItems: c.learningItems
            .filter((l) => l.unitId === unitId)
            .map((l) => ({
              learningItemId: String(l.learningItemId),
              forms: strings(l.formItemIds).map(text),
              meaning: text(String(l.meaningItemId)),
            })),
          sentences: c.sentences
            .filter((x) => x.unitId === unitId)
            .map((x) => ({
              sentenceId: String(x.sentenceId),
              text: text(String(x.targetItemId)),
              translation: text(String(x.meaningItemId)),
            })),
          clips: scope.audioItemIds.map((id) => {
            const clip = c.items.get(id);
            return {
              itemId: id,
              version: Number(clip?.version ?? 1),
              text: typeof clip?.text === 'string' ? clip.text : '',
            };
          }),
        },
      },
      errors: [],
      warnings: [],
    };
  },
};
