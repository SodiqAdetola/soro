// Answer validation (contracts/engine-api.md "Answer validation and classification"; FR-014 to
// FR-021). Gated by the start-up self-check: on a faulty platform it returns ENGINE_UNAVAILABLE
// and never a grade.
import type { LanguageProfile, StrictnessLevel } from '@soro/content-schema';
import {
  analyzer,
  compareWords,
  wordsOf,
  type Analyzer,
  type Difference,
  type DimensionId,
  type Word,
} from '../classify/index.ts';
import { gateValidation } from '../normalize/self-check.ts';

export type { StrictnessLevel };
/** Strictness per dimension ID. A dimension the map leaves out is treated as `strict`. */
export type Strictness = Readonly<Record<DimensionId, StrictnessLevel>>;
export type Outcome = 'correct' | 'acceptedWithDifferences' | 'incorrect';

export type ValidationResult = {
  outcome: Outcome;
  /** The accepted answer used for feedback (the correct form), exactly as authored. */
  matched: string;
  /** One entry per dimension per position, in word then character order. */
  differences: Difference[];
  /** Indexes of the affected words in `matched`, as the profile segments it (FR-016). */
  wordsWithDifferences: number[];
};

export type ValidateArgs = {
  input: string;
  /** The approved alternatives; at least one (FR-019). */
  accepted: readonly string[];
  profile: LanguageProfile;
  strictness: Strictness;
  /** Default true (FR-020). */
  ignoreCaseAndPunctuation?: boolean;
};

const RANK: Record<Outcome, number> = { correct: 0, acceptedWithDifferences: 1, incorrect: 2 };

function isAccepted(d: Difference, strictness: Strictness): boolean {
  const level = strictness[d.dimensionId] ?? 'strict';
  if (level === 'ignore') return true;
  return level === 'lenient' && d.kind === 'missing';
}

type Scored = ValidationResult & { cost: number };

/** Aligns input words with expected words: pairing two words costs less than leaving one out,
 * so a misspelt word is reported as that word rather than as one missing and one extra. */
function grade(
  inputWords: Word[],
  expectedWords: Word[],
  a: Analyzer,
  strictness: Strictness,
  matched: string,
): Scored {
  const n = inputWords.length;
  const m = expectedWords.length;
  type Cell = { cost: number; next?: [number, number]; pair?: ReturnType<typeof compareWords> };
  const best: Cell[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => ({ cost: Infinity })),
  );
  best[n]![m] = { cost: 0 };
  for (let i = n; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      if (i === n && j === m) continue;
      const cell = best[i]![j]!;
      if (i < n && j < m) {
        const c = compareWords(inputWords[i]!, expectedWords[j]!, a);
        const len = Math.max(inputWords[i]!.clusters.length, expectedWords[j]!.clusters.length);
        const cost = c.letters === 0 ? c.cost : 0.5 + 0.5 * Math.min(1, c.letters / len);
        const total = cost + best[i + 1]![j + 1]!.cost;
        if (total < cell.cost) Object.assign(cell, { cost: total, next: [i + 1, j + 1], pair: c });
      }
      if (j < m && 1 + best[i]![j + 1]!.cost < cell.cost) {
        Object.assign(cell, { cost: 1 + best[i]![j + 1]!.cost, next: [i, j + 1], pair: undefined });
      }
      if (i < n && 1 + best[i + 1]![j]!.cost < cell.cost) {
        Object.assign(cell, { cost: 1 + best[i + 1]![j]!.cost, next: [i + 1, j], pair: undefined });
      }
    }
  }

  const differences: Difference[] = [];
  const words = new Set<number>();
  let letterErrors = 0;
  const letter = (token: number, char: number, expected: string, actual: string) => {
    letterErrors++;
    words.add(token);
    if (a.letterDimension !== undefined) {
      differences.push({
        dimensionId: a.letterDimension,
        kind: 'letter',
        position: { token, char },
        expected,
        actual,
      });
    }
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    const cell = best[i]![j]!;
    const [ni, nj] = cell.next!;
    if (cell.pair) {
      const x = expectedWords[j]!;
      if (cell.pair.letters > 0) {
        letter(x.index, cell.pair.firstLetterChar, x.text, inputWords[i]!.text);
      } else {
        cell.pair.marks.forEach((d, k) => {
          differences.push({ ...d, position: { token: x.index, char: cell.pair!.markChars[k]! } });
          words.add(x.index);
        });
      }
    } else if (nj > j) {
      letter(expectedWords[j]!.index, 0, expectedWords[j]!.text, '');
    } else {
      // An extra input word: report it against the expected word it comes before (or the last).
      const at = expectedWords[Math.min(j, m - 1)]?.index ?? 0;
      letter(at, 0, '', inputWords[i]!.text);
    }
    i = ni;
    j = nj;
  }

  const outcome: Outcome =
    letterErrors > 0 || !differences.every((d) => isAccepted(d, strictness))
      ? 'incorrect'
      : differences.length > 0
        ? 'acceptedWithDifferences'
        : 'correct';
  return {
    outcome,
    matched,
    differences,
    wordsWithDifferences: [...words].sort((p, q) => p - q),
    cost: best[0]![0]!.cost,
  };
}

function validate(args: ValidateArgs): ValidationResult {
  if (args.accepted.length === 0)
    throw new RangeError('validateAnswer: accepted must not be empty');
  const a = analyzer(args.profile, args.ignoreCaseAndPunctuation ?? true);
  const inputWords = wordsOf(args.input, a);
  let chosen: Scored | undefined;
  for (const accepted of args.accepted) {
    const r = grade(inputWords, wordsOf(accepted, a), a, args.strictness, accepted);
    if (
      !chosen ||
      RANK[r.outcome] < RANK[chosen.outcome] ||
      (RANK[r.outcome] === RANK[chosen.outcome] && r.cost < chosen.cost)
    ) {
      chosen = r;
    }
  }
  const { cost: _cost, ...result } = chosen!;
  return result;
}

/** Classifies a typed (or tiled, or selected) answer against the approved alternatives. */
export const validateAnswer = gateValidation(validate);
