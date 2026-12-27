// A small conforming two-section spine for checkSpine and approval tests. The text is made-up
// authoring text, never real spine content, and names no language (data-model.md "Spine").
import type { Spine } from '../src/spine.ts';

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
