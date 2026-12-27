// T200 (TDD): per-item outcome attribution against the synthetic language and fixture course
// (constitution Principles I, II and VII). zz-synthetic has `segmentation: none`, so every
// character cluster is a token and forms are matched by the profile's tokenizer, never spaces.
import { describe, expect, it } from 'vitest';
import { learningItemSchema, type ContentItem } from '@soro/content-schema';
import { loadProfile } from '../../src/profile/index.ts';
import { attributeItemOutcomes, validateAnswer, type Strictness } from '../../src/index.ts';
import { cloneJson, zzProfileJson } from '../helpers/profiles.ts';
import itemsJson from '../../../content/fixtures/zz-synthetic-dev/items.json';
import learningItemsJson from '../../../content/fixtures/zz-synthetic-dev/learning-items.json';

const r0 = loadProfile(cloneJson(zzProfileJson));
if (!r0.ok) throw new Error(JSON.stringify(r0.error));
const zz = r0.value;

const items = new Map((itemsJson as ContentItem[]).map((i) => [i.itemId, i]));
const learningItems = (learningItemsJson as unknown[]).map((l) => learningItemSchema.parse(l));
const formTexts = Object.fromEntries(
  learningItems.flatMap((l) => l.formItemIds).map((id) => [id, items.get(id)!.text!]),
);
const text = (id: string) => items.get(id)!.text!;
const LENIENT: Strictness = { quantity: 'lenient', glow: 'lenient' };

function attributeFor(input: string, accepted: string, practises: string[]) {
  const r = validateAnswer({ input, accepted: [accepted], profile: zz, strictness: LENIENT });
  if (!('outcome' in r)) throw new Error(`engine unavailable: ${r.reason}`);
  return {
    r,
    out: attributeItemOutcomes({
      exercise: { practises },
      learningItems,
      formTexts,
      result: r,
      profile: zz,
    }),
  };
}

describe('attributeItemOutcomes (zz-synthetic, segmentation none)', () => {
  // zz.p1 is zz.wA followed by zz.wB with no space between them.
  const p1 = text('zz.p1');
  const [wA, wB] = [text('zz.wA'), text('zz.wB')];

  it('the fixture phrase is the two forms run together', () => {
    expect(p1).toBe(wA + wB);
  });

  it('a correct answer makes every item correct', () => {
    const { out } = attributeFor(p1, p1, ['li.wA', 'li.wB']);
    expect(out.map((o) => o.outcome)).toEqual(['correct', 'correct']);
  });

  it('attributes a missing mark to the item whose form holds it, across a run with no spaces', () => {
    // Drop the quantity mark (U+05B8) from wB's part only.
    const input = wA + wB.replace('ָ', '');
    const { r, out } = attributeFor(input, p1, ['li.wA', 'li.wB']);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(out).toEqual([
      { learningItemId: 'li.wA', outcome: 'correct', dimensionIds: [] },
      { learningItemId: 'li.wB', outcome: 'acceptedWithDifferences', dimensionIds: ['quantity'] },
    ]);
  });

  it('gives identical results for NFC and NFD input', () => {
    const input = wA + wB.replace('ָ', '');
    const a = attributeFor(input, p1, ['li.wA', 'li.wB']).out;
    const nfd = attributeFor(input.normalize('NFD'), p1.normalize('NFD'), ['li.wA', 'li.wB']).out;
    expect(nfd).toEqual(a);
  });

  it('skipped gives skipped for every item', () => {
    const out = attributeItemOutcomes({
      exercise: { practises: ['li.wA', 'li.wB'] },
      learningItems,
      formTexts,
      result: { outcome: 'skipped' },
      profile: zz,
    });
    expect(out.map((o) => o.outcome)).toEqual(['skipped', 'skipped']);
  });
});
