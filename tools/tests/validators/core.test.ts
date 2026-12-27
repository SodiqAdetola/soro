// T177: the core checks every item gets (NFC, schema, profile dimension marks, and the lexicon
// cross-check against approved items), with a Yoruba-shaped profile and `zz-synthetic`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ContentItem, LanguageProfile, LearningItem, Sentence } from '@soro/content-schema';
import {
  coreChecks,
  duplicateMeaningCheck,
  planFormCheck,
  sentenceChecks,
} from '../../src/validators/core.ts';

const repo = path.resolve(import.meta.dirname, '../../..');
const profile = (code: string) =>
  JSON.parse(
    readFileSync(path.join(repo, 'content/languages', code, 'profile.json'), 'utf8'),
  ) as LanguageProfile;
const items = (course: string) =>
  JSON.parse(
    readFileSync(path.join(repo, 'content/fixtures', course, 'items.json'), 'utf8'),
  ) as ContentItem[];

const yo = profile('yo');
const zz = profile('zz-synthetic');
const yoItems = items('yo-from-en-dev');
const draft = (base: ContentItem, text: string): ContentItem => ({
  ...base,
  itemId: `${base.itemId}.draft`,
  text,
  approval: { status: 'drafted', baseline: base.approval.baseline } as ContentItem['approval'],
});
const verdicts = (r: { checkId: string; verdict: string }[]) =>
  Object.fromEntries(r.map((c) => [c.checkId, c.verdict]));

describe('coreChecks', () => {
  const wA = yoItems.find((i) => i.itemId === 'yo.wA')!;

  it('passes a well-formed item that matches the approved lexicon', () => {
    const r = coreChecks(draft(wA, wA.text!), { profile: yo, approvedItems: yoItems });
    expect(verdicts(r)).toEqual({ nfc: 'pass', schema: 'pass', marks: 'pass', lexicon: 'pass' });
    expect(r.every((c) => c.adapter === 'core')).toBe(true);
  });

  it('nfc: decomposed text fails', () => {
    const r = coreChecks(draft(wA, wA.text!.normalize('NFD')), { profile: yo, approvedItems: [] });
    expect(verdicts(r).nfc).toBe('fail');
  });

  it('marks: a combining mark the profile does not declare fails', () => {
    const r = coreChecks(draft(wA, 'zã'), { profile: yo, approvedItems: [] });
    expect(verdicts(r).marks).toBe('fail');
  });

  it('lexicon: a word whose marks differ from an approved word is flagged', () => {
    // zọ́kẹ̀ approved; the draft writes zọ̀kẹ̀ (another tone on the first vowel).
    const r = coreChecks(draft(wA, 'zọ̀kẹ̀'), {
      profile: yo,
      approvedItems: yoItems.filter((i) => i.itemId !== 'yo.wAlow'),
    });
    const lex = r.find((c) => c.checkId === 'lexicon')!;
    expect(lex.verdict).toBe('flag');
    expect(lex.details?.[0]).toMatchObject({ wordIndex: 0, expected: wA.text });
  });

  // Decided 2026-12-27: a character's name is shown plain (Bisi) though an approved item has
  // it marked (Bísí); names from the profile's list are exempt from the lexicon mark check.
  it('lexicon: a character’s name in its plain form is not flagged; other words still are', () => {
    const marked = {
      ...draft(wA, 'Bísí'.normalize('NFC')),
      itemId: 'yo.name',
      approval: wA.approval,
    };
    const approvedItems = [...yoItems, marked];
    const ok = coreChecks(draft(wA, 'Orúkọ mi ni Bisi'.normalize('NFC')), {
      profile: yo,
      approvedItems,
    });
    expect(verdicts(ok).lexicon).toBe('pass');
    const noNames = { ...yo, properNames: [] };
    const flagged = coreChecks(draft(wA, 'Bisi'), { profile: noNames, approvedItems });
    expect(verdicts(flagged).lexicon).toBe('flag');
  });

  it('schema: an invalid item fails', () => {
    const bad = { ...draft(wA, wA.text!), version: 0 } as ContentItem;
    expect(verdicts(coreChecks(bad, { profile: yo, approvedItems: [] })).schema).toBe('fail');
  });

  it('works for zz-synthetic with segmentation none', () => {
    const zzItems = items('zz-synthetic-dev');
    const w = zzItems.find((i) => i.itemId === 'zz.wA')!;
    const r = coreChecks(draft(w, w.text!), { profile: zz, approvedItems: zzItems });
    expect(verdicts(r)).toEqual({ nfc: 'pass', schema: 'pass', marks: 'pass', lexicon: 'pass' });
  });
});

// T260 (TDD): core checks for items and sentences (FR-091; data-model.md "Sentence"), language-
// agnostic, run with zz-synthetic (segmentation none) and the Yoruba-shaped fixture.

const load = <T>(course: string, file: string) =>
  JSON.parse(readFileSync(path.join(repo, 'content/fixtures', course, file), 'utf8')) as T;

describe.each([
  ['yo-from-en-dev', 'yo'],
  ['zz-synthetic-dev', 'zz-synthetic'],
])('sentenceChecks over %s', (course, code) => {
  const all = items(course);
  const text = (id: string) => all.find((i) => i.itemId === id)?.text;
  const learningItems = load<LearningItem[]>(course, 'learning-items.json');
  const sentences = load<Sentence[]>(course, 'sentences.json');
  const unitOrder = ['u1', 'u2'];
  const ctx = {
    text,
    learningItems,
    unitOrder,
    target: profile(code),
    base: profile('en'),
  };
  const v = (s: Sentence) => verdicts(sentenceChecks(s, ctx));

  it('passes the fixture sentences', () => {
    for (const s of sentences) {
      expect(v(s), s.sentenceId).toEqual({ 'sentence-words': 'pass', 'sentence-tiles': 'pass' });
    }
  });

  it('SENTENCE_UNKNOWN_WORD: a word no listed item covers fails', () => {
    const s = { ...sentences[0]!, learningItemIds: [sentences[0]!.learningItemIds[0]!] };
    const r = sentenceChecks(s, ctx).find((c) => c.checkId === 'sentence-words')!;
    expect(r.verdict).toBe('fail');
    expect(r.details?.[0]?.message).toContain('SENTENCE_UNKNOWN_WORD');
  });

  it('SENTENCE_UNKNOWN_WORD: an item introduced after the sentence unit fails', () => {
    // s.p4 (unit u2) uses li.wG; move the sentence to u1, before li.wG is introduced.
    const s = { ...sentences.find((x) => x.sentenceId === 's.p4')!, unitId: 'u1' };
    expect(v(s)['sentence-words']).toBe('fail');
  });

  it('a character’s name from the profile is allowed in a sentence, in either form', () => {
    // A language with no word segmentation reads a sentence as one word: nothing to exempt.
    if (ctx.target.segmentation === 'none') return;
    const name = ctx.target.properNames![0]!;
    const s0 = sentences[0]!;
    for (const form of [name.display, name.spoken]) {
      const txt = `${text(s0.targetItemId)} ${form}`;
      const c = { ...ctx, text: (id: string) => (id === s0.targetItemId ? txt : text(id)) };
      const r = sentenceChecks(s0, c).find((x) => x.checkId === 'sentence-words')!;
      expect(r.verdict, form).toBe('pass');
    }
  });

  it('tiles that do not join to the sentence fail', () => {
    const s = {
      ...sentences[0]!,
      targetTileItemIds: [...sentences[0]!.targetTileItemIds].reverse(),
    };
    expect(v(s)['sentence-tiles']).toBe('fail');
  });
});

describe('planFormCheck', () => {
  it("passes a drafted form equal to the plan's fixed form, and fails another", () => {
    expect(planFormCheck('zọ́kẹ̀', 'zọ́kẹ̀').verdict).toBe('pass');
    expect(planFormCheck('zọ̀kẹ̀', 'zọ́kẹ̀').verdict).toBe('fail');
    // No fixed form in the plan: nothing to compare.
    expect(planFormCheck('abc', undefined).verdict).toBe('pass');
  });
});

describe('duplicateMeaningCheck', () => {
  it('flags two items whose meanings or answers are the same, which would make a distractor correct', () => {
    const r = duplicateMeaningCheck([
      { learningItemId: 'li.a', meanings: ['test word A', 'word a'] },
      { learningItemId: 'li.b', meanings: ['Word A.'] },
      { learningItemId: 'li.c', meanings: ['test word C'] },
    ]);
    expect(r.verdict).toBe('flag');
    expect(r.details?.map((d) => d.message)).toEqual([expect.stringContaining('li.a')]);
    expect(
      duplicateMeaningCheck([
        { learningItemId: 'li.a', meanings: ['one'] },
        { learningItemId: 'li.b', meanings: ['two'] },
      ]).verdict,
    ).toBe('pass');
  });
});
