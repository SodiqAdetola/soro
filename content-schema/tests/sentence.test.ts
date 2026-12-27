// T252 (TDD): Sentence (data-model.md "Sentence"; FR-090, FR-091). Sentences are course data that
// hold references only. Their tiles, joined with the profile's joinWords, equal the sentence text
// apart from case and punctuation, for any segmentation. The join is passed in; this test uses a
// stand-in, and engine/tests/unit/sentence-tiles.test.ts runs the check with the engine's joinWords.
import { describe, expect, it } from 'vitest';
import type { LanguageProfile } from '../src/profile.ts';
import { checkSentenceTiles, sentenceSchema, sentencesFileSchema } from '../src/sentence.ts';
import { messages } from './fixtures.ts';

const sentence = (over: Record<string, unknown> = {}) => ({
  sentenceId: 's1',
  unitId: 'u1',
  targetItemId: 'xx.s1',
  meaningItemId: 'en.s1',
  learningItemIds: ['li.a', 'li.b'],
  targetTileItemIds: ['xx.a', 'xx.b'],
  baseTileItemIds: ['en.t.we', 'en.t.go'],
  ...over,
});

const profile = (segmentation: 'space' | 'none'): LanguageProfile =>
  ({ segmentation }) as LanguageProfile;
const joinWords = (words: readonly string[], p: LanguageProfile) =>
  words.join(p.segmentation === 'none' ? '' : ' ');

describe('sentenceSchema', () => {
  it('accepts a sentence of references, with accepted answers defaulting to none', () => {
    const s = sentenceSchema.parse(sentence());
    expect(s.acceptedTargetItemIds).toEqual([]);
    expect(s.acceptedMeaningItemIds).toEqual([]);
    expect(
      sentenceSchema.safeParse(
        sentence({ acceptedTargetItemIds: ['xx.s1b'], acceptedMeaningItemIds: ['en.s1b'] }),
      ).success,
    ).toBe(true);
  });

  it.each(['text', 'meaning', 'tiles'])('holds no text: rejects a %s field', (field) => {
    expect(sentenceSchema.safeParse(sentence({ [field]: 'x' })).success).toBe(false);
  });

  it.each(['sentenceId', 'unitId', 'targetItemId', 'meaningItemId'])('requires %s', (k) => {
    const s: Record<string, unknown> = sentence();
    delete s[k];
    expect(sentenceSchema.safeParse(s).success).toBe(false);
  });

  it('needs at least one learning item and one tile a side, with no repeated learning item', () => {
    expect(sentenceSchema.safeParse(sentence({ learningItemIds: [] })).success).toBe(false);
    expect(sentenceSchema.safeParse(sentence({ targetTileItemIds: [] })).success).toBe(false);
    expect(sentenceSchema.safeParse(sentence({ baseTileItemIds: [] })).success).toBe(false);
    expect(
      messages(sentenceSchema.safeParse(sentence({ learningItemIds: ['li.a', 'li.a'] }))),
    ).toContain('duplicateLearningItem');
  });

  it('allows a repeated tile (a word used twice), and the main answer is not also accepted', () => {
    expect(
      sentenceSchema.safeParse(sentence({ targetTileItemIds: ['xx.a', 'xx.a'] })).success,
    ).toBe(true);
    expect(
      messages(sentenceSchema.safeParse(sentence({ acceptedTargetItemIds: ['xx.s1'] }))),
    ).toContain('mainAnswerRepeated');
    expect(
      messages(sentenceSchema.safeParse(sentence({ acceptedMeaningItemIds: ['en.s1'] }))),
    ).toContain('mainAnswerRepeated');
  });

  it('a sentences file has unique sentence IDs', () => {
    expect(
      sentencesFileSchema.safeParse([sentence(), sentence({ sentenceId: 's2' })]).success,
    ).toBe(true);
    expect(messages(sentencesFileSchema.safeParse([sentence(), sentence()]))).toContain(
      'duplicateSentence',
    );
  });
});

describe('checkSentenceTiles', () => {
  const texts: Record<string, string> = {
    'xx.s1': 'Ab cd.',
    'xx.a': 'ab',
    'xx.b': 'Cd',
    'en.s1': 'We go!',
    'en.t.we': 'we',
    'en.t.go': 'go',
  };
  const check = (s = sentence(), t = texts, target = profile('space')) =>
    checkSentenceTiles(sentenceSchema.parse(s), {
      text: (id) => t[id],
      target,
      base: profile('space'),
      joinWords,
    });

  it('accepts tiles that join to the text apart from case and punctuation', () => {
    expect(check()).toEqual([]);
  });

  it('reports a side whose tiles do not join to its text', () => {
    expect(check(sentence({ targetTileItemIds: ['xx.b', 'xx.a'] }))).toEqual([
      { code: 'TILES_MISMATCH', sentenceId: 's1', side: 'target' },
    ]);
    expect(check(sentence({ baseTileItemIds: ['en.t.we'] }))).toEqual([
      { code: 'TILES_MISMATCH', sentenceId: 's1', side: 'base' },
    ]);
  });

  it('reports a missing text item', () => {
    expect(check(sentence({ targetTileItemIds: ['xx.a', 'xx.zz'] }))).toEqual([
      { code: 'ITEM_MISSING', sentenceId: 's1', itemId: 'xx.zz' },
    ]);
  });

  it('joins with nothing for segmentation: none', () => {
    const t = { ...texts, 'xx.s1': 'אבגד', 'xx.a': 'אב', 'xx.b': 'גד' };
    expect(check(sentence(), t, profile('none'))).toEqual([]);
    expect(check(sentence(), { ...t, 'xx.s1': 'אב גד' }, profile('none'))).toEqual([
      { code: 'TILES_MISMATCH', sentenceId: 's1', side: 'target' },
    ]);
  });
});
