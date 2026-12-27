// The saved answer shape (data-model.md "Answer attempt"). Differences are grouped per dimension
// and word, with the character positions. `items` holds one entry per practised learning item
// (FR-073), from the engine's attributeItemOutcomes. Recordings are never stored (FR-026), and
// `input.value` stays inside the attempt state on this device: it is never part of `items`.
import type { Exercise, ExerciseType } from '@soro/content-schema';
import { modalityOf } from '@soro/content-schema';
import type { Difference, ItemOutcome, WordResult } from '@soro/engine';
import { uuidv7 } from '../lib/uuidv7.ts';
import type { InputKind } from '../sync/item-outcomes.ts';
import type { Graded } from './grade.ts';

export type SavedAnswer = {
  attemptId: string;
  exerciseId: string;
  input: { kind: InputKind; value?: string };
  outcome: 'correct' | 'acceptedWithDifferences' | 'incorrect' | 'skipped';
  differences: {
    dimensionId: string;
    wordIndex: number;
    positions: number[];
    expected: string;
    actual: string;
  }[];
  /** Spoken answers only: each expected word, recognised or not, and the share (FR-023). */
  words?: WordResult[];
  recognisedShare?: number;
  items: ItemOutcome[];
};

export function groupDifferences(differences: readonly Difference[]): SavedAnswer['differences'] {
  const out: SavedAnswer['differences'] = [];
  for (const d of differences) {
    const same = out.find(
      (x) => x.dimensionId === d.dimensionId && x.wordIndex === d.position.token,
    );
    if (same) {
      same.positions.push(d.position.char);
      same.expected += d.expected;
      same.actual += d.actual;
    } else {
      out.push({
        dimensionId: d.dimensionId,
        wordIndex: d.position.token,
        positions: [d.position.char],
        expected: d.expected,
        actual: d.actual,
      });
    }
  }
  return out;
}

const TILE_TYPES: readonly ExerciseType[] = ['wordBankBuild', 'buildWhatYouHear'];
const TYPED_TYPES: readonly ExerciseType[] = [
  'typeTranslation',
  'typeMissingWord',
  'typeWhatYouHear',
];

/** How an exercise is answered, for a skipped exercise that has no input. */
export function inputKindOf(type: ExerciseType): InputKind {
  if (modalityOf(type) === 'speaking') return 'spoken';
  if (TILE_TYPES.includes(type)) return 'tiles';
  if (TYPED_TYPES.includes(type)) return 'typed';
  return 'selected';
}

export const answered = (
  exerciseId: string,
  g: Graded,
  items: ItemOutcome[],
  attemptId: string = uuidv7(),
): SavedAnswer => ({
  attemptId,
  exerciseId,
  input: g.input,
  outcome: g.outcome,
  differences: groupDifferences(g.differences),
  ...(g.words ? { words: g.words, recognisedShare: g.recognisedShare ?? 0 } : {}),
  items,
});

export const skipped = (
  exercise: Pick<Exercise, 'exerciseId' | 'type' | 'practises'>,
  attemptId: string = uuidv7(),
): SavedAnswer => ({
  attemptId,
  exerciseId: exercise.exerciseId,
  input: { kind: inputKindOf(exercise.type) },
  outcome: 'skipped',
  differences: [],
  items: exercise.practises.map((learningItemId) => ({
    learningItemId,
    outcome: 'skipped',
    dimensionIds: [],
  })),
});
