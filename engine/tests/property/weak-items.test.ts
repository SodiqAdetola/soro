// T273: properties of the weak-item order and selection (SC-034): neither depends on the order
// its inputs are listed in, and selection never repeats, introduces or exceeds its count.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Exercise } from '@soro/content-schema';
import { rankWeakItems, selectReview, type OutcomeForRanking } from '../../src/index.ts';

const ITEMS = ['a', 'b', 'c', 'd', 'e', 'f'];
const arbHistory = fc.array(
  fc.record({
    learningItemId: fc.constantFrom(...ITEMS),
    outcome: fc.constantFrom('correct', 'acceptedWithDifferences', 'incorrect', 'skipped'),
    at: fc.integer({ min: 0, max: 50 }),
  }),
  { maxLength: 40 },
);
const toRecords = (h: { learningItemId: string; outcome: string; at: number }[]) =>
  h.map((x, i): OutcomeForRanking => ({
    outcomeId: `o${String(i).padStart(3, '0')}`,
    learningItemId: x.learningItemId,
    outcome: x.outcome as OutcomeForRanking['outcome'],
    hlc: `${String(x.at).padStart(15, '0')}.00000.dev-${i % 2 ? 'a' : 'b'}`,
  }));
const ex = (id: string, items: string[], recall = true): Exercise =>
  ({
    exerciseId: id,
    type: recall ? 'typeTranslation' : 'chooseTranslation',
    modality: 'readWrite',
    promptItemIds: [],
    optionItemIds: [],
    accepted: [],
    dependsOnItemIds: [],
    practises: items,
    introduces: [],
  }) as Exercise;

describe('rankWeakItems properties', () => {
  it('is a permutation of the items, whatever the history order (two devices, one merged history)', () => {
    fc.assert(
      fc.property(arbHistory, fc.nat(), (h, seed) => {
        const records = toRecords(h);
        const shuffled = [...records].sort(
          (x, y) =>
            ((x.outcomeId!.charCodeAt(3) * 31 + seed) % 7) -
            ((y.outcomeId!.charCodeAt(3) * 31 + seed) % 7),
        );
        const a = rankWeakItems(records, ITEMS);
        expect([...a].sort()).toEqual([...ITEMS].sort());
        expect(rankWeakItems(shuffled, ITEMS)).toEqual(a);
        expect(rankWeakItems([...records].reverse(), ITEMS)).toEqual(a);
      }),
    );
  });

  it('ranks every item ever answered incorrectly above every item never answered incorrectly', () => {
    fc.assert(
      fc.property(arbHistory, (h) => {
        const records = toRecords(h);
        const wrong = new Set(
          records.filter((r) => r.outcome === 'incorrect').map((r) => r.learningItemId),
        );
        const r = rankWeakItems(records, ITEMS);
        return r.slice(0, wrong.size).every((id) => wrong.has(id));
      }),
    );
  });
});

describe('selectReview properties', () => {
  const pool = ITEMS.flatMap((i) => [ex(`p.${i}.1`, [i]), ex(`p.${i}.2`, [i], false)]);
  const earlier = ['x', 'y'].flatMap((i) => [ex(`e.${i}.1`, [i]), ex(`e.${i}.2`, [i])]);

  it('is the same for any order of pool and installed packs; never repeats or exceeds count', () => {
    fc.assert(
      fc.property(
        arbHistory,
        fc.integer({ min: 10, max: 15 }),
        fc.nat({ max: 5 }),
        fc.boolean(),
        (h, count, attemptNo, flip) => {
          const ranked = rankWeakItems(toRecords(h), ITEMS);
          const args = {
            pool,
            ranked,
            earlier,
            earlierRanked: ['y', 'x'],
            count,
            attemptNo,
            playable: () => true,
          };
          const a = selectReview(args);
          const b = selectReview({
            ...args,
            pool: flip ? [...pool].reverse() : pool,
            earlier: [...earlier].reverse(),
          });
          expect(b).toEqual(a);
          expect(new Set(a).size).toBe(a.length);
          expect(a.length).toBe(Math.min(count, pool.length + earlier.length));
        },
      ),
    );
  });
});
