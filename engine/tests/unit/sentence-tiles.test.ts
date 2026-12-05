// T252: the sentence tile rule (data-model.md "Sentence") with the engine's own joinWords, for a
// space-segmented profile and a `segmentation: none` one (the synthetic language).
import { checkSentenceTiles, sentenceSchema } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { joinWords } from '../../src/tokenize/index.ts';
import { cloneJson, zzProfileJson, yoProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

const sentence = sentenceSchema.parse({
  sentenceId: 's1',
  unitId: 'u1',
  targetItemId: 't',
  meaningItemId: 'm',
  learningItemIds: ['li.a', 'li.b'],
  targetTileItemIds: ['t.a', 't.b'],
  baseTileItemIds: ['m.a', 'm.b'],
});

describe('checkSentenceTiles with joinWords', () => {
  const base = load(cloneJson(yoProfileJson));
  const check = (target: ReturnType<typeof load>, texts: Record<string, string>) =>
    checkSentenceTiles(sentence, { text: (id) => texts[id], target, base, joinWords });
  const baseTexts = { m: 'Test words.', 'm.a': 'test', 'm.b': 'words' };

  it('space segmentation: tiles joined with a space', () => {
    const yo = load(cloneJson(yoProfileJson));
    expect(check(yo, { ...baseTexts, t: 'Ọmọ mi.', 't.a': 'Ọmọ', 't.b': 'mi' })).toEqual([]);
    expect(check(yo, { ...baseTexts, t: 'Ọmọmi', 't.a': 'Ọmọ', 't.b': 'mi' })).toEqual([
      { code: 'TILES_MISMATCH', sentenceId: 's1', side: 'target' },
    ]);
  });

  it('segmentation none: tiles joined with nothing', () => {
    const zz = load(cloneJson(zzProfileJson));
    expect(zz.segmentation).toBe('none');
    expect(check(zz, { ...baseTexts, t: 'אבג', 't.a': 'אב', 't.b': 'ג' })).toEqual([]);
    expect(check(zz, { ...baseTexts, t: 'אב ג', 't.a': 'אב', 't.b': 'ג' })).toEqual([
      { code: 'TILES_MISMATCH', sentenceId: 's1', side: 'target' },
    ]);
  });
});
