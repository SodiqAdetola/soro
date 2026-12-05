// T014, T193: Course, Section, Unit and Lesson schemas (data-model.md "Course, Section, Unit and
// Lesson"; FR-003, FR-069).
import { describe, expect, it } from 'vitest';
import {
  courseLessonOrder,
  courseSchema,
  lessonSchema,
  sectionSchema,
  unitSchema,
} from '../src/course.ts';
import {
  clone,
  exerciseIds,
  messages,
  validCourse,
  validLesson,
  validSection,
  validUnit,
} from './fixtures.ts';

describe('courseSchema', () => {
  it('accepts a valid course', () => {
    expect(courseSchema.safeParse(validCourse()).success).toBe(true);
  });

  it.each(['courseId', 'targetLanguage', 'baseLanguage', 'version', 'sections'])(
    'requires %s',
    (k) => {
      const c: Record<string, unknown> = validCourse();
      delete c[k];
      expect(courseSchema.safeParse(c).success).toBe(false);
    },
  );

  it('no longer accepts units outside a section', () => {
    const { sections: _s, ...rest } = validCourse();
    expect(courseSchema.safeParse({ ...rest, units: [validUnit()] }).success).toBe(false);
  });

  it('rejects duplicate section orders', () => {
    const c = clone(validCourse());
    c.sections.push(
      validSection({
        sectionId: 's2',
        reviewLessonId: 'sr2',
        units: [validUnit({ unitId: 'u2', lessons: ['l3'], reviewLessonId: 'l3' })],
      }),
    );
    expect(messages(courseSchema.safeParse(c))).toContain('duplicateSectionOrder');
  });

  it('rejects duplicate section ids', () => {
    const c = clone(validCourse());
    c.sections.push(
      validSection({
        order: 2,
        reviewLessonId: 'sr2',
        units: [validUnit({ unitId: 'u2', lessons: ['l3'], reviewLessonId: 'l3' })],
      }),
    );
    expect(messages(courseSchema.safeParse(c))).toContain('duplicateSection');
  });

  it('allows the same unit order in different sections, but not within one', () => {
    const c = clone(validCourse());
    c.sections.push(
      validSection({
        sectionId: 's2',
        order: 2,
        reviewLessonId: 'sr2',
        units: [validUnit({ unitId: 'u2', lessons: ['l3'], reviewLessonId: 'l3' })],
      }),
    );
    expect(courseSchema.safeParse(c).success).toBe(true);
    const d = clone(validCourse());
    d.sections[0]!.units.push(validUnit({ unitId: 'u2', lessons: ['l3'], reviewLessonId: 'l3' }));
    expect(messages(courseSchema.safeParse(d))).toContain('duplicateOrder');
  });

  it('rejects unit ids and lesson ids repeated across sections', () => {
    const c = clone(validCourse());
    c.sections.push(
      validSection({ sectionId: 's2', order: 2, units: [validUnit({ lessons: ['l3'] })] }),
    );
    expect(messages(courseSchema.safeParse(c))).toContain('duplicateUnit');
    const d = clone(validCourse());
    d.sections.push(
      validSection({
        sectionId: 's2',
        order: 2,
        units: [validUnit({ unitId: 'u2', lessons: ['l1'] })],
      }),
    );
    expect(messages(courseSchema.safeParse(d))).toContain('duplicateLesson');
  });
});

describe('sectionSchema', () => {
  it.each(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])('accepts CEFR level %s', (cefrLevel) => {
    expect(sectionSchema.safeParse(validSection({ cefrLevel })).success).toBe(true);
  });
  it.each(['A0', 'C3', 'a1', 'Pre-A1', ''])('rejects level %j', (cefrLevel) => {
    expect(sectionSchema.safeParse(validSection({ cefrLevel })).success).toBe(false);
  });
  it('needs at least one unit', () => {
    expect(sectionSchema.safeParse(validSection({ units: [] })).success).toBe(false);
  });
});

describe('unitSchema', () => {
  it.each(['recognition', 'mixed', 'production'])('accepts stage %s', (stage) => {
    expect(unitSchema.safeParse(validUnit({ stage })).success).toBe(true);
  });
  it('rejects other stages', () => {
    expect(unitSchema.safeParse(validUnit({ stage: 'advanced' })).success).toBe(false);
  });
  it('requires canDoItemId (FR-069)', () => {
    const { canDoItemId: _c, ...u } = validUnit();
    expect(unitSchema.safeParse(u).success).toBe(false);
  });
  it.each(['spineUnitId', 'scenarioItemId'])('requires %s (FR-087, FR-088; T263)', (field) => {
    const u: Record<string, unknown> = validUnit();
    delete u[field];
    expect(unitSchema.safeParse(u).success).toBe(false);
  });
  it('defaults recycledItemIds to empty and refuses duplicates (T294)', () => {
    expect(unitSchema.parse(validUnit()).recycledItemIds).toEqual([]);
    expect(unitSchema.safeParse(validUnit({ recycledItemIds: ['li.a', 'li.a'] })).success).toBe(
      false,
    );
  });
  it('defaults tipIds to empty', () => {
    expect(unitSchema.parse(validUnit()).tipIds).toEqual([]);
    expect(unitSchema.parse(validUnit({ tipIds: ['t1', 't2'] })).tipIds).toEqual(['t1', 't2']);
  });
  it('rejects duplicate tip ids', () => {
    expect(messages(unitSchema.safeParse(validUnit({ tipIds: ['t1', 't1'] })))).toContain(
      'duplicateTip',
    );
  });
  it('accepts an optional cefrRef', () => {
    expect(
      unitSchema.safeParse(validUnit({ cefrRef: 'CV2020 Overall spoken interaction A1' })).success,
    ).toBe(true);
    expect(unitSchema.safeParse(validUnit({ cefrRef: '' })).success).toBe(false);
  });
});

describe('course and section design fields (T263)', () => {
  it('requires spineId on the course', () => {
    const { spineId: _s, ...c } = validCourse();
    expect(courseSchema.safeParse(c).success).toBe(false);
  });
  it('accepts an optional section designHash, as a SHA-256', () => {
    const ok = { ...validCourse(), sections: [validSection({ designHash: 'a'.repeat(64) })] };
    expect(courseSchema.safeParse(ok).success).toBe(true);
    const bad = { ...validCourse(), sections: [validSection({ designHash: 'xyz' })] };
    expect(courseSchema.safeParse(bad).success).toBe(false);
  });
});

describe('lessonSchema.exerciseIds (FR-003: 10–15)', () => {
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

describe('unit shape, guidebook and lesson kinds (T271; FR-003, FR-093, FR-094, FR-102, FR-103)', () => {
  it('requires a unit review node and accepts up to 8 key phrases', () => {
    const { reviewLessonId: _r, ...u } = validUnit();
    expect(unitSchema.safeParse(u).success).toBe(false);
    const nine = Array.from({ length: 9 }, (_, i) => `li.${i}`);
    expect(unitSchema.safeParse(validUnit({ keyPhraseIds: nine.slice(0, 8) })).success).toBe(true);
    expect(unitSchema.safeParse(validUnit({ keyPhraseIds: nine })).success).toBe(false);
    expect(unitSchema.safeParse(validUnit({ keyPhraseIds: ['li.a', 'li.a'] })).success).toBe(false);
  });

  it('requires a section review node and accepts an optional jump-ahead test', () => {
    const { reviewLessonId: _r, ...s } = validSection();
    expect(sectionSchema.safeParse(s).success).toBe(false);
    expect(sectionSchema.safeParse(validSection({ jumpAheadLessonId: 'j1' })).success).toBe(true);
  });

  it('refuses a section review node or jump-ahead ID used by another lesson', () => {
    const c = clone(validCourse());
    c.sections[0]!.reviewLessonId = 'l1';
    expect(messages(courseSchema.safeParse(c))).toContain('duplicateLesson');
    const d = clone(validCourse());
    Object.assign(d.sections[0]!, { jumpAheadLessonId: 'r1' });
    expect(messages(courseSchema.safeParse(d))).toContain('duplicateLesson');
  });

  it('defaults kind to core; a core lesson has a unit, 10–15 exercises and no presentCount', () => {
    expect(lessonSchema.parse(validLesson()).kind).toBe('core');
    expect(lessonSchema.safeParse(validLesson({ presentCount: 10 })).success).toBe(false);
    const { unitId: _u, ...noUnit } = validLesson();
    expect(lessonSchema.safeParse(noUnit).success).toBe(false);
  });

  it('a review pool has a unit, up to 60 exercises and presents 10–15 of them', () => {
    const review = (n: number, presentCount: unknown) =>
      lessonSchema.safeParse(
        validLesson({ kind: 'review', exerciseIds: exerciseIds(n), presentCount }),
      ).success;
    expect(review(60, 10)).toBe(true);
    expect(review(12, 15)).toBe(false); // the pool is smaller than what it presents
    expect(review(61, 10)).toBe(false);
    expect(review(20, 9)).toBe(false);
    expect(review(20, 16)).toBe(false);
    expect(review(20, undefined)).toBe(false);
  });

  it.each(['sectionReview', 'jumpAhead'] as const)(
    'a %s pool has a section, no unit, up to 120 exercises',
    (kind) => {
      const pool = (over: Record<string, unknown>) =>
        lessonSchema.safeParse({
          lessonId: 'p1',
          kind,
          sectionId: 's1',
          order: 1,
          exerciseIds: exerciseIds(120),
          presentCount: 20,
          ...over,
        }).success;
      expect(pool({})).toBe(true);
      expect(pool({ exerciseIds: exerciseIds(121) })).toBe(false);
      expect(pool({ unitId: 'u1' })).toBe(false);
      expect(pool({ sectionId: undefined })).toBe(false);
      expect(pool({ exerciseIds: exerciseIds(19) })).toBe(false);
      expect(pool({ presentCount: undefined })).toBe(false);
    },
  );

  it('course order puts the section review node after the last unit and leaves out jump-ahead tests', () => {
    const c = clone(validCourse());
    c.sections.push(
      validSection({
        sectionId: 's2',
        order: 2,
        reviewLessonId: 'sr2',
        jumpAheadLessonId: 'j2',
        units: [validUnit({ unitId: 'u2', lessons: ['l3', 'r2'], reviewLessonId: 'r2' })],
      }),
    );
    c.sections.reverse(); // array order does not matter
    expect(courseLessonOrder(c.sections)).toEqual(['l1', 'l2', 'r1', 'sr1', 'l3', 'r2', 'sr2']);
  });

  it('course order works for outlines without section review nodes (built before T271)', () => {
    expect(courseLessonOrder([{ order: 1, units: [{ order: 1, lessons: ['l1', 'l2'] }] }])).toEqual(
      ['l1', 'l2'],
    );
  });
});
