// Copies of content-schema/tests/{spine,plan}-fixtures.ts for the tools tests (packages import
// each other by name only, and test helpers are not exported).
import type { CoursePlan, Spine } from '@soro/content-schema';

export function spineFixture(prefix = 'sp'): Spine {
  const unit = (n: number, order: number, points = 10) => ({
    spineUnitId: `${prefix}.u${n}`,
    order,
    canDo: `Can do test task ${n}.`,
    scenarioBrief: `Test scenario ${n}.`,
    points,
    benchmarks: [{ source: 'cefr-cv-2020' as const, ref: 'Overall spoken interaction' }],
  });
  return {
    spineId: `${prefix}-spine`,
    version: '1.0.0',
    sections: [
      {
        spineSectionId: `${prefix}.s1`,
        order: 1,
        cefrLevel: 'A1',
        units: [unit(1, 1), unit(2, 2)],
        approvals: [],
      },
      {
        spineSectionId: `${prefix}.s2`,
        order: 2,
        cefrLevel: 'A2',
        units: [unit(3, 1)],
        approvals: [],
      },
    ],
    settings: {
      bands: [
        { cefrLevel: 'A1', fromScore: 0 },
        { cefrLevel: 'A2', fromScore: 20 },
      ],
      jumpAhead: { questions: 20, passShare: 0.85, minAnswered: 10 },
      sectionReview: { questions: 20 },
      approvals: [],
    },
  };
}

export const planSpine = (prefix: string) => spineFixture(`${prefix}sp`);

export function planFixture(prefix: string): CoursePlan {
  const sp = `${prefix}sp`;
  const li = (n: string) => `${prefix}.li.${n}`;
  const item = (
    n: string,
    kind: 'word' | 'phrase' | 'grammar' = 'phrase',
    prerequisites: string[] = [],
  ) => ({
    learningItemId: li(n),
    kind,
    gloss: `test gloss ${n}`,
    prerequisites,
  });
  return {
    courseId: `${prefix}-from-en-test`,
    spineId: `${sp}-spine`,
    version: '0.1.0',
    sections: [
      {
        sectionId: 's1',
        order: 1,
        spineSectionId: `${sp}.s1`,
        units: [
          {
            unitId: 'u1',
            order: 1,
            spineUnitId: `${sp}.u1`,
            stage: 'recognition',
            canDo: 'Can do test task 1.',
            scenario: 'Test scenario 1.',
            targetItems: [item('a'), item('b'), { ...item('w', 'word'), form: 'test form w' }],
            recycledItems: [],
            keyPhraseIds: [li('a')],
            tips: [{ tipId: 'tip.u1', topic: 'Test topic' }],
            lessonCount: 4,
          },
          {
            unitId: 'u2',
            order: 2,
            spineUnitId: `${sp}.u2`,
            stage: 'mixed',
            canDo: 'Can do test task 2.',
            scenario: 'Test scenario 2.',
            targetItems: [item('c', 'phrase', [li('a')]), item('g', 'grammar', [li('c')])],
            recycledItems: [li('a'), li('w')],
            keyPhraseIds: [li('c')],
            tips: [],
            lessonCount: 5,
          },
        ],
        approvals: [],
      },
      {
        sectionId: 's2',
        order: 2,
        spineSectionId: `${sp}.s2`,
        units: [
          {
            unitId: 'u3',
            order: 1,
            spineUnitId: `${sp}.u3`,
            stage: 'production',
            canDo: 'Can do test task 3.',
            scenario: 'Test scenario 3.',
            targetItems: [item('d', 'word')],
            recycledItems: [li('c')],
            keyPhraseIds: [li('d')],
            tips: [],
            lessonCount: 6,
          },
        ],
        approvals: [],
      },
    ],
  };
}
