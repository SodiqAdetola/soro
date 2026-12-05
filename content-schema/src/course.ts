// Course, Section, Unit and Lesson schemas (data-model.md "Course, Section, Unit and Lesson";
// FR-003, FR-004, FR-069).
//
// On disk a course directory holds `course.json` (the Course with its sections and units inline),
// `lessons.json` (Lesson[]), `exercises.json` (Exercise[]), `items.json` (ContentItem[]),
// `learning-items.json` (LearningItem[]) and `tips.json` (Tip[]).
import { z } from 'zod';
import {
  idSchema,
  languageCodeSchema,
  semverSchema,
  sha256HexSchema,
  strictnessMapSchema,
} from './common.ts';

export const LESSON_MIN_EXERCISES = 10;
export const LESSON_MAX_EXERCISES = 15;
/** A unit review pool holds at most 60 exercises; a section review or jump-ahead pool 120
 * (data-model.md `Lesson.kind`). */
export const REVIEW_POOL_MAX = 60;
export const SECTION_POOL_MAX = 120;
/** A guidebook lists 1–8 key phrases (FR-094). */
export const KEY_PHRASES_MAX = 8;

/** core: a unit's lesson; review: the unit's review node; sectionReview: the section review node
 * (FR-103); jumpAhead: a section's jump-ahead test (FR-102). */
export const lessonKindSchema = z.enum(['core', 'review', 'sectionReview', 'jumpAhead']);
export type LessonKind = z.infer<typeof lessonKindSchema>;

export const unitStageSchema = z.enum(['recognition', 'mixed', 'production']);

/** CEFR levels (FR-069). The label shown to learners is a locale key (`course.level.A1`). */
export const cefrLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
export type CefrLevel = z.infer<typeof cefrLevelSchema>;

const uniqueBy = <T>(items: readonly T[], key: (t: T) => string | number) =>
  new Set(items.map(key)).size === items.length;

export const unitSchema = z
  .strictObject({
    unitId: idSchema,
    /** Unique within its section. */
    order: z.int().min(1),
    stage: unitStageSchema,
    /** An approved base-language item holding the unit's can-do statement (FR-069). */
    canDoItemId: idSchema,
    /** An approved base-language text item: the unit's real-life scenario, at most 200 grapheme
     * clusters (FR-088). */
    scenarioItemId: idSchema,
    /** The spine unit this unit teaches; course order follows spine order (FR-087). */
    spineUnitId: idSchema,
    /** For authors and reviewers only: the Companion Volume scale the goal was adapted from. Never
     * shown to learners and never descriptor text (R-19). */
    cefrRef: z.string().min(1).optional(),
    /** The unit's Tips, in display order (FR-072). */
    tipIds: z.array(idSchema).default([]),
    /** Items from earlier units the unit deliberately reuses, copied from the plan unit's
     * `recycledItems` (FR-104; T294). Empty in the course's first unit. */
    recycledItemIds: z.array(idSchema).default([]),
    /** 1–8 learning items the unit introduces: with the Tips, the unit's guidebook (FR-094). An
     * empty list is reported by checkCurriculum (GUIDEBOOK_INVALID). */
    keyPhraseIds: z.array(idSchema).max(KEY_PHRASES_MAX).default([]),
    /** Lesson IDs, in order; the last is the review node. */
    lessons: z.array(idSchema).min(1),
    /** The unit's review node (FR-093, FR-095). Stable: its completion completes the unit. */
    reviewLessonId: idSchema,
  })
  .refine((u) => uniqueBy(u.tipIds, (t) => t), { message: 'duplicateTip', path: ['tipIds'] })
  .refine((u) => uniqueBy(u.keyPhraseIds, (t) => t), {
    message: 'duplicateKeyPhrase',
    path: ['keyPhraseIds'],
  })
  .refine((u) => uniqueBy(u.recycledItemIds, (t) => t), {
    message: 'duplicateRecycledItem',
    path: ['recycledItemIds'],
  });

export const sectionSchema = z
  .strictObject({
    sectionId: idSchema,
    /** Unique within the course. */
    order: z.int().min(1),
    cefrLevel: cefrLevelSchema,
    /** The content hash of the approved plan section this section was generated from (FR-087).
     * Hand-made fixture sections have none. */
    designHash: sha256HexSchema.optional(),
    /** The section's jump-ahead test: on every section except the first (FR-102). */
    jumpAheadLessonId: idSchema.optional(),
    /** The section review node, after the section's last unit (FR-103). Stable. */
    reviewLessonId: idSchema,
    units: z.array(unitSchema).min(1),
  })
  .refine((s) => uniqueBy(s.units, (u) => u.order), { message: 'duplicateOrder', path: ['units'] });

export const courseSchema = z
  .strictObject({
    /** Unique; a target taught from a base, e.g. `yo-from-en` (constitution Principle I). */
    courseId: idSchema,
    targetLanguage: languageCodeSchema,
    baseLanguage: languageCodeSchema,
    version: semverSchema,
    /** The spine the course follows (FR-086). */
    spineId: idSchema,
    sections: z.array(sectionSchema).min(1),
  })
  .superRefine((c, ctx) => checkCourseIds(c.sections, ctx));

/** Section order and IDs, unit IDs and lesson IDs are unique across the course. Shared with the
 * course outline (pack.ts). */
export function checkCourseIds(
  sections: readonly {
    sectionId: string;
    order: number;
    reviewLessonId?: string | undefined;
    jumpAheadLessonId?: string | undefined;
    units: readonly { unitId: string; lessons: readonly string[] }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message, path: ['sections'] });
  if (!uniqueBy(sections, (s) => s.order)) issue('duplicateSectionOrder');
  if (!uniqueBy(sections, (s) => s.sectionId)) issue('duplicateSection');
  const units = sections.flatMap((s) => s.units);
  if (!uniqueBy(units, (u) => u.unitId)) issue('duplicateUnit');
  const lessonIds = [
    ...units.flatMap((u) => u.lessons),
    ...sections.flatMap((s) => [s.reviewLessonId, s.jumpAheadLessonId].filter((l) => l)),
  ];
  if (!uniqueBy(lessonIds, (l) => l!)) issue('duplicateLesson');
}

/** Lesson IDs in course order (data-model.md "Course order"; FR-005): sections by `order`, then
 * units by `order` with their lessons as listed (the review node last), then the section review
 * node. Jump-ahead tests are not in it: they are outside the unlock sequence (FR-102). */
export function courseLessonOrder(
  sections: readonly {
    order: number;
    reviewLessonId?: string | undefined;
    units: readonly { order: number; lessons: readonly string[] }[];
  }[],
): string[] {
  return [...sections]
    .sort((a, b) => a.order - b.order)
    .flatMap((s) => [
      ...[...s.units].sort((a, b) => a.order - b.order).flatMap((u) => u.lessons),
      ...(s.reviewLessonId ? [s.reviewLessonId] : []),
    ]);
}

/** Units in course order: section `order`, then unit `order` (data-model.md "Course order"). */
export function unitsInOrder<U extends { order: number }>(
  sections: readonly { order: number; units: readonly U[] }[],
): U[] {
  return [...sections]
    .sort((a, b) => a.order - b.order)
    .flatMap((s) => [...s.units].sort((a, b) => a.order - b.order));
}

/** What each kind holds (data-model.md `Lesson`): its scope, its exercise limits and what it
 * presents. */
const LESSON_KIND_RULES: Record<
  LessonKind,
  { scope: 'unitId' | 'sectionId'; max: number; present?: [number, number] }
> = {
  core: { scope: 'unitId', max: LESSON_MAX_EXERCISES },
  review: { scope: 'unitId', max: REVIEW_POOL_MAX, present: [10, 15] },
  // The spine's sectionReview.questions and jumpAhead.questions ranges (spine.ts).
  sectionReview: { scope: 'sectionId', max: SECTION_POOL_MAX, present: [15, 20] },
  jumpAhead: { scope: 'sectionId', max: SECTION_POOL_MAX, present: [10, 30] },
};

export const lessonSchema = z
  .strictObject({
    lessonId: idSchema,
    kind: lessonKindSchema.default('core'),
    /** Core and review lessons belong to a unit. */
    unitId: idSchema.optional(),
    /** Section review nodes and jump-ahead tests belong to a section. */
    sectionId: idSchema.optional(),
    order: z.int().min(1),
    /** A core lesson's 10–15 exercises (FR-003), or a pool the device chooses from. */
    exerciseIds: z
      .array(idSchema)
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'duplicateExercise' }),
    /** How many exercises a pool lesson presents (FR-003, FR-095, FR-102, FR-103). */
    presentCount: z.int().min(1).optional(),
    defaultStrictness: strictnessMapSchema.optional(),
  })
  .superRefine((l, ctx) => {
    const rule = LESSON_KIND_RULES[l.kind];
    const issue = (message: string, path: string) =>
      ctx.addIssue({ code: 'custom', message, path: [path] });
    const other = rule.scope === 'unitId' ? 'sectionId' : 'unitId';
    if (l[rule.scope] === undefined) issue('scopeMissing', rule.scope);
    if (l[other] !== undefined) issue('wrongScope', other);
    const n = l.exerciseIds.length;
    if (l.kind === 'core' && n < LESSON_MIN_EXERCISES) issue('tooFewExercises', 'exerciseIds');
    if (n > rule.max) issue('tooManyExercises', 'exerciseIds');
    if (!rule.present) {
      if (l.presentCount !== undefined) issue('presentCountNotAllowed', 'presentCount');
      return;
    }
    const [lo, hi] = rule.present;
    if (l.presentCount === undefined || l.presentCount < lo || l.presentCount > hi) {
      issue('presentCountOutOfRange', 'presentCount');
    } else if (n < l.presentCount) {
      issue('poolTooSmall', 'exerciseIds');
    }
  });

export type Course = z.infer<typeof courseSchema>;
export type Unit = z.infer<typeof unitSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type UnitStage = z.infer<typeof unitStageSchema>;
export type Lesson = z.infer<typeof lessonSchema>;
