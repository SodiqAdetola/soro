// T253 (TDD): the exercise generator (contracts/engine-api.md "Exercise generation"; FR-092, FR-096).
import { exerciseItemRefs, exerciseSchema, isGeneratedExerciseId } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { generateExercises, type GenerateArgs } from '../../src/generate/index.ts';
import { loadProfile } from '../../src/profile/index.ts';
import { ALL_TEMPLATES, generateInput, shuffled } from '../helpers/generate.ts';
import { cloneJson, enProfileJson, yoProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const yo = load(cloneJson(yoProfileJson));
const en = load(cloneJson(enProfileJson));
// Made-up words with the profile's marks.
const target = { profile: yo, words: ['zọ́k', 'vàṣ', 'kél', 'pòn', 'fír', 'mùd'], join: ' ' };
const input = (over: Partial<GenerateArgs> = {}) => generateInput(target, en, over);

function ok(args: GenerateArgs) {
  const r = generateExercises(args);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}
const errors = (args: GenerateArgs) => {
  const r = generateExercises(args);
  return r.ok ? [] : r.error.map((e) => e.code);
};
const byTemplate = (list: ReturnType<typeof ok>, t: string) =>
  list.filter((e) => e.generated?.templateId === t);

describe('generateExercises', () => {
  it('makes valid exercises with generated IDs, recording template and sources', () => {
    const { args } = input();
    const out = ok(args);
    expect(out.length).toBeGreaterThan(20);
    for (const e of out) {
      expect(exerciseSchema.safeParse(e).error?.issues ?? []).toEqual([]);
      expect(isGeneratedExerciseId(e.exerciseId, 'u1.l1', e.generated!.templateId)).toBe(true);
      expect(e.generated!.templateVersion).toBe(1);
      expect(e.generated!.learningItemIds.length).toBeGreaterThan(0);
      expect(e.introduces).toEqual([]);
    }
    expect(new Set(out.map((e) => e.exerciseId)).size).toBe(out.length);
  });

  it('references only approved items: every ID is a given text or clip', () => {
    const { args, texts, clips } = input();
    const known = new Set([...Object.keys(texts), ...Object.values(clips)]);
    for (const e of ok(args))
      for (const ref of exerciseItemRefs(e)) expect(known.has(ref)).toBe(true);
  });

  it('an unapproved item or sentence part is an error, never a gap', () => {
    const { args } = input();
    const { 't.c': _c, ...noC } = args.texts;
    const codes = errors({ ...args, texts: noC });
    expect(codes.includes('ITEM_NOT_APPROVED') && codes.includes('SENTENCE_NOT_READY')).toBe(true);
    const { 'm.s2': _m, ...noMeaning } = args.texts;
    expect(errors({ ...args, texts: noMeaning })).toContain('SENTENCE_NOT_READY');
  });

  it('makes each template’s type from the right sources', () => {
    const out = ok(input().args);
    const types = (t: string) => [...new Set(byTemplate(out, t).map((e) => e.type))];
    expect(types('translateToBase')).toEqual(['typeTranslation']);
    expect(types('wordBankToTarget')).toEqual(['wordBankBuild']);
    expect(types('listenAndType')).toEqual(['typeWhatYouHear']);
    expect(types('chooseToBase')).toEqual(['chooseTranslation']);
    expect(types('matchPairs')).toEqual(['matchPairs']);
    // Translate and speak only from sentences and phrases, never a single word.
    const sourcesOf = (t: string) =>
      byTemplate(out, t).map((e) => e.generated!.sentenceId ?? e.generated!.learningItemIds[0]);
    expect(new Set(sourcesOf('translateToBase'))).toEqual(new Set(['s1', 's2', 's3', 'li.ph']));
    expect(
      byTemplate(out, 'speak')
        .filter((e) => e.type === 'readAloud')
        .map((e) => e.generated!.sentenceId ?? e.generated!.learningItemIds[0])
        .sort(),
    ).toEqual(['li.ph', 's1', 's2', 's3']);
  });

  it('directions: to base is targetToBase with base answers, to target the reverse', () => {
    const out = ok(input().args);
    const s1 = (t: string) => byTemplate(out, t).find((e) => e.generated!.sentenceId === 's1')!;
    expect(s1('translateToBase')).toMatchObject({
      direction: 'targetToBase',
      promptItemIds: ['t.s1'],
    });
    expect(s1('translateToBase').accepted[0]!.itemId).toBe('m.s1');
    expect(s1('translateToTarget')).toMatchObject({
      direction: 'baseToTarget',
      promptItemIds: ['m.s1'],
    });
    expect(s1('translateToTarget').accepted[0]!.itemId).toBe('t.s1');
  });

  it('word banks need 3 tiles on the side built, else choose in that direction', () => {
    const out = ok(input().args);
    const bank = (t: string, s: string) =>
      byTemplate(out, t).find((e) => e.generated!.sentenceId === s);
    // s1 has 3 target tiles; s2 only 2, so it gets chooseToTarget instead.
    const built = bank('wordBankToTarget', 's1')!;
    expect(built.type).toBe('wordBankBuild');
    expect(['t.a', 't.b', 't.c'].every((t) => built.optionItemIds.includes(t))).toBe(true);
    expect(bank('wordBankToTarget', 's2')).toBeUndefined();
    const fallback = byTemplate(out, 'chooseToTarget').filter(
      (e) => e.generated!.sentenceId === 's2',
    );
    expect(fallback.length).toBe(2); // its own choose, and the word bank's fallback
    expect(new Set(fallback.map((e) => e.exerciseId)).size).toBe(2);
    // s2 has 3 base tiles, so its base word bank is made.
    const baseBank = bank('wordBankToBase', 's2')!.optionItemIds;
    expect(['b.test', 'b.four', 'b.five'].every((t) => baseBank.includes(t))).toBe(true);
  });

  it('listenAndType plays the clip and carries the meaning as its text alternative', () => {
    const out = ok(input().args);
    const e = byTemplate(out, 'listenAndType').find((x) => x.generated!.sentenceId === 's1')!;
    expect(e).toMatchObject({
      modality: 'listening',
      promptItemIds: ['t.s1.clip'],
      accessibleAlternative: { kind: 'text', itemId: 'm.s1' },
    });
    expect(e.accepted[0]!.itemId).toBe('t.s1');
  });

  it('speak is readAloud with a generated, non-speaking replacement over the same source', () => {
    const out = ok(input().args);
    const ids = new Map(out.map((e) => [e.exerciseId, e]));
    const speak = byTemplate(out, 'speak').filter((e) => e.type === 'readAloud');
    expect(speak.length).toBe(4);
    for (const s of speak) {
      const rep = ids.get(s.replacementExerciseId!)!;
      expect(rep.modality).toBe('readWrite');
      expect(rep.generated).toEqual(s.generated);
    }
  });

  it('with audio off, nothing depends on hearing audio', () => {
    const { args, clips } = input({ audio: false });
    const out = ok(args);
    expect(out.some((e) => e.modality === 'listening')).toBe(false);
    const clipIds = new Set(Object.values(clips));
    for (const e of out)
      for (const ref of exerciseItemRefs(e)) expect(clipIds.has(ref)).toBe(false);
  });

  it('uses only the templates passed in, and refuses a version the code does not make', () => {
    const { args } = input({ templates: [{ templateId: 'translateToBase', version: 1 }] });
    expect(new Set(ok(args).map((e) => e.generated!.templateId))).toEqual(
      new Set(['translateToBase']),
    );
    expect(errors({ ...args, templates: [{ templateId: 'translateToBase', version: 2 }] })).toEqual(
      ['TEMPLATE_NOT_APPROVED'],
    );
  });

  it('two exercises from one sentence and template get different IDs; a collision fails', () => {
    const { args, s1 } = input({ templates: [{ templateId: 'translateToBase', version: 1 }] });
    const twice = ok({
      ...args,
      sources: [
        { kind: 'sentence', sentence: s1 },
        { kind: 'sentence', sentence: s1 },
      ],
    });
    expect(twice).toHaveLength(2);
    expect(twice[0]!.exerciseId).not.toBe(twice[1]!.exerciseId);
    expect(errors({ ...args, hashIds: () => '0123456789abcdef' })).toEqual(['ID_COLLISION']);
  });

  describe('matchPairs', () => {
    const items = (n: number) =>
      input()
        .items.filter((i) => i.kind === 'word')
        .slice(0, n);
    const groups = (n: number) => {
      const { args } = input({ templates: [{ templateId: 'matchPairs', version: 1 }] });
      return ok({
        ...args,
        sources: items(n).map((item) => ({ kind: 'item' as const, item })),
      }).map((e) => e.generated!.learningItemIds);
    };

    it('groups the lesson’s items in teaching order: 4 or 5, a short last group joins the one before', () => {
      expect(groups(3)).toEqual([]);
      expect(groups(4)).toEqual([['li.a', 'li.b', 'li.c', 'li.d']]);
      expect(groups(5)).toEqual([['li.a', 'li.b', 'li.c', 'li.d', 'li.e']]);
      expect(groups(6)).toEqual([['li.a', 'li.b', 'li.c', 'li.d', 'li.e', 'li.f']]);
    });

    it('pairs each meaning with its form', () => {
      const { args } = input({ templates: [{ templateId: 'matchPairs', version: 1 }] });
      const [e] = ok({
        ...args,
        sources: items(4).map((item) => ({ kind: 'item' as const, item })),
      });
      expect(e!.promptItemIds).toEqual(['m.a', 'm.b', 'm.c', 'm.d']);
      expect(e!.accepted.map((a) => a.itemId)).toEqual(['t.a', 't.b', 't.c', 't.d']);
      expect([...e!.optionItemIds].sort()).toEqual(['t.a', 't.b', 't.c', 't.d']);
    });
  });

  describe('distractors', () => {
    it('choose has three options, one correct, of the same kind', () => {
      const out = ok(input().args);
      const e = byTemplate(out, 'chooseToBase').find(
        (x) => x.generated!.learningItemIds[0] === 'li.c' && !x.generated!.sentenceId,
      )!;
      expect(e.optionItemIds).toHaveLength(3);
      expect(e.optionItemIds).toContain('m.c');
      expect(e.optionItemIds).not.toContain('m.ph');
    });

    it('is never an accepted answer, and shares no accepted meaning', () => {
      const { args } = input();
      // Item f means what item a also accepts: f may never be a distractor for a, or a for f.
      const texts: Record<string, string> = { ...args.texts, 'm.f': 'test word a too' };
      const out = ok({ ...args, texts });
      for (const e of byTemplate(out, 'chooseToBase').concat(byTemplate(out, 'chooseToTarget'))) {
        const src = e.generated!.learningItemIds[0];
        if (src === 'li.a') expect(e.optionItemIds.some((o) => o.endsWith('.f'))).toBe(false);
        if (src === 'li.f') expect(e.optionItemIds.some((o) => o.endsWith('.a'))).toBe(false);
        const acceptedTexts = e.accepted.map((a) => a.text);
        for (const o of e.optionItemIds) {
          if (e.accepted.some((a) => a.itemId === o)) continue;
          expect(acceptedTexts).not.toContain(texts[o]);
        }
      }
    });

    it('with too few, fails with NOT_ENOUGH_DISTRACTORS', () => {
      const { args, items } = input({ templates: [{ templateId: 'chooseToBase', version: 1 }] });
      const two = items.slice(0, 2);
      expect(errors({ ...args, sources: [{ kind: 'item', item: two[0]! }], pool: two })).toEqual([
        'NOT_ENOUGH_DISTRACTORS',
      ]);
    });
  });

  it('gives byte-identical output whatever order templates, pool, texts and clips are in', () => {
    const { args } = input();
    const first = JSON.stringify(ok(args));
    for (const seed of [1, 2, 3, 4]) {
      const again = ok({
        ...args,
        templates: shuffled(args.templates, seed),
        pool: shuffled(args.pool, seed + 10),
        texts: Object.fromEntries(shuffled(Object.entries(args.texts), seed + 20)),
        clips: Object.fromEntries(shuffled(Object.entries(args.clips), seed + 30)),
      });
      expect(JSON.stringify(again)).toBe(first);
    }
  });

  it('adding a sentence does not change the exercises made from the others', () => {
    const { args, s1 } = input();
    const before = new Map(
      ok(args)
        .filter(
          (e) =>
            e.generated!.sentenceId === 's2' && e.generated!.templateId.startsWith('translate'),
        )
        .map((e) => [e.exerciseId, JSON.stringify(e)]),
    );
    const extra = { ...s1, sentenceId: 's9' };
    const after = ok({
      ...args,
      sources: [...args.sources, { kind: 'sentence', sentence: extra }],
    });
    for (const [id, json] of before)
      expect(JSON.stringify(after.find((e) => e.exerciseId === id))).toBe(json);
    expect(ALL_TEMPLATES.length).toBe(9);
  });
});
