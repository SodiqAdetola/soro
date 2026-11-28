// Exercise components by type (T060; FR-006). Listening and speaking types are added by US2
// (T107) and US3 (T117).
import type { ExerciseType } from '@soro/content-schema';
import type { ComponentType } from 'react';
import { ChooseTranslation } from './ChooseTranslation.tsx';
import { MatchPairs } from './MatchPairs.tsx';
import { MatchPicture } from './MatchPicture.tsx';
import { SelectMissingWord } from './SelectMissingWord.tsx';
import type { ExerciseProps } from './shared.tsx';
import { TypeMissingWord } from './TypeMissingWord.tsx';
import { TypeTranslation } from './TypeTranslation.tsx';
import { WordBankBuild } from './WordBankBuild.tsx';

export type { ExerciseProps } from './shared.tsx';

export const EXERCISE_COMPONENTS: Partial<Record<ExerciseType, ComponentType<ExerciseProps>>> = {
  wordBankBuild: WordBankBuild,
  typeTranslation: TypeTranslation,
  typeMissingWord: TypeMissingWord,
  selectMissingWord: SelectMissingWord,
  chooseTranslation: ChooseTranslation,
  matchPicture: MatchPicture,
  matchPairs: MatchPairs,
};
