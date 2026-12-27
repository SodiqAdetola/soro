// T273 (TDD): weak items and pools (contracts/engine-api.md "Weak items and pools"; FR-095,
// FR-102, FR-103; SC-034). One weak-item order; review and section review selection with an
// earlier-units part from installed packs; jump-ahead selection and result.
import { describe, expect, it } from 'vitest';
import type { Exercise } from '@soro/content-schema';
import {
  jumpAheadResult,
  rankWeakItems,
  selectJumpAhead,
  selectReview,
  selectSectionReview,
  type OutcomeForRanking,
} from '../../src/index.ts';

const hlc = (n: number) => `${String(n).padStart(15, '0')}.00000.dev-a`;
let seq = 0;
const out = (
  item: string,
  outcome: OutcomeForRanking['outcome'],
  at: number,
): OutcomeForRanking => ({
  outcomeId: `o${seq++}`,
  learningItemId: item,
  outcome,
  hlc: hlc(at),
});

/** An exercise practising `items`; recall (typeTranslation) unless `recognition`. */
const ex = (exerciseId: string, items: string[], over: Partial<Exercise> = {}): Exercise =>
  ({
    exerciseId,
    type: 'typeTranslation',
    modality: 'readWrite',
    promptItemIds: [],
    optionItemIds: [],
    accepted: [],
    dependsOnItemIds: [],
    practises: items,
    introduces: [],
    ...over,
  }) as Exercise;
const rec = (id: string, items: string[]) => ex(id, items, { type: 'chooseTranslation' });
const all = () => true;

describe('rankWeakItems: the one weak-item order (FR-095, SC-034)', () => {
  const items = ['a', 'b', 'c', 'd', 'e'];

  it('an item wrong long ago with many correct answers since still ranks above every item never wrong', () => {
    const h = [
      out('a', 'incorrect', 1),
      ...Array.from({ length: 20 }, (_, i) => out('a', 'correct', 2 + i)),
      out('b', 'acceptedWithDifferences', 30),
      out('c', 'correct', 31),
    ];
    const r = rankWeakItems(h, items);
    expect(r.indexOf('a')).toBeLessThan(r.indexOf('b'));
    expect(r.indexOf('a')).toBeLessThan(r.indexOf('c'));
  });

  it('puts items with no outcomes between the wrong ones and the never-wrong ones', () => {
    const h = [
      out('a', 'correct', 1),
      out('b', 'incorrect', 2),
      out('e', 'acceptedWithDifferences', 3),
    ];
    // b (wrong), then c and d (no outcomes, course order), then e (differences), then a (correct).
    expect(rankWeakItems(h, items)).toEqual(['b', 'c', 'd', 'e', 'a']);
  });

  it('a more recent wrong answer ranks above an older one with answers since', () => {
    const h = [out('a', 'incorrect', 1), out('a', 'correct', 2), out('b', 'incorrect', 5)];
    expect(rankWeakItems(h, ['a', 'b']).slice(0, 2)).toEqual(['b', 'a']);
  });

  it('among wrong items with equal answers since, more incorrect answers in all first', () => {
    const h = [out('a', 'incorrect', 1), out('b', 'incorrect', 2), out('b', 'incorrect', 3)];
    expect(rankWeakItems(h, ['a', 'b'])).toEqual(['b', 'a']);
  });

  it('among equals, the least recently practised first, then course order', () => {
    const h = [out('c', 'correct', 9), out('a', 'correct', 5), out('b', 'correct', 5)];
    expect(rankWeakItems(h, ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
    const g = [out('a', 'correct', 9), out('b', 'correct', 5)];
    expect(rankWeakItems(g, ['a', 'b'])).toEqual(['b', 'a']);
  });

  it('ignores skipped outcomes', () => {
    const h = [out('a', 'skipped', 1), out('b', 'correct', 2)];
    expect(rankWeakItems(h, ['a', 'b'])).toEqual(['a', 'b']); // a has no outcomes
    expect(rankWeakItems([out('a', 'incorrect', 1), out('a', 'skipped', 2)], ['a', 'b'])[0]).toBe(
      'a',
    );
  });

  it('does not depend on the order of history', () => {
    const h = [
      out('a', 'incorrect', 1),
      out('b', 'correct', 2),
      out('a', 'correct', 3),
      out('c', 'acceptedWithDifferences', 4),
      out('d', 'incorrect', 6),
    ];
    const r = rankWeakItems(h, items);
    for (let k = 0; k < 10; k++) {
      const shuffled = [...h].sort(() => (k % 2 ? 1 : -1) * (Math.sin(k + h.length) > 0 ? 1 : -1));
      expect(rankWeakItems([...shuffled].reverse(), items)).toEqual(r);
    }
  });
});

describe('selectReview (FR-095)', () => {
  // The unit's items u1..u5 (3 exercises each: 2 recall, 1 recognition); earlier items e1..e6.
  const pool = ['u1', 'u2', 'u3', 'u4', 'u5'].flatMap((i) => [
    ex(`p.${i}.a`, [i]),
    ex(`p.${i}.b`, [i]),
    rec(`p.${i}.c`, [i]),
  ]);
  const earlier = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].flatMap((i) => [
    ex(`x.${i}.a`, [i]),
    rec(`x.${i}.b`, [i]),
  ]);
  const ranked = ['u3', 'u1', 'u2', 'u4', 'u5'];
  const earlierRanked = ['e6', 'e1', 'e2', 'e3', 'e4', 'e5'];
  const args = { pool, ranked, earlier, earlierRanked, count: 10, attemptNo: 0, playable: all };
  const itemOf = (id: string) => id.split('.')[1]!;

  it('takes floor(0.3 × count) from earlier units, the rest from the pool, each weakest first', () => {
    const q = selectReview(args);
    expect(q).toHaveLength(10);
    // The unit's part first (7), then the earlier part (3).
    expect(q.slice(0, 7).map(itemOf)).toEqual(['u3', 'u1', 'u2', 'u4', 'u5', 'u3', 'u1']);
    expect(q.slice(7).map(itemOf)).toEqual(['e6', 'e1', 'e2']);
    expect(selectReview({ ...args, count: 15 }).filter((id) => id.startsWith('x.'))).toHaveLength(
      4,
    );
  });

  it('chooses recall over recognition, then the lower exercise ID', () => {
    const q = selectReview(args);
    expect(q[0]).toBe('p.u3.a');
    expect(q.slice(7)[0]).toBe('x.e6.a');
  });

  it('brings back an item from the first unit when it is the weakest, however far back', () => {
    const far = [...earlier, ex('x.first.a', ['first'])];
    const q = selectReview({ ...args, earlier: far, earlierRanked: ['first', ...earlierRanked] });
    expect(q.slice(7)[0]).toBe('x.first.a');
  });

  it('with no earlier packs, or too few playable, the pool fills the rest: still full length', () => {
    const none = selectReview({ ...args, earlier: [], earlierRanked: [] });
    expect(none).toHaveLength(10);
    expect(none.every((id) => id.startsWith('p.'))).toBe(true);
    const few = selectReview({ ...args, earlier: earlier.slice(0, 1), earlierRanked: ['e1'] });
    expect(few).toHaveLength(10);
    expect(few.filter((id) => id.startsWith('x.'))).toEqual(['x.e1.a']);
  });

  it('never uses an exercise that introduces an item, or one that is not playable', () => {
    const intro = ex('p.u3.0', ['u3'], { introduces: ['u3'] });
    const q = selectReview({
      ...args,
      pool: [intro, ...pool],
      playable: (e) => e.exerciseId !== 'p.u3.a',
    });
    expect(q).not.toContain('p.u3.0');
    expect(q).not.toContain('p.u3.a');
    expect(q[0]).toBe('p.u3.b');
  });

  it('is the same whatever order the pool and installed packs are listed in', () => {
    const a = selectReview(args);
    const b = selectReview({ ...args, pool: [...pool].reverse(), earlier: [...earlier].reverse() });
    expect(b).toEqual(a);
  });

  it('attemptNo varies only which exercise of an item is used', () => {
    const a = selectReview(args);
    const b = selectReview({ ...args, attemptNo: 1 });
    expect(b.map(itemOf)).toEqual(a.map(itemOf));
    expect(b[0]).toBe('p.u3.b');
  });

  it('the same merged history on two devices gives the same queue', () => {
    const h = [out('u2', 'incorrect', 1), out('u1', 'correct', 2)];
    const one = rankWeakItems([...h], ['u1', 'u2', 'u3']);
    const two = rankWeakItems([...h].reverse(), ['u1', 'u2', 'u3']);
    expect(selectReview({ ...args, ranked: one })).toEqual(selectReview({ ...args, ranked: two }));
  });
});

describe('selectSectionReview (FR-103)', () => {
  // Units A (a1, a2) and B (b1, b2, b3).
  const pool = ['a1', 'a2', 'b1', 'b2', 'b3'].flatMap((i) =>
    ['a', 'b', 'c', 'd'].map((k) => ex(`p.${i}.${k}`, [i])),
  );
  const earlier = ['e1', 'e2'].flatMap((i) => [ex(`x.${i}.a`, [i]), ex(`x.${i}.b`, [i])]);
  const ranked = ['b2', 'b1', 'a2', 'b3', 'a1'];
  const rankedByUnit = [
    ['a2', 'a1'],
    ['b2', 'b1', 'b3'],
  ];
  const args = {
    pool,
    rankedByUnit,
    ranked,
    earlier,
    earlierRanked: ['e2', 'e1'],
    count: 20,
    attemptNo: 0,
    playable: all,
  };
  const itemOf = (id: string) => id.split('.')[1]!;

  it('covers every unit first, then the rest in rank order; 6 of 20 from earlier units', () => {
    const q = selectSectionReview(args);
    expect(q).toHaveLength(20);
    // First the weakest of each unit, in rank order: b2 (B), a2 (A); then b1, b3, a1.
    expect(q.slice(0, 5).map(itemOf)).toEqual(['b2', 'a2', 'b1', 'b3', 'a1']);
    // 20 × 0.3 = 6 wanted from earlier units, but only 4 earlier exercises exist: the pool fills.
    expect(q.filter((id) => id.startsWith('x.'))).toHaveLength(4);
    expect(q.slice(-4).map(itemOf)).toEqual(['e2', 'e1', 'e2', 'e1']);
  });

  it('is full length from the pool alone when no earlier packs are installed', () => {
    const q = selectSectionReview({ ...args, earlier: [], earlierRanked: [] });
    expect(q).toHaveLength(20);
    expect(new Set(q).size).toBe(20);
  });

  it('is deterministic whatever order the inputs are listed in', () => {
    expect(
      selectSectionReview({ ...args, pool: [...pool].reverse(), earlier: [...earlier].reverse() }),
    ).toEqual(selectSectionReview(args));
  });
});

describe('selectJumpAhead (FR-102)', () => {
  // Units u1, u2 (incomplete), u3 (complete): readWrite exercises per item.
  const unitOf = { a: 'u1', b: 'u1', c: 'u2', d: 'u3' };
  const pool = [
    ...['a', 'b'].flatMap((i) => [1, 2, 3, 4].map((n) => ex(`j.${i}.${n}`, [i]))),
    ...[1, 2, 3].map((n) => ex(`j.c.${n}`, ['c'])),
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ex(`j.d.${String(n).padStart(2, '0')}`, ['d'])),
  ];
  const args = {
    pool,
    unitOf,
    completeUnits: new Set(['u3']),
    count: 20,
    attemptNo: 0,
    playable: all,
  };
  const unit = (id: string) => unitOf[id.split('.')[1] as keyof typeof unitOf];

  it('is always full length: incomplete earlier units first, spread evenly, then completed ones', () => {
    const q = selectJumpAhead(args);
    expect(q).toHaveLength(20);
    expect(new Set(q).size).toBe(20);
    const counts = (ids: string[]) =>
      ids.reduce<Record<string, number>>(
        (m, id) => ((m[unit(id)] = (m[unit(id)] ?? 0) + 1), m),
        {},
      );
    // u1 has 8 and u2 3: evenly while both last, then u1 alone; then u3 tops it up to 20.
    expect(counts(q)).toEqual({ u1: 8, u2: 3, u3: 9 });
    expect(q.slice(0, 6).map(unit)).toEqual(['u1', 'u2', 'u1', 'u2', 'u1', 'u2']);
  });

  it('is deterministic whatever order the pool is in', () => {
    expect(selectJumpAhead({ ...args, pool: [...pool].reverse() })).toEqual(selectJumpAhead(args));
  });

  it('never uses an unplayable exercise', () => {
    const q = selectJumpAhead({
      ...args,
      playable: (e) => e.modality === 'readWrite' && !e.exerciseId.startsWith('j.c'),
    });
    expect(q.some((id) => id.startsWith('j.c'))).toBe(false);
    // u1's 8 and u3's 10: as long as the playable pool allows.
    expect(q).toHaveLength(18);
  });
});

describe('jumpAheadResult at the launch settings (20, 0.85, 10)', () => {
  const rules = { passShare: 0.85, minAnswered: 10 };
  const state = (right: number, wrong: number, skipped = 0) => ({
    v: 1 as const,
    lessonId: 'j',
    queue: [],
    answered: Array.from({ length: right }, (_, i) => `r${i}`),
    missed: Array.from({ length: wrong }, (_, i) => `w${i}`),
    skipped: Array.from({ length: skipped }, (_, i) => ({
      exerciseId: `s${i}`,
      reason: 'modality' as const,
    })),
    skippedModalities: [],
    position: right + wrong,
  });

  it('17 of 20 passes, 16 of 20 does not', () => {
    expect(jumpAheadResult(state(17, 3), rules)).toBe('passed');
    expect(jumpAheadResult(state(16, 4), rules)).toBe('notPassed');
  });

  it('9 answered gives no result; skipped questions are left out of the share', () => {
    expect(jumpAheadResult(state(9, 0, 11), rules)).toBe('noResult');
    expect(jumpAheadResult(state(9, 1, 10), rules)).toBe('passed');
  });
});
