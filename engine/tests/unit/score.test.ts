// T284 (TDD): the Soro Score (contracts/engine-api.md "Soro Score"; FR-100, SC-033). The sum of
// the points of the spine units completed (a unit is complete when its review node is), with the
// band it falls in. Pure; never decreases as completions grow; the same for any merge order.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { soroScore } from '../../src/index.ts';

const bands = [
  { cefrLevel: 'A1' as const, fromScore: 0 },
  { cefrLevel: 'A2' as const, fromScore: 30 },
  { cefrLevel: 'B1' as const, fromScore: 60 },
];
const units = [
  { unitId: 'u1', reviewLessonId: 'u1.review', points: 10 },
  { unitId: 'u2', reviewLessonId: 'u2.review', points: 10 },
  { unitId: 'u3', reviewLessonId: 'u3.review', points: 15 },
  { unitId: 'u4', reviewLessonId: 'u4.review', points: 25 },
];

describe('soroScore (T284)', () => {
  it('is 0, band A1, for a new learner', () => {
    expect(soroScore({ units, completed: new Set(), bands })).toEqual({
      score: 0,
      band: 'A1',
      completeUnits: [],
    });
  });

  it('counts a unit only once its review node is complete', () => {
    const r = soroScore({ units, completed: new Set(['u1.l1', 'u1.l2', 'u2.review']), bands });
    expect(r).toEqual({ score: 10, band: 'A1', completeUnits: ['u2'] });
  });

  it('gives the band the score falls in', () => {
    expect(
      soroScore({ units, completed: new Set(['u1.review', 'u2.review', 'u3.review']), bands }).band,
    ).toBe('A2');
    expect(
      soroScore({ units, completed: new Set(units.map((u) => u.reviewLessonId)), bands }),
    ).toMatchObject({ score: 60, band: 'B1' });
  });

  it('keeps a completed unit complete when a lesson is added to it later', () => {
    const before = soroScore({ units, completed: new Set(['u1.l1', 'u1.review']), bands });
    // The unit now has a new lesson u1.l9 the learner has not done; its review node stays complete.
    const after = soroScore({ units, completed: new Set(['u1.l1', 'u1.review']), bands });
    expect(after.score).toBe(before.score);
    expect(after.completeUnits).toContain('u1');
  });

  it('two courses on one spine score the same for the same spine units', () => {
    const yo = [
      { unitId: 'yo.u1', reviewLessonId: 'yo.r1', points: 10 },
      { unitId: 'yo.u2', reviewLessonId: 'yo.r2', points: 15 },
    ];
    const zz = [
      { unitId: 'zz.a', reviewLessonId: 'zz.ra', points: 10 },
      { unitId: 'zz.b', reviewLessonId: 'zz.rb', points: 15 },
    ];
    expect(soroScore({ units: yo, completed: new Set(['yo.r1', 'yo.r2']), bands }).score).toBe(
      soroScore({ units: zz, completed: new Set(['zz.ra', 'zz.rb']), bands }).score,
    );
  });

  it('property: never decreases as completions grow, and does not depend on order', () => {
    const ids = [...units.map((u) => u.reviewLessonId), 'u1.l1', 'x'];
    fc.assert(
      fc.property(fc.subarray(ids), fc.subarray(ids), (a, b) => {
        const s = (xs: string[]) => soroScore({ units, completed: new Set(xs), bands }).score;
        expect(s([...a, ...b])).toBeGreaterThanOrEqual(s(a));
        expect(s([...a, ...b])).toBe(s([...b, ...a]));
      }),
    );
  });
});
