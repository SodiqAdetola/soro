// T284: the Soro Score over the zz-synthetic fixture course and the fixture spine (FR-100).
import { describe, expect, it } from 'vitest';
import { soroScore } from '../../src/index.ts';
import course from '../../../content/fixtures/zz-synthetic-dev/course.json';
import spine from '../../../content/fixtures/spine/spine.json';

const points = new Map(
  spine.sections.flatMap((s) => s.units.map((u) => [u.spineUnitId, u.points])),
);
const units = course.sections.flatMap((s) =>
  s.units.map((u) => ({
    unitId: u.unitId,
    reviewLessonId: u.reviewLessonId,
    points: points.get(u.spineUnitId)!,
  })),
);
const bands = spine.settings.bands as { cefrLevel: 'A1'; fromScore: number }[];

describe('soroScore over the zz-synthetic course', () => {
  it("scores each unit's spine points once its review node is complete", () => {
    expect(soroScore({ units, completed: new Set(['l1', 'l2', 'l3']), bands }).score).toBe(0);
    expect(soroScore({ units, completed: new Set(['r1']), bands })).toEqual({
      score: 10,
      band: 'A1',
      completeUnits: ['u1'],
    });
    expect(soroScore({ units, completed: new Set(['r1', 'r2', 'sr1', 'r3']), bands }).score).toBe(
      30,
    );
  });
});
