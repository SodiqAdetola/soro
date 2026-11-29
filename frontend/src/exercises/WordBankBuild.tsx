// Build a sentence from a word bank, in either direction (T060, T222; FR-006; screens.md 2). The
// tiles and answer line are the shared TileBuilder (tiles.tsx).
import { useState } from 'react';
import { ExerciseFrame, ItemText, type ExerciseProps } from './shared.tsx';
import { TileBuilder, tileWords } from './tiles.tsx';

export function WordBankBuild({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
  const [chosen, setChosen] = useState<number[]>([]);
  const tiles = tileWords(exercise, ctx);
  return (
    <ExerciseFrame
      instructionKey="exercises.wordBankBuild.instruction"
      canCheck={chosen.length > 0}
      disabled={disabled}
      onCheck={() => onAnswer({ kind: 'tiles', value: chosen.map((i) => tiles[i]!) })}
    >
      {exercise.promptItemIds.map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} target="targetL" />
      ))}
      <TileBuilder
        exercise={exercise}
        ctx={ctx}
        chosen={chosen}
        onChange={setChosen}
        disabled={disabled}
      />
    </ExerciseFrame>
  );
}
