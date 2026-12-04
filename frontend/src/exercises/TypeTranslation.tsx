// Type a translation, in either direction (T060, T222; FR-006). Typed answers never require marks
// (FR-017: typed exercises ignore mark differences), graded with the answer language's profile.
import { useState } from 'react';
import { useT } from '../i18n/index.ts';
import { AnswerField } from '../ui/AnswerField.tsx';
import { SpeakInstead } from './speaking.tsx';
import { ExerciseFrame, ItemText, profileOf, type ExerciseProps } from './shared.tsx';

export function TypeTranslation(props: ExerciseProps) {
  const { exercise, ctx, disabled, onAnswer } = props;
  const t = useT();
  const [value, setValue] = useState('');
  const answerIn = profileOf(ctx, exercise.accepted[0]!.itemId);
  const submit = () => value.trim() && onAnswer({ kind: 'typed', value });
  return (
    <ExerciseFrame
      instructionKey="exercises.typeTranslation.instruction"
      canCheck={value.trim().length > 0}
      disabled={disabled}
      onCheck={submit}
    >
      {exercise.promptItemIds.map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} />
      ))}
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
    </ExerciseFrame>
  );
}
