// T200 (TDD): per-item outcome attribution against the Yoruba profile (contracts/engine-api.md
// "Per-item outcomes"; data-model.md "Answer attempt"; FR-073).
import { describe, expect, it } from 'vitest';
import type { LearningItem } from '@soro/content-schema';
import { loadProfile } from '../../src/profile/index.ts';
import {
  attributeItemOutcomes,
  validateAnswer,
  type Strictness,
  type ValidationResult,
} from '../../src/index.ts';
import { cloneJson, enProfileJson, yoProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const yo = load(cloneJson(yoProfileJson));
const en = load(cloneJson(enProfileJson));

const LENIENT: Strictness = { tone: 'lenient', underdot: 'lenient' };

// Made-up fixture words (content/fixtures/yo-from-en-dev), never real course content.
const WA = 'zọ́kẹ̀';
const WB = 'vàṣí';
const P1 = `${WA} ${WB}`;

const item = (id: string, formItemIds: string[]): LearningItem => ({
  learningItemId: id,
  kind: 'word',
  unitId: 'u1',
  formItemIds,
  meaningItemId: `en.${id}`,
  prerequisites: [],
});
const learningItems = [
  item('li.wA', ['yo.wA']),
  item('li.wB', ['yo.wB']),
  { ...item('li.g', []), kind: 'grammar' as const },
];
const formTexts = { 'yo.wA': WA, 'yo.wB': WB };

function grade(input: string, accepted: string, strictness = LENIENT, profile = yo) {
  const r = validateAnswer({ input, accepted: [accepted], profile, strictness });
  if (!('outcome' in r)) throw new Error(`engine unavailable: ${r.reason}`);
  return r;
}

const attribute = (
  practises: string[],
  result: Parameters<typeof attributeItemOutcomes>[0]['result'],
  profile = yo,
  texts: Record<string, string> = formTexts,
) =>
  attributeItemOutcomes({
    exercise: { practises },
    learningItems,
    formTexts: texts,
    result,
    profile,
  });

describe('attributeItemOutcomes (yo)', () => {
  it('returns exactly one entry per practised item, in order', () => {
    const r = grade(P1, P1);
    const out = attribute(['li.wB', 'li.wA'], r);
    expect(out.map((o) => o.learningItemId)).toEqual(['li.wB', 'li.wA']);
  });

  it('a correct answer makes every item correct', () => {
    expect(attribute(['li.wA', 'li.wB'], grade(P1, P1))).toEqual([
      { learningItemId: 'li.wA', outcome: 'correct', dimensionIds: [] },
      { learningItemId: 'li.wB', outcome: 'correct', dimensionIds: [] },
    ]);
  });

  it('attributes a difference only to the item whose form holds it', () => {
    const r = grade(`zoke ${WB}`, P1); // marks missing on word 0 only
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(attribute(['li.wA', 'li.wB'], r)).toEqual([
      {
        learningItemId: 'li.wA',
        outcome: 'acceptedWithDifferences',
        dimensionIds: ['tone', 'underdot'],
      },
      { learningItemId: 'li.wB', outcome: 'correct', dimensionIds: [] },
    ]);
  });

  it('attributes an incorrect word to its item and leaves the other correct', () => {
    const r = grade(`${WA} vazi`, P1, { tone: 'strict', underdot: 'strict' });
    expect(r.outcome).toBe('incorrect');
    const out = attribute(['li.wA', 'li.wB'], r);
    expect(out[0]).toEqual({ learningItemId: 'li.wA', outcome: 'correct', dimensionIds: [] });
    expect(out[1]!.outcome).toBe('incorrect');
  });

  it('gives every item the exercise outcome when a difference falls outside every form', () => {
    const r = grade(`${WA} vasi`, P1); // the difference is in word 1, which li.wA does not cover
    const out = attribute(['li.wA', 'li.g'], r);
    expect(r.differences.length).toBeGreaterThan(0);
    expect(out.map((o) => o.outcome)).toEqual([r.outcome, r.outcome]);
    expect(out[0]!.dimensionIds).toEqual([...new Set(r.differences.map((d) => d.dimensionId))]);
  });

  it('an item with no forms (grammar) is correct when every difference is attributed', () => {
    const r = grade(`zoke ${WB}`, P1);
    const out = attribute(['li.wA', 'li.wB', 'li.g'], r);
    expect(out[2]).toEqual({ learningItemId: 'li.g', outcome: 'correct', dimensionIds: [] });
  });

  it('a wrong answer with no localisable difference (a choice) makes every item incorrect', () => {
    const out = attribute(['li.wA', 'li.wB'], { outcome: 'incorrect' });
    expect(out.map((o) => o.outcome)).toEqual(['incorrect', 'incorrect']);
  });

  it('a base-language answer (no forms in it) gives every item the exercise outcome', () => {
    const r = grade('test word b', 'test word A', {}, en);
    expect(r.outcome).toBe('incorrect');
    expect(attribute(['li.wA'], r, en).map((o) => o.outcome)).toEqual(['incorrect']);
  });

  it('skipped gives skipped for every item', () => {
    expect(attribute(['li.wA', 'li.wB'], { outcome: 'skipped' })).toEqual([
      { learningItemId: 'li.wA', outcome: 'skipped', dimensionIds: [] },
      { learningItemId: 'li.wB', outcome: 'skipped', dimensionIds: [] },
    ]);
  });

  it('gives identical results for NFC and NFD input', () => {
    const nfc = grade(`zoke ${WB}`, P1);
    const nfd: ValidationResult = { ...nfc, matched: nfc.matched.normalize('NFD') };
    const nfdTexts = { 'yo.wA': WA.normalize('NFD'), 'yo.wB': WB.normalize('NFD') };
    expect(attribute(['li.wA', 'li.wB'], nfd, yo, nfdTexts)).toEqual(
      attribute(['li.wA', 'li.wB'], nfc),
    );
  });

  it('matches forms ignoring case and punctuation, and at any occurrence', () => {
    const accepted = `${WB}, ${WA.toUpperCase()} ${WA}.`;
    const r = grade(`${WB}, ${WA.toUpperCase()} zoke.`, accepted);
    expect(r.outcome).toBe('acceptedWithDifferences');
    const out = attribute(['li.wA', 'li.wB'], r);
    expect(out[0]!.outcome).toBe('acceptedWithDifferences');
    expect(out[1]!.outcome).toBe('correct');
  });

  it('attributes not-recognised speech words to the item that holds them', () => {
    const out = attribute(['li.wA', 'li.wB'], {
      outcome: 'incorrect',
      matched: P1,
      words: [
        { index: 0, expected: WA, status: 'recognised' },
        { index: 1, expected: WB, status: 'notRecognised' },
      ],
    });
    expect(out).toEqual([
      { learningItemId: 'li.wA', outcome: 'correct', dimensionIds: [] },
      { learningItemId: 'li.wB', outcome: 'incorrect', dimensionIds: [] },
    ]);
  });

  it('never carries answer text: only item IDs, outcomes and dimension IDs', () => {
    const r = grade(`zoke ${WB}`, P1);
    for (const o of attribute(['li.wA', 'li.wB', 'li.g'], r)) {
      expect(Object.keys(o).sort()).toEqual(['dimensionIds', 'learningItemId', 'outcome']);
    }
    expect(JSON.stringify(attribute(['li.wA'], r))).not.toContain('zoke');
  });

  it('an unknown practised item still gets one entry (the exercise outcome)', () => {
    const r = grade(`zoke ${WB}`, P1);
    expect(attribute(['li.missing'], r)).toEqual([
      { learningItemId: 'li.missing', outcome: r.outcome, dimensionIds: ['tone', 'underdot'] },
    ]);
  });
});
