// Screen-reader descriptions of answer differences (FR-030): "Missing high tone on the 2nd vowel
// of word 1". Everything comes from the profile: the dimension's `labelKey`, the mark value
// names (`valueLabelKeys`, `unmarkedLabelKey`) and its tone-bearing letters. Nothing here names a
// language or a dimension.
import type { Difference, LanguageProfile } from '@soro/engine';
import { tokenize } from '@soro/engine';
import type { MessageKey, MessageValues } from '../i18n/index.ts';

type T = (key: MessageKey, values?: MessageValues) => string;
type TDynamic = (key: string, values?: MessageValues) => string | undefined;

const CLUSTER = /\P{M}\p{M}*|\p{M}+/gu;

/** A word's clusters (a base character with its marks), as the engine counts `position.char`. */
export const clustersOf = (word: string): string[] => word.match(CLUSTER) ?? [];

type Dim = LanguageProfile['dimensions'][number];

function valueName(dim: Dim, cluster: string, tKey: TDynamic, t: T): string {
  const marks = [...cluster.normalize('NFD')].filter((c) => dim.marks.combining.includes(c));
  if (marks.length === 0) {
    const key = dim.marks.unmarkedLabelKey;
    return (key && tKey(key)) ?? t('feedback.noMark');
  }
  const names = marks.map((m) => {
    const key = dim.marks.valueLabelKeys?.[m];
    return (key && tKey(key)) ?? t('feedback.mark');
  });
  return names.join(', ');
}

type Unit = 'vowel' | 'nasal' | 'letter';

function unitOf(dim: Dim, cluster: string): Unit {
  if (!dim.toneBearing) return 'letter';
  const base = [...cluster.normalize('NFD')]
    .filter((c) => !dim.marks.combining.includes(c))
    .join('')
    .normalize('NFC')
    .toLowerCase();
  if (dim.toneBearing.vowels.includes(base)) return 'vowel';
  if (dim.toneBearing.syllabicNasals.includes(base)) return 'nasal';
  return 'letter';
}

/** "2nd vowel": the cluster's position among clusters of the same kind in its word. */
function positionName(dim: Dim, clusters: string[], char: number, t: T): string {
  const unit = unitOf(dim, clusters[char] ?? '');
  const n = clusters.slice(0, char + 1).filter((c) => unitOf(dim, c) === unit).length;
  return t(`feedback.position.${unit}`, { n: Math.max(n, 1) });
}

export function describeDifference(
  d: Difference,
  matched: string,
  profile: LanguageProfile,
  t: T,
  tKey: TDynamic,
): string {
  const word = d.position.token + 1;
  const dim = profile.dimensions.find((x) => x.id === d.dimensionId);
  if (!dim) return t('feedback.describe.wordDifferent', { word });
  if (d.kind === 'letter') {
    if (!d.actual) return t('feedback.describe.wordMissing', { word });
    if (!d.expected) return t('feedback.describe.wordExtra');
    return t('feedback.describe.letter', { word });
  }
  const token = tokenize(matched, profile)[d.position.token];
  const clusters = clustersOf(token?.text ?? '');
  const position = positionName(dim, clusters, d.position.char, t);
  const expected = valueName(dim, d.expected, tKey, t);
  const actual = valueName(dim, d.actual, tKey, t);
  if (d.kind === 'missing')
    return t('feedback.describe.missing', { value: expected, position, word });
  if (d.kind === 'extra') return t('feedback.describe.extra', { actual, position, word });
  return t('feedback.describe.wrong', { expected, actual, position, word });
}

export type DimensionGroup = { labelKey: string; label: string; lines: string[] };

/** Groups the descriptions by dimension, in profile order (FR-016: each dimension separately).
 * Affected words with no reported difference (a base language with no letter dimension) are
 * listed last under "Words to check". */
export function describeAll(
  r: {
    matched: string;
    differences: Difference[];
    wordsWithDifferences: number[];
    typos?: readonly { token: number; expected: string }[];
  },
  profile: LanguageProfile,
  t: T,
  tKey: TDynamic,
): DimensionGroup[] {
  const groups: DimensionGroup[] = [];
  for (const dim of profile.dimensions) {
    const lines = r.differences
      .filter((d) => d.dimensionId === dim.id)
      .map((d) => describeDifference(d, r.matched, profile, t, tKey));
    if (lines.length)
      groups.push({ labelKey: dim.labelKey, label: tKey(dim.labelKey) ?? dim.id, lines });
  }
  // Typos (base-language answers, T192): each word with its correct spelling.
  const typos = r.typos ?? [];
  if (typos.length) {
    groups.push({
      labelKey: 'feedback.typoHeading',
      label: t('feedback.typoHeading'),
      lines: typos.map((ty) =>
        t('feedback.describe.typo', { word: ty.token + 1, expected: ty.expected }),
      ),
    });
  }
  const covered = new Set([
    ...r.differences.map((d) => d.position.token),
    ...typos.map((ty) => ty.token),
  ]);
  const other = r.wordsWithDifferences.filter((w) => !covered.has(w));
  if (other.length) {
    groups.push({
      labelKey: 'feedback.otherHeading',
      label: t('feedback.otherHeading'),
      lines: other.map((w) => t('feedback.describe.wordDifferent', { word: w + 1 })),
    });
  }
  return groups;
}
