// Complete a translation by typing the missing word (T060; FR-006). The first prompt item is the
// sentence with "___"; the second, if any, is its translation.
import { useState } from 'react';
import { useT } from '../i18n/index.ts';
import { AnswerField } from '../ui/AnswerField.tsx';
import { SpeakInstead } from './speaking.tsx';
import {
  BlankSentence,
  ExerciseFrame,
  ItemText,
  profileOf,
  type ExerciseProps,
} from './shared.tsx';

export function TypeMissingWord(props: ExerciseProps) {
  const { exercise, ctx, disabled, onAnswer } = props;
  const t = useT();
  const [value, setValue] = useState('');
  const [sentence, ...rest] = exercise.promptItemIds;
  const answerIn = profileOf(ctx, exercise.accepted[0]!.itemId);
  const submit = () => value.trim() && onAnswer({ kind: 'typed', value });
  return (
    <ExerciseFrame
      instructionKey="exercises.typeMissingWord.instruction"
      canCheck={value.trim().length > 0}
      disabled={disabled}
      onCheck={submit}
    >
      {sentence && <BlankSentence ctx={ctx} itemId={sentence} />}
      {rest.map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} small />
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
