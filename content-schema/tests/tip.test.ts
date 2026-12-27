// T193: Tip schema (data-model.md "Tip"; FR-072).
import { describe, expect, it } from 'vitest';
import { TIP_MAX_BLOCKS, tipSchema } from '../src/tip.ts';
import { messages, validTip } from './fixtures.ts';

const parse = (v: unknown) => tipSchema.safeParse(v);
const explanation = (i: number) => ({ kind: 'explanation', itemId: `en.tip.b${i}` });

describe('tipSchema', () => {
  it('accepts a valid tip', () => {
    expect(parse(validTip()).success).toBe(true);
  });

  it.each(['tipId', 'unitId', 'titleItemId', 'blocks'])('requires %s', (k) => {
    const t: Record<string, unknown> = validTip();
    delete t[k];
    expect(parse(t).success).toBe(false);
  });

  it('defaults showAtUnitStart to false and explainsLearningItemIds to empty', () => {
    const { showAtUnitStart: _s, ...t } = validTip();
    const parsed = tipSchema.parse(t);
    expect(parsed.showAtUnitStart).toBe(false);
    expect(parsed.explainsLearningItemIds).toEqual([]);
  });

  it('needs 1–6 blocks', () => {
    expect(TIP_MAX_BLOCKS).toBe(6);
    expect(parse(validTip({ blocks: [] })).success).toBe(false);
    expect(parse(validTip({ blocks: [1, 2, 3, 4, 5, 6].map(explanation) })).success).toBe(true);
    expect(parse(validTip({ blocks: [1, 2, 3, 4, 5, 6, 7].map(explanation) })).success).toBe(false);
  });

  it('accepts only explanation and example blocks', () => {
    expect(parse(validTip({ blocks: [{ kind: 'quiz', itemId: 'x' }] })).success).toBe(false);
  });

  it('allows audio on examples only', () => {
    expect(
      parse(validTip({ blocks: [{ kind: 'example', itemId: 'xx.a', audioItemId: 'xx.au' }] }))
        .success,
    ).toBe(true);
    expect(
      messages(
        parse(
          validTip({ blocks: [{ kind: 'explanation', itemId: 'en.a', audioItemId: 'xx.au' }] }),
        ),
      ),
    ).toContain('audioOnlyOnExample');
  });
});
