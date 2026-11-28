// Complete a translation by typing the missing word (T060; FR-006). The first prompt item is the
// sentence with "___"; the second, if any, is its translation.
import { useState } from 'react';
import { AnswerField } from './TypeTranslation.tsx';
import {
  BlankSentence,
  ExerciseFrame,
  ItemText,
  profileOf,
  type ExerciseProps,
} from './shared.tsx';

export function TypeMissingWord({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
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
        <ItemText key={id} ctx={ctx} itemId={id} variant="body" />
      ))}
      <AnswerField
        value={value}
        onChange={setValue}
        onSubmit={submit}
        disabled={disabled}
        languageTag={answerIn.screenReaderLang}
        direction={answerIn.direction}
      />
    </ExerciseFrame>
  );
}
