// Select the missing word (T060; FR-006).
import { useState } from 'react';
import {
  BlankSentence,
  ExerciseFrame,
  ItemText,
  OptionList,
  itemOptions,
  type ExerciseProps,
} from './shared.tsx';

export function SelectMissingWord({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
  const [selected, setSelected] = useState<string>();
  const [sentence, ...rest] = exercise.promptItemIds;
  return (
    <ExerciseFrame
      instructionKey="exercises.selectMissingWord.instruction"
      canCheck={selected !== undefined}
      disabled={disabled}
      onCheck={() => selected && onAnswer({ kind: 'selected', optionItemId: selected })}
    >
      {sentence && <BlankSentence ctx={ctx} itemId={sentence} />}
      {rest.map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} variant="body" />
      ))}
      <OptionList
        options={itemOptions(ctx, exercise.optionItemIds)}
        selected={selected}
        disabled={disabled}
        onSelect={setSelected}
      />
    </ExerciseFrame>
  );
}
