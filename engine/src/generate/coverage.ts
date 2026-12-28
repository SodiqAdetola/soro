// What a unit's sentences cover (added 2026-12-28; data-model.md "Sentence coverage"): how often
// each learning item appears, who is addressed, the times of day and the two-line exchanges,
// against the plan's sentence rules. Drafting uses it to ask for what is missing, and `soro
// course generate --check` to flag a unit that is too thin before anything is generated.
//
// Nothing here names a language. Words come from the profile's tokenizer; people, times of day,
// registers and replies from its `conversation` data; names from its `properNames`. A minimum is
// never more than the unit's own items can express, so a unit with no greeting is not asked for
// times of day. A sentence's lines are separated by a newline: two lines are an exchange.
import {
  enoughSentences,
  properNamesOf,
  type Conversation,
  type SentenceRules,
} from '@soro/content-schema';
import type { LanguageProfile } from '../profile/index.ts';
import { tokenize } from '../tokenize/index.ts';
import { comparableText } from './index.ts';

export type CoverageItem = { learningItemId: string; forms: readonly string[] };
export type CoverageSentence = { text: string; learningItemIds?: readonly string[] };

type Words = readonly string[];
const words = (text: string, profile: LanguageProfile): Words =>
  tokenize(text, profile)
    .map((t) => comparableText(t.text))
    .filter(Boolean);
const startsAt = (hay: Words, needle: Words, at: number) =>
  needle.length > 0 && needle.every((w, i) => hay[at + i] === w);
const contains = (hay: Words, needle: Words) => hay.some((_, i) => startsAt(hay, needle, i));

/** A sentence's lines: one, or two for an exchange. */
export const sentenceLines = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

const registersIn = (line: Words, profile: LanguageProfile): Set<string> => {
  const forms = (profile.conversation?.registers ?? [])
    .flatMap((r) => r.forms.map((f) => ({ id: r.id, words: words(f, profile) })))
    .sort((a, b) => b.words.length - a.words.length);
  const found = new Set<string>();
  for (let at = 0; at < line.length;) {
    const f = forms.find((x) => startsAt(line, x.words, at));
    if (f) found.add(f.id);
    at += f ? f.words.length : 1;
  }
  return found;
};

/** The registers (levels of respect) one line's words show, longest forms first. */
export const lineRegisters = (line: string, profile: LanguageProfile): string[] => [
  ...registersIn(words(line, profile), profile),
];

/** Whether every line keeps to one register. */
export const registersConsistent = (text: string, profile: LanguageProfile): boolean =>
  sentenceLines(text).every((l) => lineRegisters(l, profile).length <= 1);

/** What is wrong with how a sentence's speakers address each other, by the profile's rules:
 * `mixed`, a line of two registers; `name`, someone called by name in a register that never does
 * so; `reply`, an answer in a register the first line's does not allow. */
export type RespectProblem = 'mixed' | 'name' | 'reply';

export function respectProblem(text: string, profile: LanguageProfile): RespectProblem | undefined {
  if (!registersConsistent(text, profile)) return 'mixed';
  const c = profile.conversation;
  if (!c) return undefined;
  const lines = sentenceLines(text);
  const names = properNamesOf(profile).flatMap((n) => [
    words(n.display, profile),
    words(n.spoken, profile),
  ]);
  const unnamed = c.registers
    .filter((r) => r.byName === false)
    .flatMap((r) => r.forms.map((f) => words(f, profile)));
  // Called by name: the name closes the line right after such a form, or opens it right before
  // one. A name elsewhere is spoken about, or is the speaker's own.
  const calls = (line: string) => {
    const w = words(line, profile);
    return names.some((n) =>
      unnamed.some(
        (f) =>
          (startsAt(w, n, w.length - n.length) && startsAt(w, f, w.length - n.length - f.length)) ||
          (startsAt(w, n, 0) && startsAt(w, f, n.length)),
      ),
    );
  };
  if (lines.some(calls)) return 'name';
  const [first, second] = lines.map((l) => lineRegisters(l, profile)[0]);
  const allowed = c.replyRegisters.filter((r) => r.to === first).map((r) => r.with);
  if (second && allowed.length && !allowed.includes(second)) return 'reply';
  return undefined;
}

/** The items a text uses: those whose form is in one of its lines, also inside a longer item's
 * form. A form that shows a register counts only in a line of that register, so a familiar
 * greeting inside its polite form is not a use of the familiar one. */
export function itemsInText(
  text: string,
  items: readonly CoverageItem[],
  profile: LanguageProfile,
): string[] {
  const lines = sentenceLines(text).map((l) => {
    const w = words(l, profile);
    return { words: w, registers: registersIn(w, profile) };
  });
  return items
    .filter((item) =>
      item.forms.some((form) => {
        const w = words(form, profile);
        const own = registersIn(w, profile);
        return lines.some(
          (l) => contains(l.words, w) && (!own.size || [...own].some((r) => l.registers.has(r))),
        );
      }),
    )
    .map((i) => i.learningItemId);
}

/** Two sentences with the same key are near-duplicates: the same words in the same order, apart
 * from case, punctuation and which character is named. */
export function sentenceKey(text: string, profile: LanguageProfile): string {
  const names = properNamesOf(profile)
    .flatMap((n) => [words(n.display, profile), words(n.spoken, profile)])
    .filter((n) => n.length)
    .sort((a, b) => b.length - a.length);
  const line = (l: string) => {
    const w = words(l, profile);
    const out: string[] = [];
    for (let at = 0; at < w.length;) {
      const n = names.find((x) => startsAt(w, x, at));
      out.push(n ? '*' : w[at]!);
      at += n ? n.length : 1;
    }
    return out.join(' ');
  };
  return sentenceLines(text).map(line).join('\n');
}

export type CoverageCount = { found: string[]; min: number };
export type CoverageGap =
  'sentences' | 'items' | 'people' | 'timesOfDay' | 'exchanges' | 'registers';

export type SentenceCoverage = {
  sentences: number;
  target: number;
  /** Fewer than this is too few ("about" the target). */
  enough: number;
  /** Each item, in the order given, with how many different sentences it appears in. */
  items: { learningItemId: string; sentences: number; min: number }[];
  /** Names and `people` IDs addressed. */
  people: CoverageCount;
  timesOfDay: CoverageCount;
  exchanges: { count: number; min: number };
  /** Sentences whose speakers address each other wrongly (`respectProblem`). */
  respectProblems: string[];
  /** What falls short; none when the unit has enough. */
  gaps: CoverageGap[];
};

export function sentenceCoverage(args: {
  rules: SentenceRules;
  /** The unit's own items: each needs `rules.minPerItem` sentences. */
  items: readonly CoverageItem[];
  /** Items reused from earlier units: each needs one. */
  recycled?: readonly CoverageItem[];
  sentences: readonly CoverageSentence[];
  /** The names sentences may use, in their display form. */
  names: readonly string[];
  profile: LanguageProfile;
}): SentenceCoverage {
  const { rules, profile } = args;
  const c: Conversation = profile.conversation ?? {
    people: [],
    timesOfDay: [],
    registers: [],
    replyRegisters: [],
    replies: [],
  };
  const recycled = args.recycled ?? [];
  const all = [...args.items, ...recycled];
  // Different sentences only: a near-duplicate adds nothing.
  const seen = new Set<string>();
  const distinct = args.sentences.filter((s) => {
    const key = sentenceKey(s.text, profile);
    return seen.has(key) ? false : !!seen.add(key);
  });

  const uses = new Map<string, number>();
  for (const s of distinct) {
    for (const id of new Set([...itemsInText(s.text, all, profile), ...(s.learningItemIds ?? [])]))
      uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  const items = [
    ...args.items.map((i) => ({ id: i.learningItemId, min: rules.minPerItem })),
    ...recycled.map((i) => ({ id: i.learningItemId, min: 1 })),
  ].map(({ id, min }) => ({ learningItemId: id, sentences: uses.get(id) ?? 0, min }));

  // What the unit's items can express at all.
  const offered = all.flatMap((i) => i.forms.map((f) => words(f, profile)));
  const sayable = (form: string) => offered.some((o) => contains(o, words(form, profile)));
  const texts = distinct.map((s) => words(s.text, profile));
  const inSome = (form: string) => texts.some((t) => contains(t, words(form, profile)));
  const count = (groups: { id: string; forms: readonly string[] }[], min: number) => {
    const possible = groups.filter((g) => g.forms.some(sayable));
    return {
      found: groups.filter((g) => g.forms.some(inSome)).map((g) => g.id),
      min: Math.min(min, possible.length),
    };
  };
  const people = count(c.people, Infinity);
  const named = args.names.filter(inSome);
  const timesOfDay = count(c.timesOfDay, rules.minTimesOfDay);
  const isExchange = (text: string) => {
    const [first, second, ...more] = sentenceLines(text).map((l) => words(l, profile));
    if (!first || !second || more.length || respectProblem(text, profile)) return false;
    return c.replies.some(
      (r) =>
        r.to.some((f) => contains(first, words(f, profile))) &&
        r.with.some((f) => contains(second, words(f, profile))),
    );
  };
  const canReply = c.replies.some((r) => r.to.some(sayable) && r.with.some(sayable));
  const out = {
    sentences: distinct.length,
    target: rules.target,
    enough: enoughSentences(rules.target),
    items,
    people: {
      found: [...named, ...people.found],
      min: Math.min(rules.minPeople, args.names.length + people.min),
    },
    timesOfDay,
    exchanges: {
      count: distinct.filter((s) => isExchange(s.text)).length,
      min: canReply ? rules.minExchanges : 0,
    },
    respectProblems: distinct.filter((s) => respectProblem(s.text, profile)).map((s) => s.text),
  };
  const gaps: CoverageGap[] = [];
  if (out.sentences < out.enough) gaps.push('sentences');
  if (items.some((i) => i.sentences < i.min)) gaps.push('items');
  if (out.people.found.length < out.people.min) gaps.push('people');
  if (timesOfDay.found.length < timesOfDay.min) gaps.push('timesOfDay');
  if (out.exchanges.count < out.exchanges.min) gaps.push('exchanges');
  if (out.respectProblems.length) gaps.push('registers');
  return { ...out, gaps };
}
