// T053 (TDD): validateAnswer against the synthetic test language (constitution Principles I, II
// and VII). zz-synthetic differs from Yoruba on every axis: Hebrew script, RTL, no word spaces
// (`segmentation: none`, so every character cluster is a token), and two invented dimensions:
// `quantity` (kind `length`, U+05B8, unmarked value "short") and `glow` (kind `custom`, U+05BC on
// three letters, with typed-letter equivalences). It has no `letter` dimension.
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { validateAnswer, type Strictness, type ValidationResult } from '../../src/index.ts';
import { cloneJson, zzProfileJson } from '../helpers/profiles.ts';

const r0 = loadProfile(cloneJson(zzProfileJson));
if (!r0.ok) throw new Error(JSON.stringify(r0.error));
const zz = r0.value;

const ALEF = '\u05D0';
const BET = '\u05D1';
const GIMEL = '\u05D2';
const QAMATS = '\u05B8'; // quantity
const DAGESH = '\u05BC'; // glow

const LENIENT: Strictness = { quantity: 'lenient', glow: 'lenient' };
const STRICT: Strictness = { quantity: 'strict', glow: 'strict' };

function check(input: string, accepted: string, strictness: Strictness): ValidationResult {
  const r = validateAnswer({ input, accepted: [accepted], profile: zz, strictness });
  if (!('outcome' in r)) throw new Error(`engine unavailable: ${r.reason}`);
  return r;
}

describe('validateAnswer (zz-synthetic)', () => {
  it('an exact answer is correct', () => {
    expect(check(ALEF + QAMATS + BET + DAGESH, ALEF + QAMATS + BET + DAGESH, STRICT).outcome).toBe(
      'correct',
    );
  });

  it('a missing `length` mark is accepted when lenient and reported under that dimension', () => {
    const r = check(ALEF + BET, ALEF + QAMATS + BET, LENIENT);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(r.differences).toEqual([
      {
        dimensionId: 'quantity',
        kind: 'missing',
        position: { token: 0, char: 0 },
        expected: ALEF + QAMATS,
        actual: ALEF,
      },
    ]);
    expect(r.wordsWithDifferences).toEqual([0]);
  });

  it('a missing `length` mark is incorrect when strict', () => {
    expect(check(ALEF + BET, ALEF + QAMATS + BET, STRICT).outcome).toBe('incorrect');
  });

  it('an added mark where the unmarked value is expected is `wrong`, an error even when lenient', () => {
    const r = check(ALEF + QAMATS + BET, ALEF + BET, LENIENT);
    expect(r.outcome).toBe('incorrect');
    expect(r.differences).toEqual([
      expect.objectContaining({
        dimensionId: 'quantity',
        kind: 'wrong',
        position: { token: 0, char: 0 },
      }),
    ]);
  });

  it('a `custom` dimension equivalence (typed bet for bet+dagesh) is accepted when lenient', () => {
    const r = check(ALEF + BET, ALEF + BET + DAGESH, LENIENT);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(r.differences).toEqual([
      expect.objectContaining({
        dimensionId: 'glow',
        kind: 'missing',
        position: { token: 1, char: 0 },
      }),
    ]);
  });

  it('`ignore` accepts any difference in that dimension', () => {
    const r = check(ALEF + QAMATS + BET, ALEF + BET, { quantity: 'ignore', glow: 'strict' });
    expect(r.outcome).toBe('acceptedWithDifferences');
  });

  it('uses the profile segmentation for word indexes, never spaces', () => {
    const r = check(ALEF + BET + GIMEL, ALEF + BET + GIMEL + QAMATS, LENIENT);
    expect(r.wordsWithDifferences).toEqual([2]);
    // Spaces typed between characters do not change anything under `none` segmentation.
    expect(check(`${ALEF} ${BET}`, ALEF + BET, STRICT).outcome).toBe('correct');
  });

  it('a different letter is incorrect; with no letter dimension it is listed by word only', () => {
    const r = check(ALEF + GIMEL, ALEF + BET, LENIENT);
    expect(r.outcome).toBe('incorrect');
    expect(r.differences).toEqual([]);
    expect(r.wordsWithDifferences).toEqual([1]);
  });

  it('reports only the dimensions zz-synthetic declares', () => {
    const r = check(ALEF + BET, ALEF + QAMATS + BET + DAGESH, LENIENT);
    expect(new Set(r.differences.map((d) => d.dimensionId))).toEqual(new Set(['quantity', 'glow']));
  });

  it('an undeclared mark is part of the letter, so a different one is a letter difference', () => {
    const HIRIQ = '\u05B4';
    expect(check(ALEF + HIRIQ, ALEF, LENIENT).outcome).toBe('incorrect');
  });
});
