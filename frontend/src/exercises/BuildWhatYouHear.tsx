// Build what you hear from word tiles (T108; FR-007). The prompt is an audio clip, replayable
// without limit at normal and slow speed; the tiles and answer line are the shared TileBuilder.
import { useState } from 'react';
import { AccessibleAlternative, ListenCard } from './listening.tsx';
import { ExerciseFrame, type ExerciseProps } from './shared.tsx';
import { TileBuilder, tileWords } from './tiles.tsx';

export function BuildWhatYouHear(props: ExerciseProps) {
  const { exercise, ctx, disabled, onAnswer, onCantListen } = props;
  const [chosen, setChosen] = useState<number[]>([]);
  const tiles = tileWords(exercise, ctx);
  return (
    <ExerciseFrame
      instructionKey="exercises.buildWhatYouHear.instruction"
      canCheck={chosen.length > 0}
      disabled={disabled}
      onCheck={() => onAnswer({ kind: 'tiles', value: chosen.map((i) => tiles[i]!) })}
      onCantListen={onCantListen}
    >
      <ListenCard {...props} />
      <TileBuilder
        exercise={exercise}
        ctx={ctx}
        chosen={chosen}
        onChange={setChosen}
        disabled={disabled}
      />
      <AccessibleAlternative {...props} />
    </ExerciseFrame>
  );
}
