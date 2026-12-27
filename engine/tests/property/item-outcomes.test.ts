// T200 (TDD): properties of per-item attribution (contracts/engine-api.md "Per-item outcomes"),
// over both the Yoruba and the synthetic profile.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { LearningItem } from '@soro/content-schema';
import { loadProfile } from '../../src/profile/index.ts';
import { attributeItemOutcomes, validateAnswer } from '../../src/index.ts';
import { cloneJson, yoProfileJson, zzProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

// Made-up words built from each profile's own letters and marks.
const CASES = [
  {
    name: 'yo',
    profile: load(cloneJson(yoProfileJson)),
    forms: ['zọ́kẹ̀', 'vàṣí', 'qẹ́lọ̀'],
    join: ' ',
    // Inputs mix base letters and the profile's marks, in either normalisation form.
    alphabet: ['z', 'o', 'k', 'e', 'v', 'a', 's', 'i', 'q', 'l', '́', '̀', '̣', ' '],
  },
  {
    name: 'zz-synthetic',
    profile: load(cloneJson(zzProfileJson)),
    forms: ['בָּכ', 'כּפָ', 'פבָּ'],
    join: '',
    alphabet: ['ב', 'כ', 'פ', 'ָ', 'ּ'],
  },
] as const;

describe.each(CASES)(
  'attributeItemOutcomes properties ($name)',
  ({ profile, forms, join, alphabet }) => {
    const learningItems: LearningItem[] = forms.map((_, i) => ({
      learningItemId: `li.${i}`,
      kind: 'word',
      unitId: 'u1',
      formItemIds: [`f${i}`],
      meaningItemId: `m${i}`,
      prerequisites: [],
    }));
    const formTexts = Object.fromEntries(forms.map((f, i) => [`f${i}`, f]));
    const accepted = forms.join(join);
    const arbInput = fc
      .array(fc.constantFrom(...alphabet), { maxLength: 16 })
      .map((a) => a.join(''));
    const arbPractises = fc.subarray(
      learningItems.map((l) => l.learningItemId),
      { minLength: 1 },
    );
    const strictness = Object.fromEntries(
      profile.dimensions.map((d) => [d.id, 'lenient' as const]),
    );

    const run = (input: string, practises: string[], nfd = false) => {
      const r = validateAnswer({ input, accepted: [accepted], profile, strictness });
      if (!('outcome' in r)) throw new Error('engine unavailable');
      const texts = nfd
        ? Object.fromEntries(Object.entries(formTexts).map(([k, v]) => [k, v.normalize('NFD')]))
        : formTexts;
      const result = nfd ? { ...r, matched: r.matched.normalize('NFD') } : r;
      return {
        r,
        out: attributeItemOutcomes({
          exercise: { practises },
          learningItems,
          formTexts: texts,
          result,
          profile,
        }),
      };
    };

    it('one entry per practised item, in order, with no answer text', () => {
      fc.assert(
        fc.property(arbInput, arbPractises, (input, practises) => {
          const { out } = run(input, practises);
          expect(out.map((o) => o.learningItemId)).toEqual(practises);
          for (const o of out)
            expect(Object.keys(o).sort()).toEqual(['dimensionIds', 'learningItemId', 'outcome']);
        }),
      );
    });

    it('is identical for NFC and NFD forms and matched text', () => {
      fc.assert(
        fc.property(arbInput, arbPractises, (input, practises) => {
          expect(run(input, practises, true).out).toEqual(run(input, practises).out);
        }),
      );
    });

    it('an item is never worse than the exercise, and a correct exercise has only correct items', () => {
      const rank = { correct: 0, acceptedWithDifferences: 1, incorrect: 2, skipped: 3 };
      fc.assert(
        fc.property(arbInput, arbPractises, (input, practises) => {
          const { r, out } = run(input, practises);
          for (const o of out) expect(rank[o.outcome]).toBeLessThanOrEqual(rank[r.outcome]);
          if (r.outcome === 'correct') expect(out.every((o) => o.outcome === 'correct')).toBe(true);
          else expect(out.some((o) => o.outcome === r.outcome)).toBe(true);
        }),
      );
    });
  },
);
