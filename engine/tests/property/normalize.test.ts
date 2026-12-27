// T022 (TDD): `normalize` is NFC, idempotent and insensitive to NFD input (Principle II).
// Strings are written with \u escapes so the source file's own normalisation cannot affect them.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { normalize } from '../../src/normalize/index.ts';

// Base letters and combining marks from both profiles: Yoruba (Latin + U+0301/0300/0323) and
// zz-synthetic (Hebrew block + U+05B8/05BC).
const BASES = [
  'a',
  'e',
  'i',
  'o',
  'u',
  's',
  'n',
  'm',
  'O',
  'E',
  'S',
  '\u1ECD',
  '\u1EB9',
  '\u1E63',
  '\u05D1',
  '\u05DB',
  '\u05E4',
  ' ',
];
const MARKS = ['\u0301', '\u0300', '\u0323', '\u0304', '\u05B8', '\u05BC'];
const text = fc
  .array(fc.oneof(fc.constantFrom(...BASES), fc.constantFrom(...MARKS)), { maxLength: 24 })
  .map((parts) => parts.join(''));

describe('normalize (NFC)', () => {
  it('composes known Yoruba sequences', () => {
    expect(normalize('o\u0323')).toBe('\u1ECD');
    expect(normalize('s\u0323')).toBe('\u1E63');
    expect(normalize('o\u0323\u0301')).toBe('\u1ECD\u0301');
    expect(normalize('o\u0301\u0323')).toBe('\u1ECD\u0301');
    expect(normalize('O\u0323mo\u0323')).toBe('\u1ECCm\u1ECD');
  });

  it('keeps zz-synthetic marks combining, in canonical order', () => {
    // U+05BC (ccc 21) typed before U+05B8 (ccc 18) is reordered; neither composes.
    expect(normalize('\u05D1\u05BC\u05B8')).toBe('\u05D1\u05B8\u05BC');
  });

  it('is idempotent', () => {
    fc.assert(fc.property(text, (s) => normalize(normalize(s)) === normalize(s)));
  });

  it('gives the same output for NFD input', () => {
    fc.assert(fc.property(text, (s) => normalize(s.normalize('NFD')) === normalize(s)));
  });

  it('leaves strings that are already NFC unchanged', () => {
    for (const s of ['\u1ECD\u0301k\u1ECD\u0300', 'ab\u00E9', '\u05D1\u05B8\u05BC', '']) {
      expect(normalize(s)).toBe(s);
    }
    fc.assert(
      fc.property(text, (s) => {
        const nfc = s.normalize('NFC');
        return normalize(nfc) === nfc;
      }),
    );
  });
});
