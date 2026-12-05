// T024 (TDD): `none` segmentation gives character tokens (zz-synthetic); marks stay on their base.
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { joinWords, tokenize } from '../../src/tokenize/index.ts';
import { cloneJson, zzProfileJson } from '../helpers/profiles.ts';

const r = loadProfile(cloneJson(zzProfileJson));
if (!r.ok) throw new Error(JSON.stringify(r.error));
const zz = r.value;
const texts = (s: string) => tokenize(s, zz).map((t) => t.text);

describe('tokenize: none segmentation (zz-synthetic)', () => {
  it('makes one token per base character with its combining marks', () => {
    expect(texts('\u05D1\u05BC\u05DB\u05B8\u05E4')).toEqual([
      '\u05D1\u05BC',
      '\u05DB\u05B8',
      '\u05E4',
    ]);
  });

  it('normalises first: marks typed out of canonical order give the same token', () => {
    expect(texts('\u05D1\u05BC\u05B8')).toEqual(['\u05D1\u05B8\u05BC']);
  });

  it('does not treat a space as a word boundary, and does not emit whitespace tokens', () => {
    expect(texts('\u05D1 \u05DB')).toEqual(['\u05D1', '\u05DB']);
  });

  it('numbers tokens in order with offsets', () => {
    expect(tokenize('\u05D1\u05BC\u05DB', zz)).toEqual([
      { index: 0, text: '\u05D1\u05BC', start: 0, end: 2 },
      { index: 1, text: '\u05DB', start: 2, end: 3 },
    ]);
  });

  it('returns no tokens for empty input', () => {
    expect(texts('')).toEqual([]);
  });
});

describe('joinWords: none segmentation (zz-synthetic)', () => {
  it('joins with nothing, so the characters stay one string', () => {
    expect(joinWords(['\u05D1\u05BC', '\u05DB'], zz)).toBe('\u05D1\u05BC\u05DB');
  });
});
