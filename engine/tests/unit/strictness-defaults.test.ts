// T054 (TDD): strictness resolution (data-model.md `Exercise.strictness`; spec FR-017).
// An author-set value wins, per dimension. Otherwise typed exercise types default to lenient at
// every stage, and types that show the marks (tiles, choice, matching) default to strict. The
// defaults cover every dimension the profile declares, so nothing here names a dimension.
import { describe, expect, it } from 'vitest';
import type { Exercise, ExerciseType } from '@soro/content-schema';
import { loadProfile } from '../../src/profile/index.ts';
import { resolveStrictness } from '../../src/index.ts';
import { cloneJson, yoProfileJson, zzProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const yo = load(cloneJson(yoProfileJson));
const zz = load(cloneJson(zzProfileJson));

const exercise = (type: ExerciseType, strictness?: Exercise['strictness']): Exercise => ({
  exerciseId: 'e1',
  type,
  modality: 'readWrite',
  promptItemIds: [],
  optionItemIds: [],
  accepted: [{ text: 'x', itemId: 'i1' }],
  dependsOnItemIds: ['i1'],
  practises: [],
  introduces: [],
  ...(strictness ? { strictness } : {}),
});

const TYPED: ExerciseType[] = ['typeTranslation', 'typeMissingWord', 'typeWhatYouHear'];
const SHOWN: ExerciseType[] = [
  'wordBankBuild',
  'selectMissingWord',
  'chooseTranslation',
  'matchPicture',
  'matchPairs',
  'chooseWhatYouHear',
  'buildWhatYouHear',
];

describe('resolveStrictness', () => {
  it.each(TYPED)('%s defaults to lenient for every declared dimension', (type) => {
    expect(resolveStrictness({ exercise: exercise(type), profile: yo })).toEqual({
      tone: 'lenient',
      underdot: 'lenient',
    });
    expect(resolveStrictness({ exercise: exercise(type), profile: zz })).toEqual({
      quantity: 'lenient',
      glow: 'lenient',
    });
  });

  it.each(SHOWN)('%s (marks shown) defaults to strict for every declared dimension', (type) => {
    expect(resolveStrictness({ exercise: exercise(type), profile: yo })).toEqual({
      tone: 'strict',
      underdot: 'strict',
    });
  });

  it('the default does not depend on the unit stage', () => {
    // Strictness takes no stage input at all; the same exercise resolves the same way anywhere.
    const e = exercise('typeTranslation');
    expect(resolveStrictness({ exercise: e, profile: yo })).toEqual(
      resolveStrictness({ exercise: e, profile: yo }),
    );
  });

  it('an author-set value overrides the default, per dimension', () => {
    expect(
      resolveStrictness({ exercise: exercise('typeTranslation', { tone: 'strict' }), profile: yo }),
    ).toEqual({ tone: 'strict', underdot: 'lenient' });
    expect(
      resolveStrictness({
        exercise: exercise('chooseTranslation', { underdot: 'ignore' }),
        profile: yo,
      }),
    ).toEqual({ tone: 'strict', underdot: 'ignore' });
  });

  it("a lesson's defaultStrictness applies under the exercise's own value", () => {
    expect(
      resolveStrictness({
        exercise: exercise('typeTranslation', { underdot: 'strict' }),
        lessonDefault: { tone: 'ignore', underdot: 'ignore' },
        profile: yo,
      }),
    ).toEqual({ tone: 'ignore', underdot: 'strict' });
  });

  it('ignores author-set keys the profile does not declare', () => {
    expect(
      resolveStrictness({ exercise: exercise('typeTranslation', { glow: 'strict' }), profile: yo }),
    ).toEqual({ tone: 'lenient', underdot: 'lenient' });
  });

  it('a profile with no dimensions resolves to an empty map', () => {
    const none = { ...yo, dimensions: [] };
    expect(resolveStrictness({ exercise: exercise('typeTranslation'), profile: none })).toEqual({});
  });
});
