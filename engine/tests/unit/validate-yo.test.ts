// T052 (TDD): answer classification against the Yoruba profile (spec User Story 1 scenarios 2–4,
// the Edge Cases, FR-014 to FR-020; contracts/engine-api.md "Answer validation and
// classification").
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { validateAnswer, type Strictness, type ValidationResult } from '../../src/index.ts';
import { cloneJson, yoProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const yo = load(cloneJson(yoProfileJson));

const LENIENT: Strictness = { tone: 'lenient', underdot: 'lenient' };
const STRICT: Strictness = { tone: 'strict', underdot: 'strict' };

function check(
  input: string,
  accepted: string | string[],
  strictness: Strictness,
  ignoreCaseAndPunctuation?: boolean,
): ValidationResult {
  const r = validateAnswer({
    input,
    accepted: Array.isArray(accepted) ? accepted : [accepted],
    profile: yo,
    strictness,
    ...(ignoreCaseAndPunctuation === undefined ? {} : { ignoreCaseAndPunctuation }),
  });
  if (!('outcome' in r)) throw new Error(`engine unavailable: ${r.reason}`);
  return r;
}

const dims = (r: ValidationResult) => [...new Set(r.differences.map((d) => d.dimensionId))];

describe('validateAnswer (yo): scenario 2, underdot', () => {
  it('"omo" for "\u1ECCm\u1ECD" under the typed lenient default is accepted with underdot differences', () => {
    const r = check('omo', '\u1ECCm\u1ECD', LENIENT);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(r.matched).toBe('\u1ECCm\u1ECD');
    expect(dims(r)).toEqual(['underdot']);
    expect(r.differences).toEqual([
      expect.objectContaining({ kind: 'missing', position: { token: 0, char: 0 } }),
      expect.objectContaining({ kind: 'missing', position: { token: 0, char: 2 } }),
    ]);
    expect(r.wordsWithDifferences).toEqual([0]);
  });

  it('the same answer is incorrect when underdot is strict', () => {
    const r = check('omo', '\u1ECCm\u1ECD', STRICT);
    expect(r.outcome).toBe('incorrect');
    expect(dims(r)).toEqual(['underdot']);
  });

  it('a difference carries the expected and actual characters', () => {
    const r = check('omo', '\u1ECCm\u1ECD', LENIENT);
    expect(r.differences[1]).toMatchObject({ expected: '\u1ECD', actual: 'o' });
  });
});

describe('validateAnswer (yo): scenario 3, tone', () => {
  // ọkọ̀ = ọ k ọ + grave (low tone) on the last vowel.
  const okoLow = '\u1ECDk\u1ECD\u0300';

  it('"\u1ECDk\u1ECD" for "\u1ECDk\u1ECD\u0300" with tone strict is incorrect, with a tone difference only', () => {
    const r = check('\u1ECDk\u1ECD', okoLow, { tone: 'strict', underdot: 'lenient' });
    expect(r.outcome).toBe('incorrect');
    expect(r.differences).toEqual([
      {
        dimensionId: 'tone',
        kind: 'missing',
        position: { token: 0, char: 2 },
        expected: '\u1ECD\u0300',
        actual: '\u1ECD',
      },
    ]);
    expect(r.wordsWithDifferences).toEqual([0]);
  });

  it('a mark on the wrong vowel counts as tone, not spelling', () => {
    const r = check('\u1ECD\u0300k\u1ECD', okoLow, LENIENT);
    expect(r.outcome).toBe('incorrect');
    expect(dims(r)).toEqual(['tone']);
    expect(r.differences.map((d) => [d.kind, d.position.char])).toEqual([
      ['wrong', 0],
      ['missing', 2],
    ]);
  });

  it('a wrong mark (high for low) is an error even when lenient', () => {
    const r = check('\u1ECDk\u1ECD\u0301', okoLow, LENIENT);
    expect(r.outcome).toBe('incorrect');
    expect(r.differences).toEqual([
      expect.objectContaining({
        dimensionId: 'tone',
        kind: 'wrong',
        position: { token: 0, char: 2 },
      }),
    ]);
  });

  it('an unmarked mid tone in lenient mode is accepted, and the correct form is shown (FR-017 note)', () => {
    const r = check('\u1ECDk\u1ECD', okoLow, LENIENT);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(r.matched).toBe(okoLow);
    expect(r.differences).toEqual([
      expect.objectContaining({ dimensionId: 'tone', kind: 'missing' }),
    ]);
  });

  it('tone set to ignore accepts any tone difference but still reports it (FR-018)', () => {
    const r = check('\u1ECD\u0301k\u1ECD', okoLow, { tone: 'ignore', underdot: 'strict' });
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(dims(r)).toEqual(['tone']);
  });
});

describe('validateAnswer (yo): syllabic nasals carry tone', () => {
  const nla = '\u0144l\u00E1'; // \u0144l\u00E1

  it('a missing tone on a syllabic nasal is a tone difference', () => {
    const r = check('nl\u00E1', nla, STRICT);
    expect(r.outcome).toBe('incorrect');
    expect(r.differences).toEqual([
      expect.objectContaining({
        dimensionId: 'tone',
        kind: 'missing',
        position: { token: 0, char: 0 },
      }),
    ]);
  });

  it('a wrong tone on a syllabic nasal is a tone error, even when lenient', () => {
    const r = check('\u01F9l\u00E1', nla, LENIENT); // \u01F9l\u00E1
    expect(r.outcome).toBe('incorrect');
    expect(r.differences).toEqual([
      expect.objectContaining({
        dimensionId: 'tone',
        kind: 'wrong',
        position: { token: 0, char: 0 },
      }),
    ]);
  });

  it('m with a combining grave (no precomposed form) is compared like any other nasal', () => {
    expect(check('m\u0300', 'm\u0300', STRICT).outcome).toBe('correct');
    expect(check('m', 'm\u0300', LENIENT).outcome).toBe('acceptedWithDifferences');
  });

  // T159 (2026-12-04): the macron marks mid tone on a syllabic nasal (CLDR yo exemplars m̄ n̄).
  it('a missing mid macron on a syllabic nasal is a tone difference, not a spelling error', () => {
    const lenient = check('n', 'n\u0304', LENIENT);
    expect(lenient.outcome).toBe('acceptedWithDifferences');
    expect(dims(lenient)).toEqual(['tone']);
    const strict = check('n', 'n\u0304', STRICT);
    expect(strict.outcome).toBe('incorrect');
    expect(strict.differences).toEqual([
      expect.objectContaining({ dimensionId: 'tone', kind: 'missing' }),
    ]);
  });
});

describe('validateAnswer (yo): scenario 4 and normalisation', () => {
  it('an exact answer is correct with no differences', () => {
    const r = check('\u1ECCm\u1ECD', '\u1ECCm\u1ECD', STRICT);
    expect(r).toEqual({
      outcome: 'correct',
      matched: '\u1ECCm\u1ECD',
      differences: [],
      wordsWithDifferences: [],
    });
  });

  it('combining-character input is treated like the precomposed form (FR-014)', () => {
    expect(check('O\u0323mo\u0323', '\u1ECCm\u1ECD', STRICT).outcome).toBe('correct');
    expect(check('o\u0301\u0323', '\u1ECD\u0301', STRICT).outcome).toBe('correct');
  });

  it('a different letter is a spelling difference, reported under the letter dimension', () => {
    const r = check('\u1ECDk\u1ECD', '\u1ECDm\u1ECD', LENIENT);
    expect(r.outcome).toBe('incorrect');
    expect(r.differences).toEqual([
      expect.objectContaining({
        dimensionId: 'underdot',
        kind: 'letter',
        position: { token: 0, char: 1 },
      }),
    ]);
  });

  it('spelling errors are never accepted, whatever the strictness', () => {
    const ignoreAll: Strictness = { tone: 'ignore', underdot: 'ignore' };
    expect(check('\u1ECDk\u1ECD', '\u1ECDm\u1ECD', ignoreAll).outcome).toBe('incorrect');
  });

  it('a missing word is incorrect and identifies the word', () => {
    const r = check('\u1ECDm\u1ECD', '\u1ECDm\u1ECD mi', LENIENT);
    expect(r.outcome).toBe('incorrect');
    expect(r.wordsWithDifferences).toEqual([1]);
  });

  it('an extra word is incorrect', () => {
    expect(check('\u1ECDm\u1ECD mi mi', '\u1ECDm\u1ECD mi', LENIENT).outcome).toBe('incorrect');
  });

  it('empty input is incorrect', () => {
    expect(check('   ', '\u1ECDm\u1ECD', LENIENT).outcome).toBe('incorrect');
  });
});

describe('validateAnswer (yo): capitalisation and punctuation (FR-020)', () => {
  it('ignores capitalisation, surrounding whitespace and final punctuation by default', () => {
    expect(check('  \u1ECDM\u1ECD.  ', '\u1ECCm\u1ECD', STRICT).outcome).toBe('correct');
    expect(check('\u1ECCm\u1ECD  mi!', '\u1ECDm\u1ECD mi', STRICT).outcome).toBe('correct');
  });

  it('ignores punctuation attached to words inside the sentence', () => {
    expect(
      check(
        'b\u1EB9\u0301\u1EB9\u0300ni \u00F3 d\u00E1ra',
        'B\u1EB9\u0301\u1EB9\u0300ni, \u00F3 d\u00E1ra.',
        STRICT,
      ).outcome,
    ).toBe('correct');
  });

  it('keeps the matched answer exactly as authored, punctuation and capitals included', () => {
    expect(check('\u1ECDm\u1ECD', '\u1ECCm\u1ECD!', STRICT).matched).toBe('\u1ECCm\u1ECD!');
  });

  it('counts capitalisation and punctuation when the exercise targets them', () => {
    expect(check('\u1ECDm\u1ECD', '\u1ECCm\u1ECD', STRICT, false).outcome).toBe('incorrect');
    expect(check('\u1ECCm\u1ECD', '\u1ECCm\u1ECD.', STRICT, false).outcome).toBe('incorrect');
    expect(check('\u1ECCm\u1ECD.', '\u1ECCm\u1ECD.', STRICT, false).outcome).toBe('correct');
  });
});

describe('validateAnswer (yo): wordsWithDifferences (FR-016)', () => {
  it('lists every affected word, with the dimension of each difference', () => {
    // ọmọ mi dára, typed as "omo mi dara"
    const r = check('omo mi dara', '\u1ECDm\u1ECD mi d\u00E1ra', LENIENT);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(r.wordsWithDifferences).toEqual([0, 2]);
    expect(r.differences.filter((d) => d.position.token === 0).map((d) => d.dimensionId)).toEqual([
      'underdot',
      'underdot',
    ]);
    expect(r.differences.filter((d) => d.position.token === 2)).toEqual([
      expect.objectContaining({
        dimensionId: 'tone',
        kind: 'missing',
        position: { token: 2, char: 1 },
      }),
    ]);
  });

  it('word indexes refer to the matched answer as the profile segments it, punctuation included', () => {
    const r = check('omo mi', '\u00C0, \u1ECDm\u1ECD mi', { tone: 'lenient', underdot: 'lenient' });
    // "À," is token 0 and is missing from the input.
    expect(r.outcome).toBe('incorrect');
    expect(r.wordsWithDifferences).toEqual([0, 1]);
  });
});

describe('validateAnswer (yo): several accepted answers (FR-019)', () => {
  const accepted = ['\u1ECDm\u1ECD mi', '\u1ECDm\u1ECD t\u00E8mi'];

  it('accepts any of the approved alternatives', () => {
    expect(check('\u1ECDm\u1ECD mi', accepted, STRICT)).toMatchObject({
      outcome: 'correct',
      matched: accepted[0],
    });
    expect(check('\u1ECDm\u1ECD t\u00E8mi', accepted, STRICT)).toMatchObject({
      outcome: 'correct',
      matched: accepted[1],
    });
  });

  it('uses the closest alternative as the correct form in feedback', () => {
    expect(check('omo temi', accepted, LENIENT)).toMatchObject({
      outcome: 'acceptedWithDifferences',
      matched: accepted[1],
    });
    expect(check('omo tem', accepted, LENIENT)).toMatchObject({
      outcome: 'incorrect',
      matched: accepted[1],
    });
  });

  it('prefers an exact match over an accepted-with-differences one', () => {
    expect(check('omo mi', ['\u1ECDm\u1ECD mi', 'omo mi'], LENIENT)).toMatchObject({
      outcome: 'correct',
      matched: 'omo mi',
    });
  });
});

describe('validateAnswer (yo): strictness map', () => {
  it('treats a dimension missing from the map as strict', () => {
    expect(check('omo', '\u1ECDm\u1ECD', { tone: 'lenient' }).outcome).toBe('incorrect');
  });

  it('accepts a declared input equivalence when lenient, and not when strict', () => {
    expect(check('sa', '\u1E63a', LENIENT).outcome).toBe('acceptedWithDifferences');
    expect(check('sa', '\u1E63a', STRICT).outcome).toBe('incorrect');
  });
});

// T159 (2026-12-04): typed-answer variants accepted by the reviewed profile. Typed exercises
// resolve to `ignore` (constitution v3.0.0 Principle III).
describe('validateAnswer (yo): typed variants from the profile review', () => {
  const TYPED: Strictness = { tone: 'ignore', underdot: 'ignore' };

  it('"sh" for "\u1E63" is an underdot difference, accepted in typed answers', () => {
    const r = check('sh\u00E9', '\u1E63\u00E9', TYPED);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(dims(r)).toEqual(['underdot']);
    // With no marks at all, both differences are reported, and the answer is still accepted.
    const plain = check('she', '\u1E63\u00E9', TYPED);
    expect(plain.outcome).toBe('acceptedWithDifferences');
    expect(dims(plain).sort()).toEqual(['tone', 'underdot']);
    expect(check('sh\u00E9', '\u1E63\u00E9', STRICT).outcome).toBe('incorrect');
  });

  it('"sh" never hides a spelling error', () => {
    expect(check('shu', '\u1E63\u00E9', TYPED).outcome).toBe('incorrect');
  });

  it('the vertical line below (U+0329) for the dot is an underdot difference', () => {
    const r = check('o\u0329mo\u0329', '\u1ECDm\u1ECD', TYPED);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(dims(r)).toEqual(['underdot']);
  });

  it('the line below is accepted on a vowel that also carries a tone mark', () => {
    const r = check('o\u0329ko\u0329\u0300', '\u1ECDk\u1ECD\u0300', TYPED);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(dims(r)).toEqual(['underdot']);
  });

  it('the line below is still wrong where marks are strict', () => {
    expect(check('o\u0329mo\u0329', '\u1ECDm\u1ECD', STRICT).outcome).toBe('incorrect');
  });
});

// Decided 2026-12-27: the characters' names are shown plain (Bisi) and spoken marked (Bísí); a
// typed answer may use either form, under any strictness. Every other word keeps its marks.
describe('validateAnswer (yo): proper names in either form', () => {
  const shown = 'Orúkọ mi ni Bisi';
  it('the marked form of a name is the name, even when strict', () => {
    const r = check('Orúkọ mi ni Bísí', shown, STRICT);
    expect(r.outcome).toBe('correct');
    expect(r.differences).toEqual([]);
  });
  it('the plain form is the name when the content still has the marked one', () => {
    expect(check(shown, 'Orúkọ mi ni Bísí', STRICT).outcome).toBe('correct');
  });
  it('a name partly marked, or another word without its marks, is still graded as before', () => {
    expect(check('Orúkọ mi ni Bísi', shown, STRICT).outcome).toBe('incorrect');
    expect(check('Oruko mi ni Bisi', shown, STRICT).outcome).toBe('incorrect');
    expect(check('Oruko mi ni Bisi', shown, LENIENT).outcome).toBe('acceptedWithDifferences');
  });
  it('a different name is wrong', () => {
    expect(check('Orúkọ mi ni Kemi', shown, LENIENT).outcome).toBe('incorrect');
  });
});
