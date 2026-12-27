// Type what you hear (T108; FR-007). The prompt is an audio clip, replayable without limit at
// normal and slow speed. The typed answer is graded like any typed answer: lenient by default
// (FR-017), per dimension, with the answer language's profile.
import { useState } from 'react';
import { useT } from '../i18n/index.ts';
import { AnswerField } from '../ui/AnswerField.tsx';
import { AccessibleAlternative, ListenCard } from './listening.tsx';
import { SpeakInstead } from './speaking.tsx';
import { ExerciseFrame, profileOf, type ExerciseProps } from './shared.tsx';

export function TypeWhatYouHear(props: ExerciseProps) {
  const { exercise, ctx, disabled, onAnswer, onCantListen } = props;
  const t = useT();
  const [value, setValue] = useState('');
  const answerIn = profileOf(ctx, exercise.accepted[0]!.itemId);
  const submit = () => value.trim() && onAnswer({ kind: 'typed', value });
  return (
    <ExerciseFrame
      instructionKey="exercises.typeWhatYouHear.instruction"
      canCheck={value.trim().length > 0}
      disabled={disabled}
      onCheck={submit}
      onCantListen={onCantListen}
    >
      <ListenCard {...props} />
      <AnswerField
        value={value}
        onChange={setValue}
        onSubmit={submit}
        disabled={disabled}
        languageTag={answerIn.screenReaderLang}
        direction={answerIn.direction}
        accessibilityLabel={t('exercises.answerInput')}
      />
      <SpeakInstead {...props} />
      <AccessibleAlternative {...props} />
    </ExerciseFrame>
  );
}
