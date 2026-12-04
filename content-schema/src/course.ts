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
    /** Lesson IDs, in order. */
    lessons: z.array(idSchema).min(1),
  })
  .refine((u) => uniqueBy(u.tipIds, (t) => t), { message: 'duplicateTip', path: ['tipIds'] })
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
    units: readonly { unitId: string; lessons: readonly string[] }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message, path: ['sections'] });
  if (!uniqueBy(sections, (s) => s.order)) issue('duplicateSectionOrder');
  if (!uniqueBy(sections, (s) => s.sectionId)) issue('duplicateSection');
  const units = sections.flatMap((s) => s.units);
  if (!uniqueBy(units, (u) => u.unitId)) issue('duplicateUnit');
  if (
    !uniqueBy(
      units.flatMap((u) => u.lessons),
      (l) => l,
    )
  )
    issue('duplicateLesson');
}

/** Units in course order: section `order`, then unit `order` (data-model.md "Course order"). */
export function unitsInOrder<U extends { order: number }>(
  sections: readonly { order: number; units: readonly U[] }[],
): U[] {
  return [...sections]
    .sort((a, b) => a.order - b.order)
    .flatMap((s) => [...s.units].sort((a, b) => a.order - b.order));
}

export const lessonSchema = z.strictObject({
  lessonId: idSchema,
  unitId: idSchema,
  order: z.int().min(1),
  /** 10–15 exercises (FR-003). */
  exerciseIds: z
    .array(idSchema)
    .min(LESSON_MIN_EXERCISES, { message: 'tooFewExercises' })
    .max(LESSON_MAX_EXERCISES, { message: 'tooManyExercises' })
    .refine((ids) => new Set(ids).size === ids.length, { message: 'duplicateExercise' }),
  defaultStrictness: strictnessMapSchema.optional(),
});

export type Course = z.infer<typeof courseSchema>;
export type Unit = z.infer<typeof unitSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type UnitStage = z.infer<typeof unitStageSchema>;
export type Lesson = z.infer<typeof lessonSchema>;
