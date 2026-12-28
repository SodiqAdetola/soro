// Sentence coverage (2026-12-28) on the Yoruba profile's own data: respect forms, times of day,
// people and replies. The synthetic-language run is in tests/synthetic/sentence-coverage.test.ts.
import { readFileSync } from 'node:fs';
import { languageProfileSchema, SENTENCE_RULE_DEFAULTS } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import {
  itemsInText,
  lineRegisters,
  registersConsistent,
  sentenceCoverage,
  sentenceKey,
} from '../../src/index.ts';

const profile = languageProfileSchema.parse(
  JSON.parse(
    readFileSync(new URL('../../../content/languages/yo/profile.json', import.meta.url), 'utf8'),
  ),
);
const items = [
  { learningItemId: 'polite', forms: ['Ẹ káàárọ̀'] },
  { learningItemId: 'familiar', forms: ['Káàárọ̀'] },
  { learningItemId: 'polite-ma', forms: ['Ẹ káàárọ̀ mà'] },
  { learningItemId: 'e', forms: ['ẹ'] },
  { learningItemId: 'ma', forms: ['mà'] },
  { learningItemId: 'bye', forms: ['Ó dàbọ̀'] },
];

describe('levels of respect', () => {
  it('reads a line’s register from its longest forms', () => {
    expect(lineRegisters('Ẹ káàárọ̀ mà.', profile)).toEqual(['respectful']);
    expect(lineRegisters('Káàárọ̀, Bisi.', profile)).toEqual(['familiar']);
    expect(lineRegisters('Ó dàbọ̀, Kemi.', profile)).toEqual([]);
    expect(lineRegisters('Ó dàbọ̀ mà.', profile)).toEqual(['respectful']);
  });

  it('refuses a mixed line, and lets two speakers differ', () => {
    expect(registersConsistent('Káàárọ̀ mà.', profile)).toBe(false);
    expect(registersConsistent('Ẹ káàárọ̀ mà.\nKáàárọ̀, Tola.', profile)).toBe(true);
  });
});

describe('items in a text', () => {
  it('counts items inside a longer form, but not a familiar form inside a polite one', () => {
    expect(itemsInText('Ẹ káàárọ̀ mà.', items, profile)).toEqual(['polite', 'polite-ma', 'e', 'ma']);
    expect(itemsInText('Káàárọ̀, Bisi.', items, profile)).toEqual(['familiar']);
  });
});

describe('near-duplicates', () => {
  it('ignores the name, case and punctuation, and keeps marks and who is respected', () => {
    const key = (s: string) => sentenceKey(s, profile);
    expect(key('Ó dàbọ̀, Kemi.')).toBe(key('ó dàbọ̀ Tola!'));
    expect(key('Ẹ káàárọ̀ mà.')).not.toBe(key('Ẹ káàárọ̀ sà.'));
    expect(key('Ó dàbọ̀.')).not.toBe(key('Ó dàbọ̀, Kemi.'));
    expect(key('Káàárọ̀.\nKáàárọ̀.')).not.toBe(key('Káàárọ̀ Káàárọ̀'));
  });
});

describe('sentenceCoverage', () => {
  const cover = (texts: string[], rules = {}) =>
    sentenceCoverage({
      rules: { ...SENTENCE_RULE_DEFAULTS, ...rules },
      items,
      sentences: texts.map((text) => ({ text })),
      names: ['Tola', 'Kemi', 'Bisi'],
      profile,
    });

  it('counts items, people, times of day and exchanges, and names every gap', () => {
    const c = cover(['Ẹ káàárọ̀ mà.\nKáàárọ̀, Tola.', 'Ó dàbọ̀, Kemi.', 'Ó dàbọ̀, Bisi.']);
    // The last two differ only in the name: one sentence.
    expect(c.sentences).toBe(2);
    expect(c.items.map((i) => i.sentences)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(c.people).toEqual({ found: ['Tola', 'Kemi', 'olderWoman'], min: 4 });
    // Only the morning can be said with these items, so only one time of day is asked for.
    expect(c.timesOfDay).toEqual({ found: ['morning'], min: 1 });
    expect(c.exchanges).toEqual({ count: 1, min: 4 });
    expect(c.gaps).toEqual(['sentences', 'items', 'people', 'exchanges']);
  });

  it('two lines that are not a greeting and its reply are not an exchange', () => {
    expect(cover(['Ẹ káàárọ̀ mà.\nÓ dàbọ̀, Tola.']).exchanges.count).toBe(0);
  });

  it('a unit within a tenth of its target has enough', () => {
    const rules = { target: 2, minPerItem: 1, minPeople: 0, minExchanges: 0 };
    expect(cover(['Ẹ káàárọ̀ mà.\nKáàárọ̀.', 'Ó dàbọ̀.'], rules).gaps).toEqual([]);
    expect(cover([], { target: 24 }).enough).toBe(22);
  });
});
