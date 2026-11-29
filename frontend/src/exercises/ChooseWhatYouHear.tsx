// Choose what you hear (T108; FR-007). The prompt is an audio clip, replayable without limit at
// normal and slow speed; the options are text, with their marks shown, so strictness defaults to
// strict (FR-017).
import { useState } from 'react';
import { AccessibleAlternative, ListenCard } from './listening.tsx';
import { ExerciseFrame, OptionList, itemOptions, type ExerciseProps } from './shared.tsx';

export function ChooseWhatYouHear(props: ExerciseProps) {
  const { exercise, ctx, disabled, onAnswer, onCantListen } = props;
  const [selected, setSelected] = useState<string>();
  return (
    <ExerciseFrame
      instructionKey="exercises.chooseWhatYouHear.instruction"
      canCheck={selected !== undefined}
      disabled={disabled}
      onCheck={() => selected && onAnswer({ kind: 'selected', optionItemId: selected })}
      onCantListen={onCantListen}
    >
      <ListenCard {...props} />
      <OptionList
        options={itemOptions(ctx, exercise.optionItemIds)}
        selected={selected}
        disabled={disabled}
        onSelect={setSelected}
      />
      <AccessibleAlternative {...props} />
    </ExerciseFrame>
  );
}
