// Per-word speech scoring (T115; contracts/engine-api.md "Per-word speech scoring"; FR-022,
// FR-023; research A11). The scorer has no knowledge of the speech source: it scores candidate
// text (from a platform recogniser or a gateway transcription), or per-word judgements from
// verification mode, against the approved expected phrases.
//
// Each word, as the profile segments it, is reduced to a speech key: NFD, the combining marks of
// `profile.speech.stripDimensions` removed (tone is never scored), lowercased, every declared input
// equivalence folded to its typed form (so a recogniser's "fe" matches "fẹ"), punctuation at
// either end dropped, then NFC. Words that are only punctuation are not spoken, so they are left
// out; word indexes still follow `tokenize`. Candidate and expected words are aligned
// (Needleman–Wunsch on tokens, maximising recognised words, then their closeness). An expected
// word is recognised when it is paired with a candidate word whose character edit-distance ratio
// is at most `profile.speech.maxWordEditRatio`.
//
// The attempt is accepted when the recognised count reaches the threshold share of the expected
// words, rounded down, with a minimum of one (spec Assumptions "Speech threshold"). It is
// `correct` only when every word is recognised.
import type { LanguageProfile } from '@soro/content-schema';
import { normalize } from '../normalize/index.ts';
import { gateValidation } from '../normalize/self-check.ts';
import type { WordResult } from '../session/item-outcomes.ts';
import { tokenize } from '../tokenize/index.ts';
import type { Outcome } from '../validate/index.ts';

export type SpeechScore = {
  outcome: Outcome;
  /** The expected phrase used, exactly as approved (shown to the learner). */
  matched: string;
  /** One per spoken word of `matched`, segmented by the profile. */
  words: WordResult[];
  /** Recognised words over spoken words, 0..1. */
  recognisedShare: number;
};

/** A verification judgement whose word indexes do not match the profile's segmentation of the
 * judged phrase. The caller treats it as speech checking being unavailable (FR-025). */
export type InvalidJudgement = { ok: false; error: 'INVALID_JUDGEMENT' };

export type ScoreCandidatesArgs = {
  /** One transcript, or several best guesses. */
  candidates: readonly string[];
  /** The approved accepted phrases; at least one. */
  expected: readonly string[];
  profile: LanguageProfile;
  /** The exercise's threshold; defaults to `profile.speech.defaultAcceptThreshold`. */
  acceptThreshold?: number;
};

export type ScoreVerifiedArgs = {
  expected: readonly string[];
  verified: { phraseIndex: number; words: readonly { index: number; recognised: boolean }[] };
  profile: LanguageProfile;
  acceptThreshold?: number;
};

type SpokenWord = { index: number; text: string; key: string[] };

const EDGE_PUNCTUATION = /^\p{P}+|\p{P}+$/gu;

type KeyRules = { strip: ReadonlySet<string>; equivalences: { from: string; to: string }[] };

const rulesCache = new WeakMap<LanguageProfile, KeyRules>();

function rulesOf(profile: LanguageProfile): KeyRules {
  let rules = rulesCache.get(profile);
  if (rules) return rules;
  const strip = new Set<string>();
  for (const d of profile.dimensions) {
    if (profile.speech.stripDimensions.includes(d.id))
      for (const m of d.marks.combining) strip.add(m);
  }
  const key = (s: string) => removeMarks(s.normalize('NFD'), strip).toLowerCase();
  const equivalences = profile.inputEquivalences
    .map((e) => ({ from: key(e.canonical), to: key(e.typed) }))
    .filter((e) => e.from !== e.to && e.from.length > 0)
    // Longest first, so a longer canonical sequence is folded before any part of it.
    .sort((a, b) => b.from.length - a.from.length);
  rules = { strip, equivalences };
  rulesCache.set(profile, rules);
  return rules;
}

function removeMarks(nfd: string, strip: ReadonlySet<string>): string {
  if (strip.size === 0) return nfd;
  let out = '';
  for (const ch of nfd) if (!strip.has(ch)) out += ch;
  return out;
}

function speechKey(word: string, rules: KeyRules): string {
  let s = removeMarks(normalize(word).normalize('NFD'), rules.strip).toLowerCase();
  for (const e of rules.equivalences) s = s.split(e.from).join(e.to);
  return normalize(s.replace(EDGE_PUNCTUATION, ''));
}

function spokenWords(text: string, profile: LanguageProfile): SpokenWord[] {
  const rules = rulesOf(profile);
  return tokenize(text, profile).flatMap((t) => {
    const key = speechKey(t.text, rules);
    return key ? [{ index: t.index, text: t.text, key: [...key] }] : [];
  });
}

/** Levenshtein distance over code points, as a share of the longer word. */
function editRatio(a: readonly string[], b: readonly string[]): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const sub = prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      row.push(Math.min(sub, prev[j]! + 1, row[j - 1]! + 1));
    }
    prev = row;
  }
  return prev[b.length]! / longest;
}

type Cell = { count: number; closeness: number };
const better = (x: Cell, y: Cell) =>
  x.count !== y.count ? x.count > y.count : x.closeness < y.closeness;

/** Aligns candidate words to expected words, maximising recognised words and then their total
 * closeness, and returns which expected words were recognised. */
function align(expected: SpokenWord[], candidate: SpokenWord[], maxRatio: number) {
  const n = expected.length;
  const m = candidate.length;
  const ratio = expected.map((e) => candidate.map((c) => editRatio(e.key, c.key)));
  const best: Cell[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => ({ count: 0, closeness: 0 })),
  );
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let cell = better(best[i - 1]![j]!, best[i]![j - 1]!) ? best[i - 1]![j]! : best[i]![j - 1]!;
      const r = ratio[i - 1]![j - 1]!;
      if (r <= maxRatio) {
        const diag = best[i - 1]![j - 1]!;
        const paired = { count: diag.count + 1, closeness: diag.closeness + r };
        if (better(paired, cell)) cell = paired;
      }
      best[i]![j] = cell;
    }
  }
  const recognised = new Set<number>();
  for (let i = n, j = m; i > 0 && j > 0;) {
    const here = best[i]![j]!;
    const r = ratio[i - 1]![j - 1]!;
    const diag = best[i - 1]![j - 1]!;
    if (r <= maxRatio && here.count === diag.count + 1 && here.closeness === diag.closeness + r) {
      recognised.add(i - 1);
      i--;
      j--;
    } else if (
      here.count === best[i - 1]![j]!.count &&
      here.closeness === best[i - 1]![j]!.closeness
    ) {
      i--;
    } else {
      j--;
    }
  }
  return { recognised, closeness: best[n]![m]!.closeness };
}

function outcomeOf(recognised: number, total: number, threshold: number): Outcome {
  if (total > 0 && recognised === total) return 'correct';
  const needed = Math.max(1, Math.floor(threshold * total + 1e-9));
  return recognised >= needed ? 'acceptedWithDifferences' : 'incorrect';
}

function result(
  matched: string,
  words: SpokenWord[],
  recognised: (position: number) => boolean,
  threshold: number,
): SpeechScore {
  const results: WordResult[] = words.map((w, k) => ({
    index: w.index,
    expected: w.text,
    status: recognised(k) ? 'recognised' : 'notRecognised',
  }));
  const count = results.filter((w) => w.status === 'recognised').length;
  return {
    outcome: outcomeOf(count, words.length, threshold),
    matched,
    words: results,
    recognisedShare: words.length === 0 ? 0 : count / words.length,
  };
}

function scoreCandidates(args: ScoreCandidatesArgs): SpeechScore {
  const { profile } = args;
  if (args.expected.length === 0) throw new Error('scoreSpeechCandidates: no expected phrase');
  const threshold = args.acceptThreshold ?? profile.speech.defaultAcceptThreshold;
  const candidates = (args.candidates.length ? args.candidates : ['']).map((c) =>
    spokenWords(c, profile),
  );
  let best: { score: SpeechScore; closeness: number } | undefined;
  for (const phrase of args.expected) {
    const words = spokenWords(phrase, profile);
    for (const candidate of candidates) {
      const { recognised, closeness } = align(words, candidate, profile.speech.maxWordEditRatio);
      const score = result(phrase, words, (k) => recognised.has(k), threshold);
      if (
        !best ||
        score.recognisedShare > best.score.recognisedShare ||
        (score.recognisedShare === best.score.recognisedShare && closeness < best.closeness)
      ) {
        best = { score, closeness };
      }
    }
  }
  return best!.score;
}

function scoreVerified(args: ScoreVerifiedArgs): SpeechScore | InvalidJudgement {
  const invalid: InvalidJudgement = { ok: false, error: 'INVALID_JUDGEMENT' };
  const { phraseIndex, words: judged } = args.verified;
  const phrase = Number.isInteger(phraseIndex) ? args.expected[phraseIndex] : undefined;
  if (phrase === undefined) return invalid;
  const words = spokenWords(phrase, args.profile);
  const byIndex = new Map<number, boolean>();
  for (const j of judged) {
    if (byIndex.has(j.index)) return invalid;
    byIndex.set(j.index, j.recognised);
  }
  if (byIndex.size !== words.length || !words.every((w) => byIndex.has(w.index))) return invalid;
  const threshold = args.acceptThreshold ?? args.profile.speech.defaultAcceptThreshold;
  return result(phrase, words, (k) => byIndex.get(words[k]!.index) === true, threshold);
}

/** Scores candidate text against the expected phrases, using the best pairing. */
export const scoreSpeechCandidates = gateValidation(scoreCandidates);
/** Scores verification-mode judgements; rejects judgements that do not match the segmentation. */
export const scoreVerifiedWords = gateValidation(scoreVerified);
