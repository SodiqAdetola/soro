// T191 (TDD): base-language spelling variants (decided 2026-11-28). A profile may declare groups
// of interchangeable spellings of one word (`spellingVariants`, data in the language's bundle).
// The engine applies whatever groups the profile declares, with no language literals: a variant
// is `correct`, and feedback shows the accepted answer as authored. Runs against the committed
// `en` profile and against `zz-synthetic` with a synthetic variant list.
import { describe, expect, it } from 'vitest';
import { loadProfile, type LanguageProfile } from '../../src/profile/index.ts';
import { validateAnswer, type ValidationResult } from '../../src/index.ts';
import { cloneJson, enProfileJson, zzProfileJson } from '../helpers/profiles.ts';

function profile(json: unknown, over: Record<string, unknown> = {}): LanguageProfile {
  const r = loadProfile({ ...(cloneJson(json) as object), ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}

function check(
  p: LanguageProfile,
  input: string,
  accepted: string[],
  asBaseLanguage = true,
): ValidationResult {
  const r = validateAnswer({ input, accepted, profile: p, strictness: {}, asBaseLanguage });
  if (!('outcome' in r)) throw new Error(`engine unavailable: ${r.reason}`);
  return r;
}

describe('spelling variants: en (the committed list)', () => {
  const en = profile(enProfileJson);

  it('declares British and American spellings as data', () => {
    const groups = en.spellingVariants ?? [];
    expect(groups.length).toBeGreaterThan(0);
    const together = (x: string, y: string) => groups.some((g) => g.includes(x) && g.includes(y));
    expect(together('colour', 'color')).toBe(true);
    expect(together('organise', 'organize')).toBe(true);
  });

  it.each([
    ['my favorite color', 'my favourite colour'],
    ['my favourite colour', 'my favorite color'],
    ['We Organize It.', 'we organise it'],
  ])('accepts %j for %j as correct, showing the answer as authored', (input, authored) => {
    expect(check(en, input, [authored])).toEqual({
      outcome: 'correct',
      matched: authored,
      differences: [],
      wordsWithDifferences: [],
    });
  });

  it('a variant of a different word is still wrong', () => {
    expect(check(en, 'my favourite color', ['my favourite flavour']).outcome).toBe('incorrect');
  });

  it('applies to target-language grading too: variants are part of the language', () => {
    expect(check(en, 'color', ['colour'], false).outcome).toBe('correct');
  });
});

describe('spelling variants: zz-synthetic (a synthetic list)', () => {
  // zz-synthetic segments into characters, so its "words" are single characters.
  const zz = profile(zzProfileJson, { spellingVariants: [['א', 'ב']] });

  it('a declared variant is correct, in either direction', () => {
    expect(check(zz, 'בג', ['אג']).outcome).toBe('correct');
    expect(check(zz, 'אג', ['בג']).outcome).toBe('correct');
  });

  it('anything else is not', () => {
    expect(check(zz, 'דג', ['אג']).outcome).toBe('incorrect');
  });

  it('without a list nothing changes', () => {
    const plain = profile(zzProfileJson);
    expect(check(plain, 'בג', ['אג']).outcome).toBe('incorrect');
  });

  it('the profile schema refuses a group of one, a repeated word, or a word in two groups', () => {
    for (const spellingVariants of [
      [['א']],
      [['א', 'א']],
      [
        ['א', 'ב'],
        ['ב', 'ג'],
      ],
      [['a b', 'c']],
    ]) {
      expect(loadProfile({ ...(cloneJson(zzProfileJson) as object), spellingVariants }).ok).toBe(
        false,
      );
    }
  });
});
