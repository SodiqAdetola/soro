// Choose the correct translation (T060; FR-006). Marks are shown, so strictness defaults to
// strict (FR-017).
import { useState } from 'react';
import { ExerciseFrame, ItemText, OptionList, itemOptions, type ExerciseProps } from './shared.tsx';

export function ChooseTranslation({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
  const [selected, setSelected] = useState<string>();
  return (
    <ExerciseFrame
      instructionKey="exercises.chooseTranslation.instruction"
      canCheck={selected !== undefined}
      disabled={disabled}
      onCheck={() => selected && onAnswer({ kind: 'selected', optionItemId: selected })}
    >
      {exercise.promptItemIds.map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} />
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
