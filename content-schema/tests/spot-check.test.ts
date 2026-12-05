// T278 (TDD): spot checks (data-model.md `SpotCheck`; FR-097, SC-036). A unit is covered when its
// latest check lists every item it introduces, every sentence of the unit and every clip they use.
// IDs, not versions, are compared, so a correction needs no new check; a new item, sentence or
// clip does.
import { describe, expect, it } from 'vitest';
import { spotCheckCoverage, spotChecksFileSchema, type SpotCheck } from '../src/spot-check.ts';

const check = (over: Partial<SpotCheck> = {}): SpotCheck => ({
  unitId: 'u1',
  reviewerId: 'rev-yo-01',
  at: '2026-12-05T10:00:00Z',
  learningItemIds: ['li.a', 'li.b'],
  sentenceIds: ['s1'],
  audioItemIds: ['yo.a.clip', 'yo.s1.clip'],
  result: 'passed',
  sameAsApprover: true,
  ...over,
});
const unit = {
  unitId: 'u1',
  learningItemIds: ['li.a', 'li.b'],
  sentenceIds: ['s1'],
  audioItemIds: ['yo.a.clip', 'yo.s1.clip'],
};

describe('spotChecksFileSchema', () => {
  it('accepts an append-only list of checks', () => {
    expect(
      spotChecksFileSchema.safeParse([
        check(),
        check({ result: 'problemsFixed', note: 'fixed a tone' }),
      ]).success,
    ).toBe(true);
  });
  it('requires a pseudonymous reviewer ID and a known result', () => {
    expect(spotChecksFileSchema.safeParse([check({ reviewerId: 'Jane Doe' })]).success).toBe(false);
    expect(spotChecksFileSchema.safeParse([{ ...check(), result: 'maybe' }]).success).toBe(false);
  });
});

describe('spotCheckCoverage', () => {
  it('is missing with no check for the unit', () => {
    expect(spotCheckCoverage(unit, [check({ unitId: 'u2' })])).toEqual({ status: 'missing' });
  });
  it('is covered when the latest check lists everything', () => {
    expect(spotCheckCoverage(unit, [check()])).toEqual({ status: 'covered', sameAsApprover: true });
  });
  it('is stale when the unit gained an item, sentence or clip since, naming them', () => {
    const more = {
      ...unit,
      sentenceIds: ['s1', 's2'],
      audioItemIds: [...unit.audioItemIds, 'yo.s2.clip'],
    };
    expect(spotCheckCoverage(more, [check()])).toEqual({
      status: 'stale',
      added: ['s2', 'yo.s2.clip'],
    });
  });
  it('uses the latest check, whatever the list order', () => {
    const old = check({ at: '2026-12-01T00:00:00Z', sentenceIds: [] });
    expect(spotCheckCoverage(unit, [check(), old]).status).toBe('covered');
    expect(spotCheckCoverage(unit, [old]).status).toBe('stale');
  });
  it('compares IDs, not versions: a correction needs no new check', () => {
    expect(spotCheckCoverage({ ...unit }, [check()]).status).toBe('covered');
  });
});
