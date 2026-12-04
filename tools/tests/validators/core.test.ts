// T177: the core checks every item gets (NFC, schema, profile dimension marks, and the lexicon
// cross-check against approved items), with a Yoruba-shaped profile and `zz-synthetic`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ContentItem, LanguageProfile } from '@soro/content-schema';
import { coreChecks } from '../../src/validators/core.ts';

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
