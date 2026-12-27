// Exercise components by type (T060, T108, T118; FR-006 to FR-008).
import type { ExerciseType } from '@soro/content-schema';
import type { ComponentType } from 'react';
import { BuildWhatYouHear } from './BuildWhatYouHear.tsx';
import { ChooseTranslation } from './ChooseTranslation.tsx';
import { ChooseWhatYouHear } from './ChooseWhatYouHear.tsx';
import { MatchPairs } from './MatchPairs.tsx';
import { MatchPicture } from './MatchPicture.tsx';
import { SelectMissingWord } from './SelectMissingWord.tsx';
import { DialogueRespond, ListenRepeat, ReadAloud, SpeakTranslation } from './speaking.tsx';
import type { ExerciseProps } from './shared.tsx';
import { TypeMissingWord } from './TypeMissingWord.tsx';
import { TypeTranslation } from './TypeTranslation.tsx';
import { TypeWhatYouHear } from './TypeWhatYouHear.tsx';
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
  typeWhatYouHear: TypeWhatYouHear,
  chooseWhatYouHear: ChooseWhatYouHear,
  buildWhatYouHear: BuildWhatYouHear,
  listenRepeat: ListenRepeat,
  readAloud: ReadAloud,
  speakTranslation: SpeakTranslation,
  dialogueRespond: DialogueRespond,
};
