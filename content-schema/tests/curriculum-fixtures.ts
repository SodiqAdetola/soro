// A small conforming course for checkCurriculum tests, built for any item-ID prefix so the same
// cases run over a Yoruba-shaped fixture and over `zz-synthetic` data (FR-051). checkCurriculum
// reads no item text, language code or profile, so only the IDs differ.
import type { CurriculumBuildInput, CurriculumInput } from '../src/curriculum.ts';
import { spineFixture } from './spine-fixtures.ts';

type Ex = CurriculumInput['exercises'][number];

export function conformingCourse(prefix: string): CurriculumInput & Required<CurriculumBuildInput> {
  const li = (n: string) => `${prefix}.li.${n}`;
  const ex = (
    id: string,
    type: Ex['type'],
    practises: string[],
    introduces: string[] = [],
  ): Ex => ({
    exerciseId: id,
    type,
    modality: type === 'chooseWhatYouHear' ? 'listening' : 'readWrite',
    practises,
    introduces,
  });
  return {
    // The spine is language-neutral: the same for both prefixes.
    spine: spineFixture('cx'),
    // Each word is used in a sentence of the unit that introduces it (FR-089).
    sentences: [
      { sentenceId: 's2', unitId: 'u2', learningItemIds: [li('c'), li('a')] },
      { sentenceId: 's3', unitId: 'u3', learningItemIds: [li('g'), li('c')] },
    ],
    course: {
      spineId: 'cx-spine',
      sections: [
        {
          sectionId: 's1',
          order: 1,
          cefrLevel: 'A1',
          units: [
            {
              unitId: 'u1',
              order: 1,
              spineUnitId: 'cx.u1',
              tipIds: ['tip1'],
              recycledItemIds: [],
              lessons: ['l1'],
            },
            {
              unitId: 'u2',
              order: 2,
              spineUnitId: 'cx.u2',
              tipIds: [],
              recycledItemIds: [li('a')],
              lessons: ['l2'],
            },
          ],
        },
        {
          sectionId: 's2',
          order: 2,
          cefrLevel: 'A2',
          units: [
            {
              unitId: 'u3',
              order: 1,
              spineUnitId: 'cx.u3',
              tipIds: [],
              recycledItemIds: [li('c')],
              lessons: ['l3'],
            },
          ],
        },
      ],
    },
    lessons: [
      { lessonId: 'l1', unitId: 'u1', exerciseIds: ['l1.e1', 'l1.e2', 'l1.e3', 'l1.e4'] },
      { lessonId: 'l2', unitId: 'u2', exerciseIds: ['l2.e1', 'l2.e2', 'l2.e3'] },
      { lessonId: 'l3', unitId: 'u3', exerciseIds: ['l3.e1', 'l3.e2'] },
    ],
    exercises: [
      ex('l1.e1', 'chooseTranslation', [li('a')], [li('a')]),
      ex('l1.e2', 'matchPairs', [li('a'), li('b')], [li('b')]),
      ex('l1.e3', 'typeTranslation', [li('a')]),
      ex('l1.e4', 'wordBankBuild', [li('a'), li('b')]),
      // u2 introduces c, which needs a (from u1).
      ex('l2.e1', 'selectMissingWord', [li('c')], [li('c')]),
      ex('l2.e2', 'typeMissingWord', [li('c'), li('a')]),
      // A speaking exercise with a replacement, checked at the speaking exercise's position.
      {
        ...ex('l2.e3', 'readAloud', [li('c')]),
        modality: 'speaking',
        replacementExerciseId: 'l2.r3',
      },
      ex('l2.r3', 'typeTranslation', [li('c')]),
      // u3 (A2) introduces a word with prerequisites in u1 and u2, then uses it in sentence s3.
      ex('l3.e1', 'matchPicture', [li('g')], [li('g')]),
      { ...ex('l3.e2', 'chooseWhatYouHear', [li('g'), li('c')]), generated: { sentenceId: 's3' } },
    ],
    learningItems: [
      { learningItemId: li('a'), kind: 'phrase', unitId: 'u1', prerequisites: [] },
      { learningItemId: li('b'), kind: 'phrase', unitId: 'u1', prerequisites: [li('a')] },
      { learningItemId: li('c'), kind: 'phrase', unitId: 'u2', prerequisites: [li('a')] },
      { learningItemId: li('g'), kind: 'word', unitId: 'u3', prerequisites: [li('b'), li('c')] },
    ],
    tips: [
      {
        tipId: 'tip1',
        unitId: 'u1',
        blocks: [{ kind: 'explanation', itemId: `${prefix}.tip.b1` }],
        explainsLearningItemIds: [li('a')],
      },
    ],
  };
}

export const clone = <T>(v: T): T => structuredClone(v);
