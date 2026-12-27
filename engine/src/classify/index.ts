// Difference classification (contracts/engine-api.md "Answer validation and classification";
// FR-014 to FR-020; constitution Principles I and II).
//
// Everything here is driven by the profile. A word (a token, as the profile segments it) is split
// into clusters: one base character with the combining marks that follow it, in NFD. Each
// combining mark that a profile dimension declares is set aside under that dimension; every other
// character, including undeclared marks, is part of the cluster's letter. Two clusters with the
// same letter can then differ only in declared marks, and each such difference is reported under
// its own dimension. Anything else is a letter (spelling) difference, which is never accepted.
//
// Declared input equivalences (for example a typed "o" for a canonical "ọ") are matched as a unit
// and reported as a `missing` difference in their dimension, so `lenient` accepts them.
import type { LanguageProfile } from '@soro/content-schema';
import { normalize } from '../normalize/index.ts';
import { tokenize } from '../tokenize/index.ts';

export type DimensionId = string;
export type DifferenceKind = 'missing' | 'wrong' | 'extra' | 'letter';

export type Difference = {
  dimensionId: DimensionId;
  kind: DifferenceKind;
  /** token = word index, as segmented by the profile, in the matched answer; char = cluster
   * index (a base character with its marks) within that word. */
  position: { token: number; char: number };
  expected: string;
  actual: string;
};

type Cluster = {
  /** Position within the word, counting every cluster (punctuation included). */
  index: number;
  /** NFC, exactly as written. */
  text: string;
  /** The letter used for comparison: base plus undeclared marks, NFC, lowercased if asked. */
  key: string;
  /** Declared marks by dimension ID, in canonical (NFD) order. */
  marks: ReadonlyMap<DimensionId, string>;
};

export type Word = { index: number; text: string; clusters: Cluster[] };

type Equivalence = { typed: Cluster[]; canonical: Cluster[]; dimensionId: DimensionId };

export type Analyzer = {
  profile: LanguageProfile;
  ignoreCaseAndPunctuation: boolean;
  markDimension: ReadonlyMap<string, DimensionId>;
  /** The first dimension of kind `letter`, under which spelling differences are reported. */
  letterDimension: DimensionId | undefined;
  unmarked: ReadonlySet<DimensionId>;
  dimensionOrder: readonly DimensionId[];
  equivalences: readonly Equivalence[];
  /** Spelling-variant group by word key (`spellingVariants`; T191). */
  variantGroup: ReadonlyMap<string, number>;
};

const CLUSTER = /\P{M}\p{M}*|\p{M}+/gu;
const PUNCTUATION = /^\p{P}+$/u;

const cache = new WeakMap<LanguageProfile, Map<boolean, Analyzer>>();

export function analyzer(profile: LanguageProfile, ignoreCaseAndPunctuation: boolean): Analyzer {
  let byMode = cache.get(profile);
  if (!byMode) cache.set(profile, (byMode = new Map()));
  let a = byMode.get(ignoreCaseAndPunctuation);
  if (a) return a;
  const markDimension = new Map<string, DimensionId>();
  for (const d of profile.dimensions) for (const m of d.marks.combining) markDimension.set(m, d.id);
  const partial = {
    profile,
    ignoreCaseAndPunctuation,
    markDimension,
    letterDimension: profile.dimensions.find((d) => d.kind === 'letter')?.id,
    unmarked: new Set(profile.dimensions.filter((d) => d.marks.unmarkedValue).map((d) => d.id)),
    dimensionOrder: profile.dimensions.map((d) => d.id),
    equivalences: [] as Equivalence[],
  };
  const variantGroup = new Map<string, number>();
  (profile.spellingVariants ?? []).forEach((group, g) => {
    for (const word of group) variantGroup.set(keyOfClusters(clustersOf(word, partial)), g);
  });
  a = {
    ...partial,
    variantGroup,
    equivalences: profile.inputEquivalences.map((e) => ({
      typed: clustersOf(e.typed, partial),
      canonical: clustersOf(e.canonical, partial),
      dimensionId: e.dimension,
    })),
  };
  byMode.set(ignoreCaseAndPunctuation, a);
  return a;
}

function clustersOf(
  text: string,
  a: Pick<Analyzer, 'markDimension' | 'ignoreCaseAndPunctuation'>,
): Cluster[] {
  return Array.from(text.normalize('NFD').matchAll(CLUSTER), (m, index) => {
    let letter = '';
    const marks = new Map<DimensionId, string>();
    for (const ch of m[0]) {
      const dim = a.markDimension.get(ch);
      if (dim === undefined) letter += ch;
      else marks.set(dim, (marks.get(dim) ?? '') + ch);
    }
    const key = normalize(letter);
    return {
      index,
      text: normalize(m[0]),
      key: a.ignoreCaseAndPunctuation ? key.toLowerCase() : key,
      marks,
    };
  });
}

/** A word's comparison key: each cluster's letter key with its declared marks. */
function keyOfClusters(clusters: readonly Cluster[]): string {
  return clusters.map((c) => `${c.key}${[...c.marks.values()].join('')}`).join('');
}

/** Whether two words are spellings of one word that the profile declares interchangeable. */
export function areVariants(x: Word, y: Word, a: Analyzer): boolean {
  if (a.variantGroup.size === 0) return false;
  const gx = a.variantGroup.get(keyOfClusters(x.clusters));
  return gx !== undefined && gx === a.variantGroup.get(keyOfClusters(y.clusters));
}

/** Splits `text` into words as the profile segments it. With ignoreCaseAndPunctuation,
 * punctuation at either end of a word is dropped, and words that are only punctuation are left
 * out; word indexes still count them, so they match `tokenize(text, profile)`. */
export function wordsOf(text: string, a: Analyzer): Word[] {
  const words: Word[] = [];
  for (const token of tokenize(text, a.profile)) {
    let clusters = clustersOf(token.text, a);
    if (a.ignoreCaseAndPunctuation) {
      let start = 0;
      let end = clusters.length;
      while (start < end && PUNCTUATION.test(clusters[start]!.key)) start++;
      while (end > start && PUNCTUATION.test(clusters[end - 1]!.key)) end--;
      clusters = clusters.slice(start, end);
    }
    if (clusters.length > 0) words.push({ index: token.index, text: token.text, clusters });
  }
  return words;
}

// --- Comparing two words -------------------------------------------------------------------

const MARK_COST = 0.01;
const EQUIVALENCE_COST = 0.005;

type Op =
  | { kind: 'same'; i: number; j: number }
  | { kind: 'equivalence'; i: number; j: number; e: Equivalence }
  | { kind: 'letter'; j: number };

function sameMarks(x: Cluster, y: Cluster): boolean {
  if (x.marks.size !== y.marks.size) return false;
  for (const [d, m] of x.marks) if (y.marks.get(d) !== m) return false;
  return true;
}

function matchesAt(seq: readonly Cluster[], start: number, pattern: readonly Cluster[]): boolean {
  if (start + pattern.length > seq.length) return false;
  return pattern.every((p, k) => {
    const c = seq[start + k]!;
    return c.key === p.key && sameMarks(c, p);
  });
}

function markDifferences(actual: Cluster, expected: Cluster, a: Analyzer) {
  const out: { dimensionId: DimensionId; kind: DifferenceKind }[] = [];
  for (const d of a.dimensionOrder) {
    const e = expected.marks.get(d) ?? '';
    const x = actual.marks.get(d) ?? '';
    if (e === x) continue;
    const kind: DifferenceKind = !x
      ? 'missing'
      : !e
        ? a.unmarked.has(d)
          ? 'wrong'
          : 'extra'
        : 'wrong';
    out.push({ dimensionId: d, kind });
  }
  return out;
}

/** Aligns the clusters of an input word with an expected word at the lowest cost: letter edits
 * cost 1, mark differences a little, so letters are aligned first and marks compared second. */
export function compareWords(input: Word, expected: Word, a: Analyzer) {
  const I = input.clusters;
  const X = expected.clusters;
  const n = I.length;
  const m = X.length;
  // best[i][j]: the cheapest way to align I[i..] with X[j..].
  const best: { cost: number; letters: number; op?: Op; next?: [number, number] }[][] = Array.from(
    { length: n + 1 },
    () => Array.from({ length: m + 1 }, () => ({ cost: Infinity, letters: 0 })),
  );
  best[n]![m] = { cost: 0, letters: 0 };
  for (let i = n; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      if (i === n && j === m) continue;
      const cell = best[i]![j]!;
      const consider = (ni: number, nj: number, cost: number, letter: boolean, op: Op) => {
        const rest = best[ni]![nj]!;
        const total = cost + rest.cost;
        if (total < cell.cost) {
          cell.cost = total;
          cell.letters = rest.letters + (letter ? 1 : 0);
          cell.op = op;
          cell.next = [ni, nj];
        }
      };
      if (i < n && j < m && I[i]!.key === X[j]!.key) {
        consider(i + 1, j + 1, markDifferences(I[i]!, X[j]!, a).length * MARK_COST, false, {
          kind: 'same',
          i,
          j,
        });
      }
      if (i < n && j < m) {
        for (const e of a.equivalences) {
          if (matchesAt(I, i, e.typed) && matchesAt(X, j, e.canonical)) {
            consider(i + e.typed.length, j + e.canonical.length, EQUIVALENCE_COST, false, {
              kind: 'equivalence',
              i,
              j,
              e,
            });
          }
        }
        consider(i + 1, j + 1, 1, true, { kind: 'letter', j });
      }
      if (j < m) consider(i, j + 1, 1, true, { kind: 'letter', j });
      if (i < n) consider(i + 1, j, 1, true, { kind: 'letter', j: Math.min(j, m - 1) });
    }
  }

  const marks: Omit<Difference, 'position'>[] = [];
  const markChars: number[] = [];
  let firstLetterChar = -1;
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    const cell = best[i]![j]!;
    const op = cell.op!;
    if (op.kind === 'same') {
      for (const d of markDifferences(I[op.i]!, X[op.j]!, a)) {
        marks.push({ ...d, expected: X[op.j]!.text, actual: I[op.i]!.text });
        markChars.push(X[op.j]!.index);
      }
    } else if (op.kind === 'equivalence') {
      const expectedText = X.slice(op.j, op.j + op.e.canonical.length)
        .map((c) => c.text)
        .join('');
      const actualText = I.slice(op.i, op.i + op.e.typed.length)
        .map((c) => c.text)
        .join('');
      marks.push({
        dimensionId: op.e.dimensionId,
        kind: 'missing',
        expected: expectedText,
        actual: actualText,
      });
      markChars.push(X[op.j]!.index);
    } else if (firstLetterChar < 0) {
      firstLetterChar = X[op.j]?.index ?? 0;
    }
    [i, j] = cell.next!;
  }
  const root = best[0]![0]!;
  return {
    letters: root.letters,
    cost: root.cost,
    marks,
    markChars,
    firstLetterChar: Math.max(0, firstLetterChar),
  };
}
