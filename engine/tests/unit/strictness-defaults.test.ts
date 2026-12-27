// T054 (TDD): strictness resolution (data-model.md `Exercise.strictness`; spec FR-017).
// Typed exercise types always resolve to `ignore`, whatever the author or lesson sets
// (constitution v3.0.0 Principle III, 2026-12-04: typed answers never require marks). Where the
// marks are shown (tiles, choice, matching) an author-set value wins, per dimension, then the
// lesson default, then `strict`. The result covers every dimension the profile declares, so
// nothing here names a dimension.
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
  it.each(TYPED)('%s resolves to ignore for every declared dimension', (type) => {
    expect(resolveStrictness({ exercise: exercise(type), profile: yo })).toEqual({
      tone: 'ignore',
      underdot: 'ignore',
    });
    expect(resolveStrictness({ exercise: exercise(type), profile: zz })).toEqual({
      quantity: 'ignore',
      glow: 'ignore',
    });
  });

  it.each(TYPED)('%s ignores any author or lesson setting', (type) => {
    expect(
      resolveStrictness({
        exercise: exercise(type, { tone: 'strict' }),
        lessonDefault: { underdot: 'strict' },
        profile: yo,
      }),
    ).toEqual({ tone: 'ignore', underdot: 'ignore' });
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

  it('an author-set value overrides the default where marks are shown, per dimension', () => {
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
        exercise: exercise('wordBankBuild', { underdot: 'lenient' }),
        lessonDefault: { tone: 'ignore', underdot: 'ignore' },
        profile: yo,
      }),
    ).toEqual({ tone: 'ignore', underdot: 'lenient' });
  });

  it('ignores author-set keys the profile does not declare', () => {
    expect(
      resolveStrictness({ exercise: exercise('wordBankBuild', { glow: 'lenient' }), profile: yo }),
    ).toEqual({ tone: 'strict', underdot: 'strict' });
  });

  it('a profile with no dimensions resolves to an empty map', () => {
    const none = { ...yo, dimensions: [] };
    expect(resolveStrictness({ exercise: exercise('typeTranslation'), profile: none })).toEqual({});
  });
});
