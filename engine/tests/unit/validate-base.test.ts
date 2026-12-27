// T052 (TDD, extended 2026-11-28): typed base-language answers (e.g. typeTranslation targetToBase)
// are graded through the same path with the base language's profile. The `en` profile declares
// no dimensions, so only letters and words count; capitalisation and punctuation are ignored
// (FR-020).
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { validateAnswer, type ValidationResult } from '../../src/index.ts';
import { cloneJson, enProfileJson } from '../helpers/profiles.ts';

const r0 = loadProfile(cloneJson(enProfileJson));
if (!r0.ok) throw new Error(JSON.stringify(r0.error));
const en = r0.value;

function check(input: string, accepted: string[]): ValidationResult {
  const r = validateAnswer({ input, accepted, profile: en, strictness: {} });
  if (!('outcome' in r)) throw new Error(`engine unavailable: ${r.reason}`);
  return r;
}

describe('validateAnswer (base language, en)', () => {
  it('loads as a profile with no dimensions', () => {
    expect(en.dimensions).toEqual([]);
  });

  it('accepts the answer regardless of capitalisation, spacing and punctuation', () => {
    expect(check('  test WORD b ', ['Test word B.'])).toMatchObject({
      outcome: 'correct',
      matched: 'Test word B.',
    });
  });

  it('a wrong or missing word is incorrect and identifies the word', () => {
    expect(check('test word c', ['test word B'])).toMatchObject({
      outcome: 'incorrect',
      differences: [],
      wordsWithDifferences: [2],
    });
    expect(check('test word', ['test word B']).wordsWithDifferences).toEqual([2]);
  });

  it('never returns acceptedWithDifferences, because there is no dimension to be lenient about', () => {
    expect(check('test wrd b', ['test word B']).outcome).toBe('incorrect');
  });

  it('accepts any approved alternative (FR-019)', () => {
    expect(check("it's fine", ['it is fine', "it's fine"]).matched).toBe("it's fine");
  });
});
