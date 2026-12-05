// What a unit's spot check must cover, and the `--env prod` build rules (T278; FR-097, SC-036;
// data-model.md `SpotCheck`). A check covers the items the unit introduces, every sentence of the
// unit and every clip they use, by ID.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { spotCheckCoverage, spotChecksFileSchema, type SpotCheck } from '@soro/content-schema';
import type { Issue } from './issues.ts';

type Raw = Record<string, unknown>;
const readList = (dir: string, file: string): Raw[] => {
  const f = path.join(dir, file);
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Raw[]) : [];
};

export type UnitScope = {
  unitId: string;
  learningItemIds: string[];
  sentenceIds: string[];
  audioItemIds: string[];
  /** Every content item the check covers (forms, meanings, sentences, tiles, clips). */
  itemIds: string[];
};

export function readCourseForSpotCheck(dir: string) {
  const items = new Map(readList(dir, 'items.json').map((i) => [String(i.itemId), i]));
  const course = JSON.parse(readFileSync(path.join(dir, 'course.json'), 'utf8')) as {
    sections?: { units?: { unitId: string }[] }[];
  };
  return {
    unitIds: (course.sections ?? []).flatMap((s) => (s.units ?? []).map((u) => u.unitId)),
    learningItems: readList(dir, 'learning-items.json'),
    sentences: readList(dir, 'sentences.json'),
    items,
    checks: spotChecksFileSchema.parse(readList(dir, 'spot-checks.json')),
  };
}
export type CourseForSpotCheck = ReturnType<typeof readCourseForSpotCheck>;

export function unitScope(c: CourseForSpotCheck, unitId: string): UnitScope {
  const lis = c.learningItems.filter((l) => l.unitId === unitId);
  const sentences = c.sentences.filter((s) => s.unitId === unitId);
  const strings = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  const textIds = [
    ...lis.flatMap((l) => [...strings(l.formItemIds), String(l.meaningItemId)]),
    ...sentences.flatMap((s) => [
      String(s.targetItemId),
      String(s.meaningItemId),
      ...strings(s.targetTileItemIds),
      ...strings(s.baseTileItemIds),
      ...strings(s.acceptedTargetItemIds),
      ...strings(s.acceptedMeaningItemIds),
    ]),
  ];
  const clips = [
    ...new Set(
      textIds.flatMap((id) => {
        const clip = c.items.get(id)?.audioItemId;
        return typeof clip === 'string' ? [clip] : [];
      }),
    ),
  ];
  return {
    unitId,
    learningItemIds: lis.map((l) => String(l.learningItemId)),
    sentenceIds: sentences.map((s) => String(s.sentenceId)),
    audioItemIds: clips,
    itemIds: [...new Set([...textIds, ...clips])],
  };
}

/** True when `reviewerId` approved any item the check covers (from the approval records). */
export function approvedBy(c: CourseForSpotCheck, scope: UnitScope, reviewerId: string): boolean {
  return scope.itemIds.some((id) => {
    const approver = (c.items.get(id)?.approval as Raw | undefined)?.approver as Raw | undefined;
    return approver?.kind === 'human' && approver.reviewerId === reviewerId;
  });
}

/** SPOT_CHECK_MISSING and SPOT_CHECK_STALE fail a prod build; a check whose checker also approved
 * the content warns (SPOT_CHECK_SAME_APPROVER) until a second fluent speaker is found (T291). */
export function spotCheckRules(dir: string, errors: Issue[], warnings: Issue[]): void {
  const c = readCourseForSpotCheck(dir);
  for (const unitId of c.unitIds) {
    const cov = spotCheckCoverage(unitScope(c, unitId), c.checks as SpotCheck[]);
    if (cov.status === 'missing') errors.push({ code: 'SPOT_CHECK_MISSING', unitId });
    else if (cov.status === 'stale') {
      errors.push({
        code: 'SPOT_CHECK_STALE',
        unitId,
        message: `not checked: ${cov.added.join(', ')}`,
      });
    } else if (cov.sameAsApprover) {
      warnings.push({
        code: 'SPOT_CHECK_SAME_APPROVER',
        unitId,
        message: 'the checker also approved this content',
      });
    }
  }
}
