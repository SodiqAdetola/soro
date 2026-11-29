// T192: the typo allowance applies only to typed base-language answers. gradeExercise tells the
// engine when the answer's profile is the base language's (decided 2026-11-28).
import type { ContentItem, Exercise } from '@soro/content-schema';
import { gradeExercise, type GradeContext } from '../../src/lesson/grade.ts';
import { profile } from '../helpers/profiles.ts';

const item = (itemId: string, languageCode: string, text: string) =>
  ({ itemId, version: 1, languageCode, kind: 'text', text }) as unknown as ContentItem;

const ctx = (base = profile('en')): GradeContext => ({
  items: new Map([
    ['en.a', item('en.a', 'en', 'the elephant')],
    ['yo.a', item('yo.a', 'yo', 'ọmọ')],
  ]),
  target: profile('yo'),
  base,
});

const typed = (acceptedItemId: string, text: string, direction: 'targetToBase' | 'baseToTarget') =>
  ({
    exerciseId: 'e1',
    type: 'typeTranslation',
    direction,
    modality: 'readWrite',
    promptItemIds: [],
    optionItemIds: [],
    accepted: [{ text, itemId: acceptedItemId }],
    dependsOnItemIds: [],
    practises: [],
    introduces: [],
  }) as unknown as Exercise;

describe('gradeExercise and typo tolerance', () => {
  it('accepts a typo in a typed base-language answer', () => {
    const r = gradeExercise(
      typed('en.a', 'the elephant', 'targetToBase'),
      { kind: 'typed', value: 'the elephnt' },
      ctx(),
    );
    expect(r).toMatchObject({
      outcome: 'acceptedWithDifferences',
      typos: [{ token: 1, expected: 'elephant' }],
    });
  });

  it('never in a target-language answer, even if its profile declares an allowance', () => {
    const yo = { ...profile('yo'), typoTolerance: { maxEdits: 1, minWordLength: 1 } };
    const c = { ...ctx(), target: yo };
    const r = gradeExercise(
      typed('yo.a', 'ọmọ', 'baseToTarget'),
      { kind: 'typed', value: 'ọkọ' },
      c,
    );
    expect(r).toMatchObject({ outcome: 'incorrect' });
    expect((r as { typos?: unknown }).typos).toBeUndefined();
  });
});
