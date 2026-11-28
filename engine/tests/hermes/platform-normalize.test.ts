// R-04 (tasks T010): characterises the platform's `String.prototype.normalize`, which the engine
// relies on for NFC comparison (constitution Principle II). Runs under Vitest in Node and, via
// `run.ts`, inside the Hermes VM that the app ships.
//
// Strings are written with \u escapes so the source file's own normalisation cannot affect them.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

// Combining marks used by Yoruba orthography.
const ACUTE = '́'; // high tone
const GRAVE = '̀'; // low tone
const MACRON = '̄'; // mid tone (rarely written)
const DOT_BELOW = '̣'; // underdot: ẹ ọ ṣ

describe('NFC composition of Yoruba sequences', () => {
  it.each([
    // [label, input, expected NFC]
    ['é = e + acute', 'e' + ACUTE, 'é'],
    ['ẹ = e + dot below', 'e' + DOT_BELOW, 'ẹ'],
    ['ọ = o + dot below', 'o' + DOT_BELOW, 'ọ'],
    ['ṣ = s + dot below', 's' + DOT_BELOW, 'ṣ'],
    // There is no precomposed ọ́; NFC is ọ (U+1ECD) followed by a combining acute.
    ['ọ́ = o + dot below + acute', 'o' + DOT_BELOW + ACUTE, 'ọ' + ACUTE],
    ['ẹ̀ = e + dot below + grave', 'e' + DOT_BELOW + GRAVE, 'ẹ' + GRAVE],
    ['ọ̄ = o + dot below + macron', 'o' + DOT_BELOW + MACRON, 'ọ' + MACRON],
    // Canonical reordering: dot below (ccc 220) sorts before acute/grave (ccc 230).
    ['ọ́ typed as o + acute + dot below', 'o' + ACUTE + DOT_BELOW, 'ọ' + ACUTE],
    ['ẹ̀ typed as e + grave + dot below', 'e' + GRAVE + DOT_BELOW, 'ẹ' + GRAVE],
    ['ọ́ typed as ó + dot below', 'ó' + DOT_BELOW, 'ọ' + ACUTE],
    // Syllabic nasals carry tone (profile `toneBearing`).
    ['ń = n + acute', 'n' + ACUTE, 'ń'],
    ['ǹ = n + grave', 'n' + GRAVE, 'ǹ'],
    ['ḿ = m + acute', 'm' + ACUTE, 'ḿ'],
    ['m̀ stays decomposed (no precomposed form)', 'm' + GRAVE, 'm' + GRAVE],
    // Upper case.
    ['Ọ́ = O + dot below + acute', 'O' + DOT_BELOW + ACUTE, 'Ọ' + ACUTE],
    ['Ṣ = S + dot below', 'S' + DOT_BELOW, 'Ṣ'],
  ])('%s', (_label, input, expected) => {
    expect(input.normalize('NFC')).toBe(expected);
  });

  it('defaults to NFC when no form is given', () => {
    expect(('o' + DOT_BELOW + ACUTE).normalize()).toBe('ọ' + ACUTE);
  });

  it('makes a whole phrase typed decomposed equal to the precomposed phrase', () => {
    // "Ọjọ́ dára" (good day), typed two ways.
    const precomposed = 'Ọjọ́ dára';
    const decomposed = 'O' + DOT_BELOW + 'jo' + ACUTE + DOT_BELOW + ' da' + ACUTE + 'ra';
    expect(decomposed === precomposed).toBe(false);
    expect(decomposed.normalize('NFC')).toBe(precomposed.normalize('NFC'));
  });
});

describe('NFD decomposition of Yoruba sequences', () => {
  it.each([
    ['ọ́', 'ọ' + ACUTE, 'o' + DOT_BELOW + ACUTE],
    ['ẹ̀', 'ẹ' + GRAVE, 'e' + DOT_BELOW + GRAVE],
    ['ṣ', 'ṣ', 's' + DOT_BELOW],
    ['ń', 'ń', 'n' + ACUTE],
    ['Ọ́', 'Ọ' + ACUTE, 'O' + DOT_BELOW + ACUTE],
  ])('%s decomposes to base + marks in canonical order', (_label, input, expected) => {
    expect(input.normalize('NFD')).toBe(expected);
  });

  it('round-trips NFD then NFC back to the NFC form', () => {
    const nfc = 'Ọjọ́';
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
    ['Ọ → ọ', 'Ọ', 'ọ'],
    ['Ẹ → ẹ', 'Ẹ', 'ẹ'],
    ['Ṣ → ṣ', 'Ṣ', 'ṣ'],
    ['Ọ́ → ọ́ (mark kept)', 'Ọ' + ACUTE, 'ọ' + ACUTE],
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
    'ẹ',
    'ọ',
    'ṣ',
    'é',
    'ó',
    'ń',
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
