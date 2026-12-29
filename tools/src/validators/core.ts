// The core checks every content item gets before any bundle validator (T177; T130's "core
// checks"): NFC, the content schema, profile dimension marks, and the lexicon cross-check against
// approved items. Language-agnostic: everything comes from the profile (Principle I).
import { joinWords, respectProblem, tokenize } from '@soro/engine';
import {
  checkSentenceTiles,
  isProperNameWord,
  properNamesOf,
  contentItemSchema,
  type ContentItem,
  type LanguageProfile,
  type LearningItem,
  type Sentence,
} from '@soro/content-schema';
import type { CheckDetail, CheckResult } from './interface.ts';

export const CORE_ADAPTER = 'core';
export const CORE_VERSION = '1';

export const result = (
  checkId: string,
  verdict: CheckResult['verdict'],
  details: CheckDetail[] = [],
): CheckResult => ({
  checkId,
  adapter: CORE_ADAPTER,
  adapterVersion: CORE_VERSION,
  verdict,
  score: verdict === 'pass' ? 1 : verdict === 'flag' ? 0.5 : 0,
  ...(details.length ? { details } : {}),
});

/** The combining marks the profile's dimensions declare. */
const declaredMarks = (p: LanguageProfile) =>
  new Set(p.dimensions.flatMap((d) => d.marks.combining));

/** A word with the profile's dimension marks removed, for comparing spellings. */
export function stripDimensions(text: string, p: LanguageProfile): string {
  const marks = declaredMarks(p);
  return [...text.normalize('NFD')]
    .filter((c) => !marks.has(c))
    .join('')
    .normalize('NFC')
    .toLowerCase();
}

export type CoreContext = {
  profile: LanguageProfile;
  /** Approved items, for the lexicon cross-check (items of other languages are ignored). */
  approvedItems: readonly ContentItem[];
};

export function coreChecks(item: ContentItem, ctx: CoreContext): CheckResult[] {
  const text = item.text ?? '';
  const out: CheckResult[] = [];
  out.push(result('nfc', text === text.normalize('NFC') ? 'pass' : 'fail'));

  const parsed = contentItemSchema.safeParse(item);
  out.push(
    parsed.success
      ? result('schema', 'pass')
      : result(
          'schema',
          'fail',
          parsed.error.issues
            .slice(0, 5)
            .map((i) => ({ message: `${i.path.join('.')}: ${i.message}` })),
        ),
  );

  // A clip's or picture's text is only a copy of the approved text it goes with: judging it again
  // would record a pass that says nothing about the clip.
  if (item.kind !== 'text') return out;

  // Every combining mark must be one the profile declares; a base language with no dimensions
  // only flags (borrowed words like "café").
  const declared = declaredMarks(ctx.profile);
  const unknown = [
    ...new Set([...text.normalize('NFD')].filter((c) => /\p{M}/u.test(c) && !declared.has(c))),
  ];
  out.push(
    !unknown.length
      ? result('marks', 'pass')
      : result(
          'marks',
          ctx.profile.dimensions.length ? 'fail' : 'flag',
          unknown.map((m) => ({
            message: `undeclared mark U+${m.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`,
          })),
        ),
  );

  // Lexicon: a word spelled like an approved word apart from its marks, but marked differently.
  const known = new Map<string, Set<string>>();
  for (const a of ctx.approvedItems) {
    if (a.kind !== 'text' || a.languageCode !== item.languageCode || !a.text || a.withdrawn)
      continue;
    if (a.approval.status !== 'approved' || a.itemId === item.itemId) continue;
    for (const t of tokenize(a.text, ctx.profile)) {
      const key = stripDimensions(t.text, ctx.profile);
      const set = known.get(key) ?? new Set<string>();
      set.add(t.text.normalize('NFC').toLowerCase());
      known.set(key, set);
    }
  }
  const details: CheckDetail[] = [];
  // A character's name (the profile's properNames) is shown plain and spoken marked: it is never
  // flagged for its marks (decided 2026-12-27).
  const names = properNamesOf(ctx.profile);
  if (ctx.profile.segmentation !== 'none') {
    for (const t of tokenize(text, ctx.profile)) {
      if (isProperNameWord(t.text.replace(/^\p{P}+|\p{P}+$/gu, ''), names)) continue;
      const forms = known.get(stripDimensions(t.text, ctx.profile));
      const mine = t.text.normalize('NFC').toLowerCase();
      if (forms && !forms.has(mine)) {
        details.push({
          wordIndex: t.index,
          message: 'marked differently from an approved word',
          expected: [...forms][0]!,
          actual: t.text,
        });
      }
    }
  }
  out.push(result('lexicon', details.length ? 'flag' : 'pass', details));
  return out;
}

// Items and sentences (T260; FR-091; data-model.md "Sentence", "CoursePlan").

const comparable = (s: string) => s.normalize('NFC').toLowerCase().replace(/\p{P}/gu, '');

export type SentenceContext = {
  /** The text of an item, if it exists. */
  text: (itemId: string) => string | undefined;
  learningItems: readonly Pick<LearningItem, 'learningItemId' | 'unitId' | 'formItemIds'>[];
  /** Unit IDs in course order. */
  unitOrder: readonly string[];
  target: LanguageProfile;
  base: LanguageProfile;
};

/** `sentence-words`: every word of the sentence, as the profile segments it, falls inside a form of
 * one of its learning items, each introduced by the sentence's unit or an earlier one
 * (SENTENCE_UNKNOWN_WORD). `sentence-tiles`: each side's tiles join to its text. */
export function sentenceChecks(sentence: Sentence, ctx: SentenceContext): CheckResult[] {
  const at = ctx.unitOrder.indexOf(sentence.unitId);
  const byId = new Map(ctx.learningItems.map((l) => [l.learningItemId, l]));
  const words: CheckDetail[] = [];
  const allowed = new Set<string>();
  for (const id of sentence.learningItemIds) {
    const li = byId.get(id);
    const from = li ? ctx.unitOrder.indexOf(li.unitId) : -1;
    if (!li || from < 0 || at < 0 || from > at) {
      words.push({
        message: `SENTENCE_UNKNOWN_WORD: ${id} is not introduced by ${sentence.unitId} or earlier`,
      });
      continue;
    }
    for (const f of li.formItemIds) {
      for (const t of tokenize(ctx.text(f) ?? '', ctx.target)) allowed.add(comparable(t.text));
    }
  }
  // The characters' names, in either form (the profile's properNames; decided 2026-12-27).
  for (const n of properNamesOf(ctx.target)) {
    allowed.add(comparable(n.display));
    allowed.add(comparable(n.spoken));
  }
  const target = ctx.text(sentence.targetItemId);
  if (target === undefined) {
    words.push({ message: `SENTENCE_UNKNOWN_WORD: ${sentence.targetItemId} is missing` });
  } else {
    for (const t of tokenize(target, ctx.target)) {
      const w = comparable(t.text);
      if (w && !allowed.has(w)) {
        words.push({ wordIndex: t.index, message: 'SENTENCE_UNKNOWN_WORD', actual: t.text });
      }
    }
  }
  const tiles = checkSentenceTiles(sentence, {
    text: ctx.text,
    target: ctx.target,
    base: ctx.base,
    joinWords,
  });
  return [
    result('sentence-words', words.length ? 'fail' : 'pass', words),
    result(
      'sentence-tiles',
      tiles.length ? 'fail' : 'pass',
      tiles.map((i) => ({
        message: i.code === 'ITEM_MISSING' ? `${i.code}: ${i.itemId}` : `${i.code}: ${i.side}`,
      })),
    ),
  ];
}

/** `plan-form`: a drafted form equals the plan's fixed form, when the plan fixes one. */
export function planFormCheck(drafted: string, planForm: string | undefined): CheckResult {
  if (planForm === undefined) return result('plan-form', 'pass');
  return drafted.normalize('NFC') === planForm.normalize('NFC')
    ? result('plan-form', 'pass')
    : result('plan-form', 'fail', [
        { message: 'differs from the plan', expected: planForm, actual: drafted },
      ]);
}

/** `respect-forms`: a line keeps to one level of respect and gives it to the person it speaks to,
 * by the profile's rules (`respectProblem`, the rule drafting uses). */
export function respectFormsCheck(text: string, profile: LanguageProfile): CheckResult {
  const problem = respectProblem(text, profile);
  return result('respect-forms', problem ? 'fail' : 'pass', problem ? [{ message: problem }] : []);
}

/** `meaning-duplicate` (flag): two learning items share a meaning or accepted answer, so one could be
 * offered as a distractor for the other while also being correct. */
export function duplicateMeaningCheck(
  items: readonly { learningItemId: string; meanings: readonly string[] }[],
): CheckResult {
  const owner = new Map<string, string>();
  const details: CheckDetail[] = [];
  for (const it of items) {
    for (const m of new Set(it.meanings.map((x) => comparable(x).replace(/\s+/gu, ' ').trim()))) {
      const other = owner.get(m);
      if (other && other !== it.learningItemId) {
        details.push({ message: `${other} and ${it.learningItemId} share the meaning "${m}"` });
      } else owner.set(m, it.learningItemId);
    }
  }
  return result('meaning-duplicate', details.length ? 'flag' : 'pass', details);
}
