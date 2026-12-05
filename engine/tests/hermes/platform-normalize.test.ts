// R-04 (tasks T010): characterises the platform's `String.prototype.normalize`, which the engine
// relies on for NFC comparison (constitution Principle II). Runs under Vitest in Node and, via
// `run.ts`, inside the Hermes VM that the app ships.
//
// Strings are written with \u escapes so the source file's own normalisation cannot affect them.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

// Combining marks used by Yoruba orthography.
const ACUTE = '\u0301'; // high tone
const GRAVE = '\u0300'; // low tone
const MACRON = '\u0304'; // mid tone (rarely written)
const DOT_BELOW = '\u0323'; // underdot: ẹ ọ ṣ

describe('NFC composition of Yoruba sequences', () => {
  it.each([
    // [label, input, expected NFC]
    ['\u00E9 = e + acute', 'e' + ACUTE, '\u00E9'],
    ['\u1EB9 = e + dot below', 'e' + DOT_BELOW, '\u1EB9'],
    ['\u1ECD = o + dot below', 'o' + DOT_BELOW, '\u1ECD'],
    ['\u1E63 = s + dot below', 's' + DOT_BELOW, '\u1E63'],
    // There is no precomposed ọ́; NFC is ọ (U+1ECD) followed by a combining acute.
    ['\u1ECD\u0301 = o + dot below + acute', 'o' + DOT_BELOW + ACUTE, '\u1ECD' + ACUTE],
    ['\u1EB9\u0300 = e + dot below + grave', 'e' + DOT_BELOW + GRAVE, '\u1EB9' + GRAVE],
    ['\u1ECD\u0304 = o + dot below + macron', 'o' + DOT_BELOW + MACRON, '\u1ECD' + MACRON],
    // Canonical reordering: dot below (ccc 220) sorts before acute/grave (ccc 230).
    ['\u1ECD\u0301 typed as o + acute + dot below', 'o' + ACUTE + DOT_BELOW, '\u1ECD' + ACUTE],
    ['\u1EB9\u0300 typed as e + grave + dot below', 'e' + GRAVE + DOT_BELOW, '\u1EB9' + GRAVE],
    ['\u1ECD\u0301 typed as \u00F3 + dot below', '\u00F3' + DOT_BELOW, '\u1ECD' + ACUTE],
    // Syllabic nasals carry tone (profile `toneBearing`).
    ['\u0144 = n + acute', 'n' + ACUTE, '\u0144'],
    ['\u01F9 = n + grave', 'n' + GRAVE, '\u01F9'],
    ['\u1E3F = m + acute', 'm' + ACUTE, '\u1E3F'],
    ['m\u0300 stays decomposed (no precomposed form)', 'm' + GRAVE, 'm' + GRAVE],
    // Upper case.
    ['\u1ECC\u0301 = O + dot below + acute', 'O' + DOT_BELOW + ACUTE, '\u1ECC' + ACUTE],
    ['\u1E62 = S + dot below', 'S' + DOT_BELOW, '\u1E62'],
  ])('%s', (_label, input, expected) => {
    expect(input.normalize('NFC')).toBe(expected);
  });

  it('defaults to NFC when no form is given', () => {
    expect(('o' + DOT_BELOW + ACUTE).normalize()).toBe('\u1ECD' + ACUTE);
  });

  it('makes a whole phrase typed decomposed equal to the precomposed phrase', () => {
    // "Ọjọ́ dára" (good day), typed two ways.
    const precomposed = '\u1ECCj\u1ECD\u0301 d\u00E1ra';
    const decomposed = 'O' + DOT_BELOW + 'jo' + ACUTE + DOT_BELOW + ' da' + ACUTE + 'ra';
    expect(decomposed === precomposed).toBe(false);
    expect(decomposed.normalize('NFC')).toBe(precomposed.normalize('NFC'));
  });
});

describe('NFD decomposition of Yoruba sequences', () => {
  it.each([
    ['\u1ECD\u0301', '\u1ECD' + ACUTE, 'o' + DOT_BELOW + ACUTE],
    ['\u1EB9\u0300', '\u1EB9' + GRAVE, 'e' + DOT_BELOW + GRAVE],
    ['\u1E63', '\u1E63', 's' + DOT_BELOW],
    ['\u0144', '\u0144', 'n' + ACUTE],
    ['\u1ECC\u0301', '\u1ECC' + ACUTE, 'O' + DOT_BELOW + ACUTE],
  ])('%s decomposes to base + marks in canonical order', (_label, input, expected) => {
    expect(input.normalize('NFD')).toBe(expected);
  });

  it('round-trips NFD then NFC back to the NFC form', () => {
    const nfc = '\u1ECCj\u1ECD\u0301';
    expect(nfc.normalize('NFD').normalize('NFC')).toBe(nfc);
  });
});

describe('normalize() error handling', () => {
  it('throws RangeError for an unknown form', () => {
    expect(() => 'a'.normalize('NFX' as 'NFC')).toThrow(RangeError);
  });
});

describe('case mapping of Yoruba letters', () => {
  it.each([
    ['\u1ECC \u2192 \u1ECD', '\u1ECC', '\u1ECD'],
    ['\u1EB8 \u2192 \u1EB9', '\u1EB8', '\u1EB9'],
    ['\u1E62 \u2192 \u1E63', '\u1E62', '\u1E63'],
    ['\u1ECC\u0301 \u2192 \u1ECD\u0301 (mark kept)', '\u1ECC' + ACUTE, '\u1ECD' + ACUTE],
  ])('toLowerCase: %s', (_label, upper, lower) => {
    expect(upper.toLowerCase()).toBe(lower);
    expect(lower.toUpperCase()).toBe(upper);
  });
});

describe('normalisation properties', () => {
  const alphabet = [
    'a',
    'b',
    'd',
    'e',
    'f',
    'g',
    'gb',
    'h',
    'i',
    'j',
    'k',
    'l',
    'm',
    'n',
    'o',
    'p',
    'r',
    's',
    't',
    'u',
    'w',
    'y',
    'A',
    'E',
    'O',
    'S',
    ' ',
    ACUTE,
    GRAVE,
    MACRON,
    DOT_BELOW,
    '\u1EB9',
    '\u1ECD',
    '\u1E63',
    '\u00E9',
    '\u00F3',
    '\u0144',
  ];
  const yorubaLike = fc
    .array(fc.constantFrom(...alphabet), { maxLength: 24 })
    .map((p) => p.join(''));

  it('NFC is idempotent', () => {
    fc.assert(
      fc.property(yorubaLike, (s) => s.normalize('NFC').normalize('NFC') === s.normalize('NFC')),
    );
  });

  it('NFC(NFD(s)) equals NFC(s)', () => {
    fc.assert(
      fc.property(yorubaLike, (s) => s.normalize('NFD').normalize('NFC') === s.normalize('NFC')),
    );
  });

  it('NFD(NFC(s)) equals NFD(s)', () => {
    fc.assert(
      fc.property(yorubaLike, (s) => s.normalize('NFC').normalize('NFD') === s.normalize('NFD')),
    );
  });

  it('NFC is idempotent for arbitrary Unicode strings', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'grapheme', maxLength: 16 }),
        (s) => s.normalize('NFC').normalize('NFC') === s.normalize('NFC'),
      ),
    );
  });
});
