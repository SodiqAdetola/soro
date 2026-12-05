// T253: the generator with the synthetic language (Principle II): right-to-left, no word
// segmentation, its own marks. Nothing in the generator may assume spaces or a script.
import { exerciseSchema } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { generateExercises } from '../../src/generate/index.ts';
import { loadProfile } from '../../src/profile/index.ts';
import { generateInput } from '../helpers/generate.ts';
import { cloneJson, enProfileJson, zzProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

describe('generateExercises (zz-synthetic)', () => {
  const zz = load(cloneJson(zzProfileJson));
  const words = ['אָ', 'בּ', 'ג', 'דָ', 'ה', 'וּ'];
  const { args } = generateInput({ profile: zz, words, join: '' }, load(cloneJson(enProfileJson)));

  it('is right-to-left with no segmentation, and generates valid exercises', () => {
    expect(zz.direction).toBe('rtl');
    expect(zz.segmentation).toBe('none');
    const r = generateExercises(args);
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    for (const e of r.value) expect(exerciseSchema.safeParse(e).success).toBe(true);
    // s1 has three tiles joined with nothing; its word bank is still made.
    expect(
      r.value.some(
        (e) => e.generated!.templateId === 'wordBankToTarget' && e.generated!.sentenceId === 's1',
      ),
    ).toBe(true);
  });
});
