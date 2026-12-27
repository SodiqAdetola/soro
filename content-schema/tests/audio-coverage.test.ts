// T236 (FR-082): every learning-item form and every target-language sentence shown as a prompt,
// option, tile or Tip example has exactly one approved clip whose text matches. Runs for a real
// language (yo) and the synthetic one (zz-synthetic): the rule names no language.
import { describe, expect, it } from 'vitest';
import {
  audioRequiredItemIds,
  checkAudioCoverage,
  type AudioCoverageItem,
} from '../src/audio-coverage.ts';

const LANGS = [
  { target: 'yo', base: 'en', word: 'ọkọ̀', other: 'ọkọ́', sentence: 'ọkọ̀ mi' },
  { target: 'zz-synthetic', base: 'en', word: 'zọ́kẹ̀', other: 'zọ̀kẹ̀', sentence: 'zọ́kẹ̀ vàṣí' },
];

for (const L of LANGS) {
  describe(`audio coverage (${L.target})`, () => {
    const text = (itemId: string, t: string, audioItemId?: string): AudioCoverageItem => ({
      itemId,
      kind: 'text',
      languageCode: L.target,
      text: t,
      ...(audioItemId ? { audioItemId } : {}),
    });
    const audio = (itemId: string, t: string): AudioCoverageItem => ({
      itemId,
      kind: 'audio',
      languageCode: L.target,
      text: t,
    });
    const base = (itemId: string, t: string): AudioCoverageItem => ({
      itemId,
      kind: 'text',
      languageCode: L.base,
      text: t,
    });
    const map = (...items: AudioCoverageItem[]) => new Map(items.map((i) => [i.itemId, i]));
    const lesson = (over: Partial<Parameters<typeof audioRequiredItemIds>[0]> = {}) => ({
      exercises: [],
      learningItems: [],
      tips: [],
      ...over,
    });

    it('requires a clip for forms, prompts, options, tiles and Tip examples in the target language', () => {
      const items = map(
        text('w', L.word),
        text('o', L.other),
        text('s', L.sentence),
        text('ex', L.sentence),
        base('m', 'meaning'),
        text('blank', `${L.word} ___`),
      );
      const ids = audioRequiredItemIds(
        lesson({
          exercises: [{ promptItemIds: ['s', 'blank'], optionItemIds: ['o', 'm'] }],
          learningItems: [{ formItemIds: ['w'], meaningItemId: 'm' }],
          tips: [
            {
              blocks: [
                { kind: 'example', itemId: 'ex' },
                { kind: 'explanation', itemId: 'm' },
              ],
            },
          ],
        }),
        items,
        L.target,
      );
      // Base-language items need no clip, and a sentence with a blank is never spoken (its audio
      // would give the answer away).
      expect([...ids].sort()).toEqual(['ex', 'o', 's', 'w']);
    });

    it('accepts an approved clip whose text equals the item text', () => {
      const items = map(text('w', L.word, 'aw'), audio('aw', L.word));
      expect(checkAudioCoverage(items, ['w'])).toEqual([]);
    });

    it('reports AUDIO_MISSING for an item with no clip, or a clip not in scope', () => {
      const items = map(text('w', L.word), text('v', L.other, 'gone'));
      expect(checkAudioCoverage(items, ['w', 'v'])).toEqual([
        { code: 'AUDIO_MISSING', itemId: 'w' },
        { code: 'AUDIO_MISSING', itemId: 'v', audioItemId: 'gone' },
      ]);
    });

    it('reports AUDIO_INVALID when the clip is not audio, or says different text', () => {
      const items = map(
        text('w', L.word, 'aw'),
        audio('aw', L.other), // a different tone pattern is a different word
        text('v', L.other, 'w'),
      );
      expect(checkAudioCoverage(items, ['w', 'v'])).toEqual([
        { code: 'AUDIO_INVALID', itemId: 'w', audioItemId: 'aw', message: 'textMismatch' },
        { code: 'AUDIO_INVALID', itemId: 'v', audioItemId: 'w', message: 'notAudio' },
      ]);
    });

    it('reports AUDIO_DUPLICATE when one form has two different clips', () => {
      const items = map(
        text('w1', L.word, 'a1'),
        text('w2', L.word, 'a2'),
        audio('a1', L.word),
        audio('a2', L.word),
      );
      expect(checkAudioCoverage(items, ['w1'])).toEqual([
        { code: 'AUDIO_DUPLICATE', itemId: 'w1', audioItemId: 'a1' },
        { code: 'AUDIO_DUPLICATE', itemId: 'w2', audioItemId: 'a2' },
      ]);
    });

    it('compares text after NFC, so a decomposed form is the same form', () => {
      const items = map(text('w', L.word, 'aw'), audio('aw', L.word.normalize('NFD')));
      expect(checkAudioCoverage(items, ['w'])).toEqual([]);
    });

    it('lets a Tip example use its block clip', () => {
      const items = map(text('ex', L.sentence), audio('ax', L.sentence));
      expect(checkAudioCoverage(items, ['ex'], new Map([['ex', 'ax']]))).toEqual([]);
    });
  });
}
