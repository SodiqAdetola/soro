// The saved answer shape (data-model.md "Answer attempt"). Differences are grouped per dimension
// and word, with the character positions. Recordings are never stored (FR-026).
import type { Difference } from '@soro/engine';
import type { Graded } from './grade.ts';

export type SavedAnswer = {
  exerciseId: string;
  input: { kind: 'typed' | 'tiles' | 'selected' | 'spoken'; value?: string };
  outcome: 'correct' | 'acceptedWithDifferences' | 'incorrect' | 'skipped';
  differences: {
    dimensionId: string;
    wordIndex: number;
    positions: number[];
    expected: string;
    actual: string;
  }[];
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

export const answered = (exerciseId: string, g: Graded): SavedAnswer => ({
  exerciseId,
  input: g.input,
  outcome: g.outcome,
  differences: groupDifferences(g.differences),
});

export const skipped = (exerciseId: string): SavedAnswer => ({
  exerciseId,
  input: { kind: 'selected' },
  outcome: 'skipped',
  differences: [],
});
