// Course, Unit and Lesson schemas (data-model.md "Course, Unit and Lesson"; FR-003, FR-004).
//
// On disk a course directory holds `course.json` (the Course with its units inline),
// `lessons.json` (Lesson[]), `exercises.json` (Exercise[]) and `items.json` (ContentItem[]).
import { z } from 'zod';
import { idSchema, languageCodeSchema, semverSchema, strictnessMapSchema } from './common.ts';

export const LESSON_MIN_EXERCISES = 10;
export const LESSON_MAX_EXERCISES = 15;

export const unitStageSchema = z.enum(['recognition', 'mixed', 'production']);

export const unitSchema = z.strictObject({
  unitId: idSchema,
  order: z.int().min(1),
  stage: unitStageSchema,
  /** Lesson IDs, in order. */
  lessons: z.array(idSchema).min(1),
});

const uniqueBy = <T>(items: T[], key: (t: T) => string | number) =>
  new Set(items.map(key)).size === items.length;

export const courseSchema = z
  .strictObject({
    /** Unique; a target taught from a base, e.g. `yo-from-en` (constitution Principle I). */
    courseId: idSchema,
    targetLanguage: languageCodeSchema,
    baseLanguage: languageCodeSchema,
    version: semverSchema,
    units: z.array(unitSchema).min(1),
  })
  .refine((c) => uniqueBy(c.units, (u) => u.unitId), { message: 'duplicateUnit', path: ['units'] })
  .refine((c) => uniqueBy(c.units, (u) => u.order), { message: 'duplicateOrder', path: ['units'] })
  .refine(
    (c) =>
      uniqueBy(
        c.units.flatMap((u) => u.lessons),
        (l) => l,
      ),
    {
      message: 'duplicateLesson',
      path: ['units'],
    },
  );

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
export type UnitStage = z.infer<typeof unitStageSchema>;
export type Lesson = z.infer<typeof lessonSchema>;
