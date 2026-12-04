// T255 (TDD): assembleUnit (contracts/engine-api.md "Exercise generation"; FR-004, FR-071, FR-096).
// It splits a plan unit's items and sentences over its core lessons in plan order, opens each
// lesson by introducing its new items, then moves from recognition to recall; each core lesson has
// 10–15 exercises, at least 10 of them not speaking; it passes `audio` through, and returns
// NOT_ENOUGH_SOURCES rather than a shorter unit. Run with zz-synthetic (segmentation none).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkCurriculum, demandOf, type LearningItem, type Sentence } from '@soro/content-schema';
import { assembleUnit, type AssembleArgs } from '../../src/generate/assemble.ts';
import { loadProfile, type LanguageProfile } from '../../src/index.ts';
import { ALL_TEMPLATES, shuffled } from '../helpers/generate.ts';
import { cloneJson, enProfileJson, zzProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown): LanguageProfile => {
  const r = loadProfile(cloneJson(json));
  if (!r.ok) throw new Error('profile');
  return r.value;
};
const zz = load(zzProfileJson);
const en = load(enProfileJson);
const GLYPHS = ['ב', 'כ', 'פ'];

/** A conforming plan unit: `n` items (phrases first, then words), and one sentence per pair of
 * consecutive items, all in one unit. Texts and clips for everything. */
function unitInput(n: number, lessonCount: number, over: Partial<AssembleArgs> = {}): AssembleArgs {
  const texts: Record<string, string> = {};
  const items: LearningItem[] = [];
  const word = (i: number) =>
    GLYPHS[i % 3]! +
    GLYPHS[Math.floor(i / 3) % 3]! +
    GLYPHS[Math.floor(i / 9) % 3]! +
    String.fromCharCode(0x05d0 + (i % 20));
  for (let i = 0; i < n; i++) {
    texts[`t.${i}`] = word(i);
    texts[`m.${i}`] = `test meaning ${i}`;
    items.push({
      learningItemId: `li.${i}`,
      kind: i < Math.ceil(n / 2) ? 'phrase' : 'word',
      unitId: 'u1',
      formItemIds: [`t.${i}`],
      meaningItemId: `m.${i}`,
      prerequisites: [],
    });
  }
  const sentences: Sentence[] = [];
  for (let i = 0; i + 1 < n; i += 1) {
    const id = `s${i}`;
    texts[`t.${id}`] = texts[`t.${i}`]! + texts[`t.${i + 1}`]!;
    texts[`m.${id}`] = `test sentence ${i} and ${i + 1}`;
    texts[`b.${i}`] = `w${i}`;
    sentences.push({
      sentenceId: id,
      unitId: 'u1',
      targetItemId: `t.${id}`,
      meaningItemId: `m.${id}`,
      acceptedTargetItemIds: [],
      acceptedMeaningItemIds: [],
      learningItemIds: [`li.${i}`, `li.${i + 1}`],
      targetTileItemIds: [`t.${i}`, `t.${i + 1}`],
      baseTileItemIds: [`b.${i}`],
    });
  }
  for (let i = 0; i < n; i++) texts[`b.${i}`] ??= `w${i}`;
  // Earlier approved items in the distractor pool: three phrases and three words.
  const earlier: LearningItem[] = [];
  for (let k = 0; k < 6; k++) {
    const id = `x${k}`;
    texts[`t.${id}`] = '\u05E9' + String.fromCharCode(0x05d0 + k) + GLYPHS[k % 3]!;
    texts[`m.${id}`] = `test earlier meaning ${k}`;
    earlier.push({
      learningItemId: `li.${id}`,
      kind: k < 3 ? 'phrase' : 'word',
      unitId: 'u0',
      formItemIds: [`t.${id}`],
      meaningItemId: `m.${id}`,
      prerequisites: [],
    });
  }
  const clips = Object.fromEntries(
    Object.keys(texts)
      .filter((k) => k.startsWith('t.'))
      .map((k) => [k, `${k}.clip`]),
  );
  return {
    unit: {
      unitId: 'u1',
      lessonCount,
      targetItems: items.map((i) => i.learningItemId),
      recycledItems: [],
    },
    learningItems: items,
    sentences,
    templates: ALL_TEMPLATES.map((templateId) => ({ templateId, version: 1 })),
    pool: [...earlier, ...items],
    texts,
    clips,
    profiles: { target: zz, base: en },
    audio: true,
    ...over,
  };
}

const ok = (args: AssembleArgs) => {
  const r = assembleUnit(args);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const SPEAKING = new Set(['readAloud', 'listenRepeat', 'speakTranslation', 'dialogueRespond']);

/** The pack builder's lesson rules and the curriculum check over the result. */
function conforms(args: AssembleArgs, out: ReturnType<typeof ok>) {
  const byId = new Map(out.exercises.map((e) => [e.exerciseId, e]));
  for (const l of out.lessons) {
    expect(l.exerciseIds.length).toBeGreaterThanOrEqual(10);
    expect(l.exerciseIds.length).toBeLessThanOrEqual(15);
    const nonSpeaking = l.exerciseIds.filter((id) => !SPEAKING.has(byId.get(id)!.type));
    expect(nonSpeaking.length).toBeGreaterThanOrEqual(10);
  }
  const v = checkCurriculum(
    {
      sections: [
        {
          sectionId: 's1',
          order: 1,
          cefrLevel: 'A1',
          units: [
            { unitId: 'u1', order: 1, tipIds: [], lessons: out.lessons.map((l) => l.lessonId) },
          ],
        },
      ],
    },
    out.lessons,
    out.exercises,
    [...args.learningItems],
    [],
  );
  expect(v.filter((x) => x.code !== 'RECYCLE_SHARE')).toEqual([]);
}

describe('assembleUnit', () => {
  it('makes lessonCount core lessons that conform', () => {
    const args = unitInput(10, 2);
    const out = ok(args);
    expect(out.lessons.map((l) => l.lessonId)).toEqual(['u1.l1', 'u1.l2']);
    expect(out.lessons.map((l) => l.order)).toEqual([1, 2]);
    conforms(args, out);
  });

  it('splits the items over the lessons in plan order', () => {
    const out = ok(unitInput(10, 2));
    const introduced = out.lessons.map((l) =>
      l.exerciseIds.flatMap((id) => out.exercises.find((e) => e.exerciseId === id)!.introduces),
    );
    expect(introduced).toEqual([
      ['li.0', 'li.1', 'li.2', 'li.3', 'li.4'],
      ['li.5', 'li.6', 'li.7', 'li.8', 'li.9'],
    ]);
  });

  it('opens each lesson with its introductions, then recognition before recall', () => {
    const out = ok(unitInput(10, 2));
    const byId = new Map(out.exercises.map((e) => [e.exerciseId, e]));
    for (const l of out.lessons) {
      const list = l.exerciseIds.map((id) => byId.get(id)!);
      const firstNonIntro = list.findIndex((e) => e.introduces.length === 0);
      expect(list.slice(firstNonIntro).every((e) => e.introduces.length === 0)).toBe(true);
      const rest = list.slice(firstNonIntro);
      const firstRecall = rest.findIndex((e) => demandOf(e.type) !== 'recognition');
      if (firstRecall >= 0) {
        expect(rest.slice(firstRecall).every((e) => demandOf(e.type) !== 'recognition')).toBe(true);
      }
    }
  });

  it('passes audio through: with audio false, nothing depends on hearing', () => {
    const out = ok(unitInput(10, 2, { audio: false }));
    expect(out.exercises.some((e) => e.type === 'typeWhatYouHear')).toBe(false);
  });

  it('returns NOT_ENOUGH_SOURCES rather than a shorter unit', () => {
    const r = assembleUnit(unitInput(3, 4));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.map((e) => e.code)).toContain('NOT_ENOUGH_SOURCES');
  });

  it('returns NOT_ENOUGH_SOURCES when a plan item has no approved learning item', () => {
    const args = unitInput(10, 2);
    const r = assembleUnit({
      ...args,
      unit: { ...args.unit, targetItems: [...args.unit.targetItems, 'li.missing'] },
    });
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.error).toContainEqual(
        expect.objectContaining({ code: 'NOT_ENOUGH_SOURCES', learningItemId: 'li.missing' }),
      );
  });

  it('is deterministic whatever the order of its inputs', () => {
    const args = unitInput(10, 2);
    const a = ok(args);
    const b = ok({
      ...args,
      sentences: shuffled(args.sentences, 7),
      templates: shuffled(args.templates, 3),
      pool: shuffled(args.pool, 5),
      learningItems: shuffled(args.learningItems, 9),
    });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it('with recycled items, each core lesson reaches the recycling share (minimal FR-104 placement)', () => {
    // Unit u2: five own items; its sentences pair each own item with an earlier one.
    const base = unitInput(10, 1);
    const own = base.learningItems.slice(5).map((li) => ({ ...li, unitId: 'u2' }));
    const earlier = base.learningItems.slice(0, 5);
    const sentences = own.map((li, i) => ({
      ...base.sentences[i]!,
      sentenceId: `r${i}`,
      unitId: 'u2',
      learningItemIds: [li.learningItemId, earlier[i]!.learningItemId],
      targetItemId: `t.s${i}`,
      meaningItemId: `m.s${i}`,
      targetTileItemIds: [li.formItemIds[0]!, earlier[i]!.formItemIds[0]!],
    }));
    const texts: Record<string, string> = { ...base.texts };
    for (const [i, s] of sentences.entries()) {
      texts[`t.s${i}`] = texts[s.targetTileItemIds[0]!]! + texts[s.targetTileItemIds[1]!]!;
    }
    const args: AssembleArgs = {
      ...base,
      texts,
      unit: {
        unitId: 'u2',
        lessonCount: 1,
        targetItems: own.map((li) => li.learningItemId),
        recycledItems: earlier.map((li) => li.learningItemId),
      },
      learningItems: [...earlier, ...own],
      sentences,
    };
    const out = ok(args);
    const byId = new Map(out.exercises.map((e) => [e.exerciseId, e]));
    const ids = out.lessons[0]!.exerciseIds;
    const earlierIds = new Set(earlier.map((li) => li.learningItemId));
    const recycling = ids.filter((id) => byId.get(id)!.practises.some((p) => earlierIds.has(p)));
    expect(recycling.length * 10).toBeGreaterThanOrEqual(ids.length * 3);
  });

  it('NOT_ENOUGH_RECYCLING when the sources cannot reach the share', () => {
    const base = unitInput(10, 1);
    const r = assembleUnit({ ...base, unit: { ...base.unit, recycledItems: ['li.other'] } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.map((e) => e.code)).toContain('NOT_ENOUGH_RECYCLING');
  });

  it('property: any conforming plan unit gives conforming lessons', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 0, max: 6 }),
        fc.boolean(),
        (lessons, extra, audio) => {
          const args = unitInput(lessons * 5 + extra, lessons, { audio });
          const r = assembleUnit(args);
          if (!r.ok) return r.error.every((e) => e.code === 'NOT_ENOUGH_SOURCES');
          conforms(args, r.value);
          return true;
        },
      ),
      { numRuns: 40 },
    );
  });
});
