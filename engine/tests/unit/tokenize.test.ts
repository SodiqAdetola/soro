// T024 (TDD): tokenize follows the profile's segmentation and never assumes spaces.
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { joinWords, tokenize } from '../../src/tokenize/index.ts';
import { cloneJson, yoProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const yo = load(cloneJson(yoProfileJson));
const texts = (s: string) => tokenize(s, yo).map((t) => t.text);

describe('tokenize: space segmentation (yo)', () => {
  it('splits on spaces', () => {
    expect(texts('\u1ECCm\u1ECD mi')).toEqual(['\u1ECCm\u1ECD', 'mi']);
  });

  it('treats runs of any Unicode whitespace as one separator and trims the ends', () => {
    expect(texts('  a\t\tb\n c\u00A0d  ')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('returns no tokens for empty or blank input', () => {
    expect(texts('')).toEqual([]);
    expect(texts('   ')).toEqual([]);
  });

  it('normalises to NFC first, so NFD input gives the same tokens', () => {
    expect(texts('O\u0323mo\u0323\u0301 mi')).toEqual(texts('\u1ECCm\u1ECD\u0301 mi'));
    expect(texts('O\u0323mo\u0323\u0301 mi')).toEqual(['\u1ECCm\u1ECD\u0301', 'mi']);
  });

  it('gives each token its index and offsets in the normalised text', () => {
    const tokens = tokenize(' ab  cd', yo);
    expect(tokens).toEqual([
      { index: 0, text: 'ab', start: 1, end: 3 },
      { index: 1, text: 'cd', start: 5, end: 7 },
    ]);
  });
});

describe('tokenize: custom separators strategy', () => {
  const custom = load({
    ...cloneJson(yoProfileJson as object),
    segmentation: 'custom',
    segmenter: { strategy: 'separators', separators: ['\u00B7', '|'] },
  });

  it('splits only on the declared separators, not on spaces', () => {
    expect(tokenize('ab\u00B7c d|e', custom).map((t) => t.text)).toEqual(['ab', 'c d', 'e']);
  });

  it('drops empty tokens and trims whitespace around them', () => {
    expect(tokenize('|ab || cd |', custom).map((t) => t.text)).toEqual(['ab', 'cd']);
  });
});

describe('joinWords (T060: word-bank answers)', () => {
  it('joins with a space for space segmentation, and round-trips through tokenize', () => {
    expect(joinWords(['\u1ECCm\u1ECD', 'mi'], yo)).toBe('\u1ECCm\u1ECD mi');
    expect(texts(joinWords(['a', 'b'], yo))).toEqual(['a', 'b']);
  });

  it('joins with the first separator for custom segmentation', () => {
    const custom = load({
      ...cloneJson(yoProfileJson as object),
      segmentation: 'custom',
      segmenter: { strategy: 'separators', separators: ['\u00B7', '|'] },
    });
    expect(joinWords(['a', 'b'], custom)).toBe('a\u00B7b');
    expect(tokenize(joinWords(['a', 'b'], custom), custom).map((t) => t.text)).toEqual(['a', 'b']);
  });
});
