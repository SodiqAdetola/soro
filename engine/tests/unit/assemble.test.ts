// T255 (TDD): assembleUnit (contracts/engine-api.md "Exercise generation"; FR-004, FR-071, FR-096).
// It splits a plan unit's items and sentences over its core lessons in plan order, opens each
// lesson by introducing its new items, then moves from recognition to recall; each core lesson has
// 10–15 exercises, at least 10 of them not speaking; it passes `audio` through, and returns
// NOT_ENOUGH_SOURCES rather than a shorter unit. Run with zz-synthetic (segmentation none).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkCurriculum,
  demandOf,
  type Exercise,
  type LearningItem,
  type Sentence,
} from '@soro/content-schema';
import {
  assembleJumpAhead,
  assembleSectionReview,
  assembleUnit,
  type AssembleArgs,
} from '../../src/generate/assemble.ts';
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
    earlierUnits: [],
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
  for (const l of out.lessons.filter((x) => x.kind === 'core')) {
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
            {
              unitId: args.unit.unitId,
              order: 1,
              tipIds: [],
              keyPhraseIds: [args.unit.targetItems[0]!],
              lessons: out.lessons.map((l) => l.lessonId),
              reviewLessonId: out.lessons.at(-1)!.lessonId,
            },
          ],
        },
      ],
    },
    out.lessons,
    out.exercises,
    [...args.learningItems],
    [],
  );
  // A lone unit has no section review node, and is shorter than a real one.
  const ignored = new Set(['RECYCLE_SHARE', 'UNIT_SHAPE', 'SECTION_REVIEW_INVALID']);
  expect(v.filter((x) => !ignored.has(x.code))).toEqual([]);
}

describe('assembleUnit', () => {
  it('makes lessonCount core lessons that conform', () => {
    const args = unitInput(10, 2);
    const out = ok(args);
    // The review node comes last (FR-093).
    expect(out.lessons.map((l) => l.lessonId)).toEqual(['u1.l1', 'u1.l2', 'u1.review']);
    expect(out.lessons.map((l) => l.order)).toEqual([1, 2, 3]);
    expect(out.lessons.map((l) => l.kind)).toEqual(['core', 'core', 'review']);
    conforms(args, out);
  });

  it('splits the items over the lessons in plan order', () => {
    const out = ok(unitInput(10, 2));
    const introduced = out.lessons
      .slice(0, 2)
      .map((l) =>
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
    for (const l of out.lessons.filter((x) => x.kind === 'core')) {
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
      earlierUnits: [{ unitId: 'u1', targetItems: earlier.map((li) => li.learningItemId) }],
      learningItems: [...earlier, ...own],
      sentences,
    };
    const out = ok(args);
    const byId = new Map(out.exercises.map((e) => [e.exerciseId, e]));
    const ids = out.lessons[0]!.exerciseIds;
    const earlierIds = new Set(earlier.map((li) => li.learningItemId));
    const recycling = ids.filter((id) => byId.get(id)!.practises.some((p) => earlierIds.has(p)));
    expect(recycling.length * 10).toBeGreaterThanOrEqual(ids.length * 3);
    // The review pool holds no other unit's items: the device brings those back (T272).
    const review = out.lessons.find((l) => l.kind === 'review')!;
    for (const id of review.exerciseIds) {
      expect(byId.get(id)!.practises.some((p) => earlierIds.has(p))).toBe(false);
    }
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

// T272 (TDD): review, section review and jump-ahead pools (contracts/engine-api.md "Exercise
// generation"; FR-095, FR-102, FR-103). Pools introduce nothing, cover what they must, keep to
// their limits and are deterministic.
describe('pools', () => {
  const byIdOf = (exercises: Exercise[]) => new Map(exercises.map((e) => [e.exerciseId, e]));

  describe('the unit review pool (assembleUnit)', () => {
    it('covers every unit item, introduces nothing, keeps to 60, presents 10 of at least 10 non-speaking', () => {
      for (const audio of [true, false]) {
        const args = unitInput(12, 2, { audio });
        const out = ok(args);
        const review = out.lessons.at(-1)!;
        expect(review).toMatchObject({
          lessonId: 'u1.review',
          kind: 'review',
          unitId: 'u1',
          presentCount: 10,
        });
        const byId = byIdOf(out.exercises);
        const pool = review.exerciseIds.map((id) => byId.get(id)!);
        expect(pool.length).toBeLessThanOrEqual(60);
        expect(pool.every((e) => e.introduces.length === 0)).toBe(true);
        const own = new Set(args.unit.targetItems);
        expect(pool.every((e) => e.practises.every((p) => own.has(p)))).toBe(true);
        const covered = new Set(pool.flatMap((e) => e.practises));
        expect([...own].filter((id) => !covered.has(id))).toEqual([]);
        expect(pool.filter((e) => !SPEAKING.has(e.type)).length).toBeGreaterThanOrEqual(10);
        // Never the same exercise as a core lesson's.
        const core = new Set(out.lessons.slice(0, -1).flatMap((l) => l.exerciseIds));
        expect(review.exerciseIds.some((id) => core.has(id))).toBe(false);
      }
    });

    it('keeps to 60 for a large unit', () => {
      const out = ok(unitInput(30, 6));
      expect(out.lessons.at(-1)!.exerciseIds).toHaveLength(60);
    });
  });

  /** Two units of one section: u1 has items 0–5, u2 items 6–11. */
  function twoUnits(audio = true) {
    const base = unitInput(12, 1, { audio });
    const unitOf = (i: number) => (i < 6 ? 'u1' : 'u2');
    const learningItems = base.learningItems.map((li, i) => ({ ...li, unitId: unitOf(i) }));
    // Each sentence belongs to the later of its two items' units.
    const sentences = base.sentences.map((s, i) => ({ ...s, unitId: unitOf(i + 1) }));
    const units = [
      { unitId: 'u1', targetItems: learningItems.slice(0, 6).map((l) => l.learningItemId) },
      { unitId: 'u2', targetItems: learningItems.slice(6).map((l) => l.learningItemId) },
    ];
    const { unit: _u, ...rest } = base;
    return { ...rest, learningItems, sentences, units };
  }

  describe('assembleSectionReview', () => {
    const run = (questions = 20, audio = true) => {
      const { units, ...rest } = twoUnits(audio);
      return {
        units,
        r: assembleSectionReview({ ...rest, section: { sectionId: 's1' }, units, questions }),
      };
    };

    it('covers every item of the section, introduces nothing, keeps to 120, presents questions', () => {
      const { units, r } = run();
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      const { lesson, exercises } = r.value;
      expect(lesson).toMatchObject({
        lessonId: 's1.review',
        kind: 'sectionReview',
        sectionId: 's1',
        presentCount: 20,
      });
      expect(lesson.unitId).toBeUndefined();
      const byId = byIdOf(exercises);
      const pool = lesson.exerciseIds.map((id) => byId.get(id)!);
      expect(pool.length).toBeLessThanOrEqual(120);
      expect(pool.every((e) => e.introduces.length === 0)).toBe(true);
      const items = new Set(units.flatMap((u) => u.targetItems));
      const covered = new Set(pool.flatMap((e) => e.practises));
      expect([...items].filter((id) => !covered.has(id))).toEqual([]);
      expect(pool.every((e) => e.practises.every((p) => items.has(p)))).toBe(true);
      expect(pool.filter((e) => !SPEAKING.has(e.type)).length).toBeGreaterThanOrEqual(20);
    });

    it('is deterministic whatever the order of its inputs', () => {
      const { units, ...rest } = twoUnits();
      const a = assembleSectionReview({
        ...rest,
        section: { sectionId: 's1' },
        units,
        questions: 20,
      });
      const b = assembleSectionReview({
        ...rest,
        sentences: shuffled(rest.sentences, 4),
        pool: shuffled(rest.pool, 2),
        learningItems: shuffled(rest.learningItems, 6),
        section: { sectionId: 's1' },
        units,
        questions: 20,
      });
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    });

    it('NOT_ENOUGH_SOURCES when it cannot hold questions non-speaking exercises', () => {
      const { units, ...rest } = twoUnits();
      const tiny = [{ unitId: 'u1', targetItems: units[0]!.targetItems.slice(0, 1) }];
      const r = assembleSectionReview({
        ...rest,
        section: { sectionId: 's1' },
        units: tiny,
        questions: 20,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.map((e) => e.code)).toContain('NOT_ENOUGH_SOURCES');
    });
  });

  describe('assembleJumpAhead', () => {
    const run = (questions = 20) => {
      const { units, ...rest } = twoUnits();
      return {
        units,
        r: assembleJumpAhead({
          ...rest,
          section: { sectionId: 's2' },
          earlierUnits: units,
          questions,
        }),
      };
    };

    it('is reading/writing only, over every earlier unit, introducing nothing, at most 120', () => {
      const { units, r } = run();
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      const { lesson, exercises } = r.value;
      expect(lesson).toMatchObject({
        lessonId: 's2.jump',
        kind: 'jumpAhead',
        sectionId: 's2',
        presentCount: 20,
      });
      const byId = byIdOf(exercises);
      const pool = lesson.exerciseIds.map((id) => byId.get(id)!);
      expect(pool.length).toBeGreaterThanOrEqual(20);
      expect(pool.length).toBeLessThanOrEqual(120);
      expect(pool.every((e) => e.modality === 'readWrite')).toBe(true);
      expect(pool.every((e) => e.introduces.length === 0)).toBe(true);
      const unitOf = new Map(units.flatMap((u) => u.targetItems.map((id) => [id, u.unitId])));
      const perUnit = new Map<string, number>();
      for (const e of pool) {
        expect(e.practises.every((p) => unitOf.has(p))).toBe(true);
        for (const u of new Set(e.practises.map((p) => unitOf.get(p)!))) {
          perUnit.set(u, (perUnit.get(u) ?? 0) + 1);
        }
      }
      expect([...perUnit.keys()].sort()).toEqual(['u1', 'u2']);
    });

    it('is deterministic, and its IDs never collide with the section review pool', () => {
      const a = run().r;
      const b = run().r;
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      if (a.ok)
        expect(a.value.lesson.exerciseIds.every((id) => id.startsWith('s2.jump.'))).toBe(true);
    });

    it('NOT_ENOUGH_SOURCES when it cannot hold questions reading/writing exercises', () => {
      const r = run(1000).r;
      expect(r.ok).toBe(false);
    });
  });
});

// T295 (TDD): planned recycling in generation (contracts/engine-api.md "Exercise generation";
// FR-104, SC-037). assembleUnit places the sentences that use the plan's recycled items, in plan
// order, over its core lessons, so each reaches 30% of exercises on earlier units' items.
describe('planned recycling (T295)', () => {
  /** Unit u2 with 10 own items over `lessons` lessons; its recycling sentences each pair one of
   * the FIRST lesson's own items with an earlier item, so where they go is up to placement. */
  function recyclingUnit(lessons: number, recycled = 5) {
    const base = unitInput(16, 1);
    const earlier = base.learningItems.slice(0, 6);
    const own = base.learningItems.slice(6).map((li) => ({ ...li, unitId: 'u2' }));
    const texts: Record<string, string> = { ...base.texts };
    // The unit's own sentences: consecutive own pairs.
    const ownSentences = own.slice(0, -1).map((li, i) => {
      const next = own[i + 1]!;
      texts[`t.o${i}`] = texts[li.formItemIds[0]!]! + texts[next.formItemIds[0]!]!;
      texts[`m.o${i}`] = `test own ${i}`;
      return {
        ...base.sentences[0]!,
        sentenceId: `o${i}`,
        unitId: 'u2',
        targetItemId: `t.o${i}`,
        meaningItemId: `m.o${i}`,
        learningItemIds: [li.learningItemId, next.learningItemId],
        targetTileItemIds: [li.formItemIds[0]!, next.formItemIds[0]!],
      };
    });
    const recycledIds = earlier.slice(0, recycled).map((li) => li.learningItemId);
    const recycling = recycledIds.flatMap((rid, k) =>
      [0, 1].map((j) => {
        const mine = own[j]!;
        const other = earlier[k]!;
        const id = `r${k}${j}`;
        texts[`t.${id}`] = texts[mine.formItemIds[0]!]! + texts[other.formItemIds[0]!]!;
        texts[`m.${id}`] = `test recycling ${k} ${j}`;
        return {
          ...base.sentences[0]!,
          sentenceId: id,
          unitId: 'u2',
          targetItemId: `t.${id}`,
          meaningItemId: `m.${id}`,
          learningItemIds: [mine.learningItemId, rid],
          targetTileItemIds: [mine.formItemIds[0]!, other.formItemIds[0]!],
        };
      }),
    );
    const clips = Object.fromEntries(
      Object.keys(texts)
        .filter((k) => k.startsWith('t.'))
        .map((k) => [k, `${k}.clip`]),
    );
    const args: AssembleArgs = {
      ...base,
      texts,
      clips,
      unit: {
        unitId: 'u2',
        lessonCount: lessons,
        targetItems: own.map((li) => li.learningItemId),
        recycledItems: recycledIds,
      },
      earlierUnits: [{ unitId: 'u1', targetItems: earlier.map((li) => li.learningItemId) }],
      learningItems: [...earlier, ...own],
      sentences: [...ownSentences, ...recycling],
    };
    return { args, earlierIds: new Set(earlier.map((li) => li.learningItemId)) };
  }
  const shares = (out: ReturnType<typeof ok>, earlierIds: Set<string>) => {
    const byId = new Map(out.exercises.map((e) => [e.exerciseId, e]));
    return out.lessons
      .filter((l) => l.kind === 'core')
      .map((l) => {
        const n = l.exerciseIds.filter((id) =>
          byId.get(id)!.practises.some((p) => earlierIds.has(p)),
        ).length;
        return n / l.exerciseIds.length;
      });
  };

  it('every core lesson reaches 30% when the sources allow, though the sentences could all go first', () => {
    for (const lessons of [2, 3]) {
      const { args, earlierIds } = recyclingUnit(lessons);
      const out = ok(args);
      for (const share of shares(out, earlierIds)) expect(share).toBeGreaterThanOrEqual(0.3);
    }
  });

  it('places the recycled items in plan order: earlier lessons get the first ones', () => {
    const { args } = recyclingUnit(2);
    const out = ok(args);
    const byId = new Map(out.exercises.map((e) => [e.exerciseId, e]));
    const firstUse = (item: string) =>
      out.lessons.findIndex((l) =>
        l.exerciseIds.some((id) => byId.get(id)!.practises.includes(item)),
      );
    const order = args.unit.recycledItems.map(firstUse);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(order.at(-1)).toBe(1);
  });

  it('never introduces a recycled item again', () => {
    const { args } = recyclingUnit(3);
    const out = ok(args);
    const recycled = new Set(args.unit.recycledItems);
    expect(out.exercises.some((e) => e.introduces.some((i) => recycled.has(i)))).toBe(false);
  });

  it("leaves the course's first unit untouched: no recycled items, no earlier units", () => {
    const args = unitInput(10, 2);
    expect(JSON.stringify(ok({ ...args, earlierUnits: [] }))).toBe(JSON.stringify(ok(args)));
  });

  it('is deterministic whatever the order of its inputs', () => {
    const { args } = recyclingUnit(3);
    const a = ok(args);
    const b = ok({
      ...args,
      sentences: shuffled(args.sentences, 11),
      learningItems: shuffled(args.learningItems, 2),
    });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it('NOT_ENOUGH_RECYCLING when the unit together cannot reach the share', () => {
    const { args } = recyclingUnit(3, 1);
    const one = { ...args, sentences: args.sentences.filter((s) => s.sentenceId !== 'r01') };
    const r = assembleUnit(one);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.map((e) => e.code)).toContain('NOT_ENOUGH_RECYCLING');
  });

  it('only items of earlierUnits count as earlier', () => {
    const { args } = recyclingUnit(2);
    const r = assembleUnit({ ...args, earlierUnits: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.map((e) => e.code)).toContain('NOT_ENOUGH_RECYCLING');
  });
});
