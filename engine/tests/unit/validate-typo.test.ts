// T192 (TDD): typo tolerance for base-language answers (decided 2026-11-28; constitution
// Principle III "teach strictly, accept leniently"). A profile may declare a small edit-distance
// allowance (`typoTolerance`). It applies only when the profile grades a base-language answer
// (`asBaseLanguage`): in a target language one letter can change the meaning, so a target-language
// profile with the same setting is unaffected. A typo within the allowance gives
// `acceptedWithDifferences` with a `typo` note, and the correct form is shown.
import { describe, expect, it } from 'vitest';
import { loadProfile, type LanguageProfile } from '../../src/profile/index.ts';
import { validateAnswer, type ValidationResult } from '../../src/index.ts';
import { cloneJson, enProfileJson, yoProfileJson, zzProfileJson } from '../helpers/profiles.ts';

function profile(json: unknown, over: Record<string, unknown> = {}): LanguageProfile {
  const r = loadProfile({ ...(cloneJson(json) as object), ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}

function check(
  p: LanguageProfile,
  input: string,
  accepted: string[],
  asBaseLanguage: boolean,
): ValidationResult {
  const r = validateAnswer({ input, accepted, profile: p, strictness: {}, asBaseLanguage });
  if (!('outcome' in r)) throw new Error(`engine unavailable: ${r.reason}`);
  return r;
}

describe('typo tolerance: en as a base language', () => {
  const en = profile(enProfileJson);
  const { maxEdits, minWordLength } = en.typoTolerance!;

  it('the committed allowance is small', () => {
    expect(maxEdits).toBe(1);
    expect(minWordLength).toBeGreaterThanOrEqual(5);
  });

  it.each([
    ['the elephnt is big', 'the elephant is big', 1], // a missing letter
    ['the elephamt is big', 'the elephant is big', 1], // a wrong letter
    ['the elephantt is big', 'the elephant is big', 1], // an extra letter
  ])('accepts %j with a typo note on word %i', (input, authored, word) => {
    const r = check(en, input, [authored], true);
    expect(r).toMatchObject({
      outcome: 'acceptedWithDifferences',
      matched: authored,
      differences: [],
      wordsWithDifferences: [word],
    });
    expect(r.typos).toEqual([{ token: word, expected: 'elephant', actual: input.split(' ')[1] }]);
  });

  it('two edits in one word, or a typo in a short word, is incorrect', () => {
    expect(check(en, 'the elefhnt is big', ['the elephant is big'], true).outcome).toBe(
      'incorrect',
    );
    expect(check(en, 'the dag is big', ['the dog is big'], true).outcome).toBe('incorrect');
  });

  it('one typo in each of two long words is accepted, a missing word is not', () => {
    const r = check(en, 'the elephnt is enormus', ['the elephant is enormous'], true);
    expect(r.outcome).toBe('acceptedWithDifferences');
    expect(r.typos?.map((t) => t.token)).toEqual([1, 3]);
    expect(check(en, 'the elephant is', ['the elephant is enormous'], true).outcome).toBe(
      'incorrect',
    );
  });

  it('an exact answer is still correct, with no typo note, and beats a typo match', () => {
    expect(check(en, 'the elephant is big', ['the elephant is big'], true)).toEqual({
      outcome: 'correct',
      matched: 'the elephant is big',
      differences: [],
      wordsWithDifferences: [],
    });
    expect(check(en, 'house', ['horse', 'house'], true)).toMatchObject({
      outcome: 'correct',
      matched: 'house',
    });
  });

  it('never applies when en is graded as a target language', () => {
    expect(check(en, 'the elephnt is big', ['the elephant is big'], false).outcome).toBe(
      'incorrect',
    );
  });
});

describe('typo tolerance never applies to target-language answers', () => {
  it('a target profile (yo) with the same setting is unaffected', () => {
    const yo = profile(yoProfileJson, { typoTolerance: { maxEdits: 1, minWordLength: 1 } });
    // One letter different: incorrect, as before.
    expect(check(yo, 'ọmọ', ['ọkọ'], false).outcome).toBe('incorrect');
    expect(check(yo, 'ọmọ', ['ọkọ'], false).typos).toBeUndefined();
  });

  it('zz-synthetic: applies as a base language and never as a target language', () => {
    // zz-synthetic segments into characters, so a one-character word with one edit is a typo.
    const zz = profile(zzProfileJson, { typoTolerance: { maxEdits: 1, minWordLength: 1 } });
    expect(check(zz, 'אד', ['אב'], true)).toMatchObject({
      outcome: 'acceptedWithDifferences',
      typos: [{ token: 1, expected: 'ב', actual: 'ד' }],
    });
    expect(check(zz, 'אד', ['אב'], false).outcome).toBe('incorrect');
  });

  it('a profile without an allowance is unchanged as a base language', () => {
    const zz = profile(zzProfileJson);
    expect(check(zz, 'אד', ['אב'], true).outcome).toBe('incorrect');
  });

  it('the profile schema refuses an allowance below one edit or one letter', () => {
    for (const typoTolerance of [
      { maxEdits: 0, minWordLength: 5 },
      { maxEdits: 1, minWordLength: 0 },
      { maxEdits: 1 },
    ]) {
      expect(loadProfile({ ...(cloneJson(zzProfileJson) as object), typoTolerance }).ok).toBe(
        false,
      );
    }
  });
});
