// T014: Course, Unit and Lesson schemas.
import { describe, expect, it } from 'vitest';
import { courseSchema, lessonSchema, unitSchema } from '../src/course.ts';
import { clone, exerciseIds, messages, validCourse, validLesson } from './fixtures.ts';

describe('courseSchema', () => {
  it('accepts a valid course', () => {
    expect(courseSchema.safeParse(validCourse()).success).toBe(true);
  });

  it.each(['courseId', 'targetLanguage', 'baseLanguage', 'version', 'units'])(
    'requires %s',
    (k) => {
      const c: Record<string, unknown> = validCourse();
      delete c[k];
      expect(courseSchema.safeParse(c).success).toBe(false);
    },
  );

  it('rejects duplicate unit ids, orders and lessons', () => {
    const c = clone(validCourse());
    c.units.push({ ...c.units[0]!, order: 2, lessons: ['l3'] });
    expect(messages(courseSchema.safeParse(c))).toContain('duplicateUnit');
    const d = clone(validCourse());
    d.units.push({ unitId: 'u2', order: 1, stage: 'mixed', lessons: ['l3'] });
    expect(messages(courseSchema.safeParse(d))).toContain('duplicateOrder');
    const e = clone(validCourse());
    e.units.push({ unitId: 'u2', order: 2, stage: 'mixed', lessons: ['l1'] });
    expect(messages(courseSchema.safeParse(e))).toContain('duplicateLesson');
  });
});

describe('unitSchema.stage', () => {
  it.each(['recognition', 'mixed', 'production'])('accepts %s', (stage) => {
    expect(unitSchema.safeParse({ unitId: 'u', order: 1, stage, lessons: ['l'] }).success).toBe(
      true,
    );
  });
  it('rejects other stages', () => {
    expect(
      unitSchema.safeParse({ unitId: 'u', order: 1, stage: 'advanced', lessons: ['l'] }).success,
    ).toBe(false);
  });
});

describe('lessonSchema.exerciseIds (FR-003: 10\u201315)', () => {
  it.each([10, 12, 15])('accepts %i exercises', (n) => {
    expect(lessonSchema.safeParse(validLesson({ exerciseIds: exerciseIds(n) })).success).toBe(true);
  });
  it('rejects 9 and 16 exercises', () => {
    expect(
      messages(lessonSchema.safeParse(validLesson({ exerciseIds: exerciseIds(9) }))),
    ).toContain('tooFewExercises');
    expect(
      messages(lessonSchema.safeParse(validLesson({ exerciseIds: exerciseIds(16) }))),
    ).toContain('tooManyExercises');
  });
  it('rejects duplicate exercise ids', () => {
    const ids = exerciseIds(11);
    ids[10] = ids[0]!;
    expect(messages(lessonSchema.safeParse(validLesson({ exerciseIds: ids })))).toContain(
      'duplicateExercise',
    );
  });
  it('accepts per-dimension default strictness', () => {
    expect(
      lessonSchema.safeParse(validLesson({ defaultStrictness: { tone: 'strict' } })).success,
    ).toBe(true);
    expect(
      lessonSchema.safeParse(validLesson({ defaultStrictness: { tone: 'loose' } })).success,
    ).toBe(false);
  });
});
