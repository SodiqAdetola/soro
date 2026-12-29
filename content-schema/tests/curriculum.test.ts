// T195 (TDD): the teach-before-test check (data-model.md "Teach-before-test check"; FR-069 to
// FR-072; SC-024). Every case runs over a Yoruba-shaped fixture and over `zz-synthetic` data, and
// must give identical results (FR-051): checkCurriculum reads no language code or profile.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkCurriculum,
  RECYCLE_MIN_SHARE,
  type CurriculumInput,
  type Violation,
} from '../src/curriculum.ts';
import { clone, conformingCourse } from './curriculum-fixtures.ts';

const PREFIXES = ['yo', 'zz-synthetic'] as const;

const run = (c: CurriculumInput) =>
  checkCurriculum(c.course, c.lessons, c.exercises, c.learningItems, c.tips);
/** As `soro pack build` runs it: with sentences and the spine, so the build-only codes run. */
const runBuild = (c: ReturnType<typeof conformingCourse>) =>
  checkCurriculum(c.course, c.lessons, c.exercises, c.learningItems, c.tips, {
    sentences: c.sentences,
    spine: c.spine,
  });
const codes = (v: Violation[]) => v.map((x) => x.code);
/** Violations that fail the build; warnings (UNIT_SHAPE, a lesson's RECYCLE_SHARE) left out. */
const errorsOf = (v: Violation[]) => v.filter((x) => x.severity !== 'warning');
const exercise = (c: CurriculumInput, id: string) => c.exercises.find((e) => e.exerciseId === id)!;
const item = (c: CurriculumInput, id: string) =>
  c.learningItems.find((l) => l.learningItemId === id)!;

/** Strips the prefix from learning item IDs so results from both fixtures can be compared. */
const neutral = (v: Violation[], prefix: string) =>
  v.map((x) =>
    x.learningItemId ? { ...x, learningItemId: x.learningItemId.replace(`${prefix}.`, '') } : x,
  );

describe.each(PREFIXES)('checkCurriculum over %s data', (prefix) => {
  const li = (n: string) => `${prefix}.li.${n}`;

  it('passes a conforming course with no violations (SC-024: no false rejections)', () => {
    expect(errorsOf(run(conformingCourse(prefix)))).toEqual([]);
  });

  it('LEARNING_ITEM_UNKNOWN: an exercise, prerequisite or Tip names a missing item', () => {
    const c = conformingCourse(prefix);
    exercise(c, 'l1.e3').practises.push(li('nope'));
    item(c, li('b')).prerequisites.push(li('ghost'));
    c.tips[0]!.explainsLearningItemIds!.push(li('phantom'));
    const v = run(c);
    expect(v).toContainEqual({
      code: 'LEARNING_ITEM_UNKNOWN',
      lessonId: 'l1',
      exerciseId: 'l1.e3',
      learningItemId: li('nope'),
    });
    expect(v).toContainEqual({ code: 'LEARNING_ITEM_UNKNOWN', learningItemId: li('ghost') });
    expect(v).toContainEqual({
      code: 'LEARNING_ITEM_UNKNOWN',
      tipId: 'tip1',
      learningItemId: li('phantom'),
    });
  });

  it('PREREQUISITE_CYCLE: prerequisites form a cycle', () => {
    const c = conformingCourse(prefix);
    item(c, li('a')).prerequisites.push(li('b')); // a → b → a
    const v = run(c).filter((x) => x.code === 'PREREQUISITE_CYCLE');
    expect(v.map((x) => x.learningItemId).sort()).toEqual([li('a'), li('b')]);
  });

  it('PREREQUISITE_LATER_UNIT: a prerequisite from a later unit is rejected', () => {
    const c = conformingCourse(prefix);
    item(c, li('c')).prerequisites.push(li('g')); // c (u2) needs g (u3)
    expect(run(c)).toContainEqual({ code: 'PREREQUISITE_LATER_UNIT', learningItemId: li('c') });
  });

  it('allows a prerequisite from an earlier unit or the same unit', () => {
    const c = conformingCourse(prefix);
    // g (u3) already needs b (u1) and c (u2); b (u1) needs a (u1).
    expect(codes(run(c))).not.toContain('PREREQUISITE_LATER_UNIT');
  });

  it('NOT_INTRODUCED: an item practised but never introduced', () => {
    const c = conformingCourse(prefix);
    exercise(c, 'l1.e2').introduces = [];
    const v = run(c);
    expect(v).toContainEqual({
      code: 'NOT_INTRODUCED',
      lessonId: 'l1',
      exerciseId: 'l1.e2',
      learningItemId: li('b'),
    });
  });

  it('USED_BEFORE_INTRODUCTION: practised before the introducing exercise', () => {
    const c = conformingCourse(prefix);
    const l1 = c.lessons[0]!;
    l1.exerciseIds = ['l1.e3', 'l1.e1', 'l1.e2', 'l1.e4']; // typeTranslation of a comes first
    expect(run(c)).toContainEqual({
      code: 'USED_BEFORE_INTRODUCTION',
      lessonId: 'l1',
      exerciseId: 'l1.e3',
      learningItemId: li('a'),
    });
  });

  it('USED_BEFORE_INTRODUCTION across units: a later unit introduces what an earlier one uses', () => {
    const c = conformingCourse(prefix);
    exercise(c, 'l1.e4').practises.push(li('c')); // c is introduced in u2
    expect(run(c)).toContainEqual({
      code: 'USED_BEFORE_INTRODUCTION',
      lessonId: 'l1',
      exerciseId: 'l1.e4',
      learningItemId: li('c'),
    });
  });

  it('PREREQUISITE_NOT_TAUGHT: introduced before a prerequisite is introduced', () => {
    const c = conformingCourse(prefix);
    // b needs a; introduce b in l1.e1 instead, before a.
    const e1 = exercise(c, 'l1.e1');
    const e2 = exercise(c, 'l1.e2');
    e1.practises = [li('b')];
    e1.introduces = [li('b')];
    e2.practises = [li('a'), li('b')];
    e2.introduces = [li('a')];
    expect(run(c)).toContainEqual({
      code: 'PREREQUISITE_NOT_TAUGHT',
      lessonId: 'l1',
      exerciseId: 'l1.e1',
      learningItemId: li('b'),
    });
  });

  it('INTRODUCED_TWICE: two exercises introduce the same item', () => {
    const c = conformingCourse(prefix);
    exercise(c, 'l1.e2').introduces.push(li('a'));
    expect(run(c)).toContainEqual({
      code: 'INTRODUCED_TWICE',
      lessonId: 'l1',
      exerciseId: 'l1.e2',
      learningItemId: li('a'),
    });
  });

  it.each([
    ['a listening recognition exercise', 'chooseWhatYouHear', 'listening'],
    ['a speaking exercise', 'readAloud', 'speaking'],
    ['a recall exercise', 'typeTranslation', 'readWrite'],
    ['a build exercise', 'wordBankBuild', 'readWrite'],
  ] as const)('INTRODUCTION_NOT_RECOGNITION: an introduction in %s', (_label, type, modality) => {
    const c = conformingCourse(prefix);
    Object.assign(exercise(c, 'l1.e1'), { type, modality });
    expect(run(c)).toContainEqual({
      code: 'INTRODUCTION_NOT_RECOGNITION',
      lessonId: 'l1',
      exerciseId: 'l1.e1',
      learningItemId: li('a'),
    });
  });

  it('INTRODUCTION_OUTSIDE_UNIT: introduced outside its introducing unit', () => {
    const c = conformingCourse(prefix);
    item(c, li('c')).unitId = 'u1'; // c is introduced in l2 (u2)
    item(c, li('c')).prerequisites = [];
    expect(run(c)).toContainEqual({
      code: 'INTRODUCTION_OUTSIDE_UNIT',
      lessonId: 'l2',
      exerciseId: 'l2.e1',
      learningItemId: li('c'),
    });
  });

  it('CEFR_ORDER: a section level lower than an earlier section', () => {
    const c = conformingCourse(prefix);
    c.course.sections[1]!.cefrLevel = 'A1';
    c.course.sections[0]!.cefrLevel = 'A2';
    expect(run(c)).toContainEqual({ code: 'CEFR_ORDER', sectionId: 's2' });
  });

  it('CEFR_ORDER follows section order, not array order, and allows equal levels', () => {
    const c = conformingCourse(prefix);
    c.course.sections.reverse(); // still s1 (A1, order 1) before s2 (A2, order 2)
    expect(errorsOf(run(c))).toEqual([]);
    c.course.sections[0]!.cefrLevel = 'A1';
    expect(codes(run(c))).not.toContain('CEFR_ORDER');
  });

  it('TIP_INVALID: the unit does not list the Tip, or a unit lists a missing Tip', () => {
    const a = conformingCourse(prefix);
    a.course.sections[0]!.units[0]!.tipIds = [];
    expect(run(a)).toContainEqual({ code: 'TIP_INVALID', tipId: 'tip1' });
    const b = conformingCourse(prefix);
    b.course.sections[0]!.units[1]!.tipIds = ['tip-missing'];
    expect(run(b)).toContainEqual({ code: 'TIP_INVALID', tipId: 'tip-missing' });
  });

  it('TIP_INVALID: no blocks or more than six', () => {
    const a = conformingCourse(prefix);
    a.tips[0]!.blocks = [];
    expect(run(a)).toContainEqual({ code: 'TIP_INVALID', tipId: 'tip1' });
    const b = conformingCourse(prefix);
    b.tips[0]!.blocks = Array.from({ length: 7 }, (_, i) => ({
      kind: 'explanation' as const,
      itemId: `x${i}`,
    }));
    expect(run(b)).toContainEqual({ code: 'TIP_INVALID', tipId: 'tip1' });
  });

  it('PRACTISES_MISSING: an exercise practises nothing in a course that declares items', () => {
    const c = conformingCourse(prefix);
    exercise(c, 'l1.e4').practises = [];
    expect(run(c)).toContainEqual({
      code: 'PRACTISES_MISSING',
      lessonId: 'l1',
      exerciseId: 'l1.e4',
    });
  });

  it('a course with no learning items needs no practises', () => {
    const c = conformingCourse(prefix);
    c.learningItems = [];
    c.tips[0]!.explainsLearningItemIds = [];
    for (const e of c.exercises) {
      e.practises = [];
      e.introduces = [];
    }
    expect(errorsOf(run(c))).toEqual([]);
  });

  describe('replacement exercises', () => {
    it('are checked at the position of the exercise they replace', () => {
      const c = conformingCourse(prefix);
      // The replacement practises g, introduced only in u3: it is used too early at l2.e3.
      exercise(c, 'l2.r3').practises.push(li('g'));
      expect(run(c)).toContainEqual({
        code: 'USED_BEFORE_INTRODUCTION',
        lessonId: 'l2',
        exerciseId: 'l2.r3',
        learningItemId: li('g'),
      });
    });

    it('are not reported as missing from a lesson', () => {
      expect(codes(errorsOf(run(conformingCourse(prefix))))).toEqual([]);
    });
  });

  it('reports each violation once, in course order', () => {
    const c = conformingCourse(prefix);
    c.lessons[0]!.exerciseIds = ['l1.e3', 'l1.e4', 'l1.e1', 'l1.e2'];
    const v = run(c).filter((x) => x.code === 'USED_BEFORE_INTRODUCTION');
    expect(v.map((x) => [x.exerciseId, x.learningItemId])).toEqual([
      ['l1.e3', li('a')],
      ['l1.e4', li('a')],
      ['l1.e4', li('b')],
    ]);
  });
});

describe('language independence (FR-051)', () => {
  const mutations: [string, (c: CurriculumInput, li: (n: string) => string) => void][] = [
    ['conforming', () => {}],
    ['early use', (c) => (c.lessons[0]!.exerciseIds = ['l1.e3', 'l1.e1', 'l1.e2', 'l1.e4'])],
    ['cycle', (c, li) => item(c, li('a')).prerequisites.push(li('g'))],
    ['twice', (c, li) => exercise(c, 'l3.e1').introduces.push(li('c'))],
  ];
  it.each(mutations)('gives identical results for both fixtures: %s', (_name, mutate) => {
    const results = PREFIXES.map((p) => {
      const c = conformingCourse(p);
      mutate(c, (n) => `${p}.li.${n}`);
      return neutral(run(c), p);
    });
    expect(results[0]).toEqual(results[1]);
  });
});

describe('property: moving a use ahead of its introduction is caught', () => {
  const RECALL = ['typeTranslation', 'typeMissingWord', 'wordBankBuild'] as const;
  const RECOGNITION = ['chooseTranslation', 'selectMissingWord', 'matchPicture', 'matchPairs'];

  /** A random conforming course: each unit introduces its items with recognition exercises,
   * then practises items already introduced in it or earlier units. */
  const arbCourse = fc
    .array(
      fc.record({
        items: fc.integer({ min: 1, max: 3 }),
        uses: fc.array(fc.tuple(fc.nat(), fc.nat(), fc.nat()), { minLength: 1, maxLength: 6 }),
      }),
      { minLength: 1, maxLength: 4 },
    )
    .map((units) => {
      const c: CurriculumInput = {
        course: {
          sections: [
            { sectionId: 's1', order: 1, cefrLevel: 'A1', reviewLessonId: 'sr', units: [] },
          ],
        },
        lessons: [],
        exercises: [],
        learningItems: [],
        tips: [],
      };
      const known: string[] = [];
      units.forEach((u, ui) => {
        const unitId = `u${ui}`;
        const lessonId = `l${ui}`;
        c.course.sections[0]!.units.push({
          unitId,
          order: ui + 1,
          tipIds: [],
          keyPhraseIds: [`li.${ui}.0`],
          lessons: [lessonId, `r${ui}`],
          reviewLessonId: `r${ui}`,
        });
        const ids: string[] = [];
        for (let k = 0; k < u.items; k++) {
          const id = `li.${ui}.${k}`;
          c.learningItems.push({ learningItemId: id, kind: 'phrase', unitId, prerequisites: [] });
          const exId = `${lessonId}.i${k}`;
          c.exercises.push({
            exerciseId: exId,
            type: RECOGNITION[k % RECOGNITION.length] as 'chooseTranslation',
            modality: 'readWrite',
            practises: [id],
            introduces: [id],
          });
          ids.push(exId);
          known.push(id);
        }
        u.uses.forEach(([a, b, t], k) => {
          const exId = `${lessonId}.p${k}`;
          const practises = [...new Set([known[a % known.length]!, known[b % known.length]!])];
          c.exercises.push({
            exerciseId: exId,
            type: RECALL[t % RECALL.length]!,
            modality: 'readWrite',
            practises,
            introduces: [],
          });
          ids.push(exId);
        });
        c.lessons.push({ lessonId, unitId, exerciseIds: ids });
        // The review node: one exercise over all of the unit's items.
        const own = c.learningItems.filter((l) => l.unitId === unitId).map((l) => l.learningItemId);
        c.exercises.push({
          exerciseId: `r${ui}.e`,
          type: 'typeTranslation',
          modality: 'readWrite',
          practises: own,
          introduces: [],
        });
        c.lessons.push({ lessonId: `r${ui}`, kind: 'review', unitId, exerciseIds: [`r${ui}.e`] });
      });
      c.exercises.push({
        exerciseId: 'sr.e',
        type: 'typeTranslation',
        modality: 'readWrite',
        practises: [...known],
        introduces: [],
      });
      c.lessons.push({
        lessonId: 'sr',
        kind: 'sectionReview',
        sectionId: 's1',
        exerciseIds: ['sr.e'],
      });
      return c;
    });

  it('generated courses conform', () => {
    // Random uses need not recycle earlier items; recycling has its own tests (T294).
    fc.assert(
      fc.property(
        arbCourse,
        (c) => errorsOf(run(c)).filter((v) => v.code !== 'RECYCLE_SHARE').length === 0,
      ),
    );
  });

  it('moving any practising exercise before the introduction yields USED_BEFORE_INTRODUCTION', () => {
    fc.assert(
      fc.property(arbCourse, fc.nat(), fc.nat(), (c, pick, itemPick) => {
        // Core lessons' uses only: pools come after every introduction in their unit.
        const uses = c.exercises.filter(
          (e) => e.introduces.length === 0 && /^l\d+\.p/.test(e.exerciseId),
        );
        const use = uses[pick % uses.length]!;
        const target = use.practises[itemPick % use.practises.length]!;
        const intro = c.exercises.find((e) => e.introduces.includes(target))!;
        const mutated = clone(c);
        for (const l of mutated.lessons) {
          l.exerciseIds = l.exerciseIds.filter((id) => id !== use.exerciseId);
        }
        const host = mutated.lessons.find((l) => l.exerciseIds.includes(intro.exerciseId))!;
        host.exerciseIds.splice(host.exerciseIds.indexOf(intro.exerciseId), 0, use.exerciseId);
        return run(mutated).some(
          (v) =>
            v.code === 'USED_BEFORE_INTRODUCTION' &&
            v.exerciseId === use.exerciseId &&
            v.learningItemId === target,
        );
      }),
    );
  });
});

// T263 (TDD): goals, scenarios, spine order and useful phrases first (FR-087 to FR-089, FR-091).
describe.each(PREFIXES)('curriculum design codes over %s data', (prefix) => {
  const li = (n: string) => `${prefix}.li.${n}`;
  const unit = (c: ReturnType<typeof conformingCourse>, id: string) =>
    c.course.sections.flatMap((s) => s.units).find((u) => u.unitId === id)!;

  it('passes a conforming course with sentences and the spine', () => {
    expect(errorsOf(runBuild(conformingCourse(prefix)))).toEqual([]);
  });

  describe('build-only codes', () => {
    it('SPINE_UNIT_UNKNOWN: a unit names no spine unit, or the course names another spine', () => {
      const c = conformingCourse(prefix);
      unit(c, 'u2').spineUnitId = 'nope';
      expect(runBuild(c)).toContainEqual(
        expect.objectContaining({ code: 'SPINE_UNIT_UNKNOWN', sectionId: 's1' }),
      );
      expect(codes(run(c))).not.toContain('SPINE_UNIT_UNKNOWN');
      const d = conformingCourse(prefix);
      d.course.spineId = 'other';
      expect(codes(runBuild(d))).toContain('SPINE_UNIT_UNKNOWN');
    });

    it('SPINE_UNIT_TWICE: two units name the same spine unit', () => {
      const c = conformingCourse(prefix);
      unit(c, 'u2').spineUnitId = 'cx.u1';
      expect(codes(runBuild(c))).toContain('SPINE_UNIT_TWICE');
    });

    it('SPINE_ORDER: units out of spine order, a spine unit skipped, or another level', () => {
      const c = conformingCourse(prefix);
      unit(c, 'u1').order = 2;
      unit(c, 'u2').order = 1;
      expect(codes(runBuild(c))).toContain('SPINE_ORDER');
      const d = conformingCourse(prefix);
      d.course.sections[1]!.cefrLevel = 'A1';
      expect(codes(runBuild(d))).toContain('SPINE_ORDER');
      const e = conformingCourse(prefix);
      unit(e, 'u2').spineUnitId = 'cx.u3';
      expect(codes(runBuild(e))).toContain('SPINE_ORDER');
    });

    it('ITEM_WITHOUT_SENTENCE: a word used in no sentence of its introducing unit', () => {
      const c = conformingCourse(prefix);
      c.sentences = [{ sentenceId: 's3', unitId: 'u3', learningItemIds: [li('c')] }];
      expect(runBuild(c)).toContainEqual(
        expect.objectContaining({ code: 'ITEM_WITHOUT_SENTENCE', learningItemId: li('g') }),
      );
      expect(codes(run(c))).not.toContain('ITEM_WITHOUT_SENTENCE');
      // Heard inside a longer item's form in one of the unit's sentences, it is used.
      const inside = conformingCourse(prefix);
      const uses = new Map(inside.sentences.map((s) => [s.sentenceId, [li('g')]]));
      inside.sentences = inside.sentences.map((s) => ({
        ...s,
        learningItemIds: s.learningItemIds.filter((id) => id !== li('g')),
      }));
      const build = (alsoUses?: typeof uses) =>
        codes(
          checkCurriculum(
            inside.course,
            inside.lessons,
            inside.exercises,
            inside.learningItems,
            inside.tips,
            { sentences: inside.sentences, spine: inside.spine, ...(alsoUses ? { alsoUses } : {}) },
          ),
        );
      expect(build()).toContain('ITEM_WITHOUT_SENTENCE');
      expect(build(uses)).not.toContain('ITEM_WITHOUT_SENTENCE');
      // A phrase needs no sentence.
      const d = conformingCourse(prefix);
      item(d, li('g')).kind = 'phrase';
      d.sentences = [];
      expect(codes(runBuild(d))).not.toContain('ITEM_WITHOUT_SENTENCE');
    });

    it('SENTENCE_ITEM_LATER: a sentence uses an item from a later unit', () => {
      const c = conformingCourse(prefix);
      c.sentences.push({ sentenceId: 's2', unitId: 'u2', learningItemIds: [li('c'), li('g')] });
      expect(runBuild(c)).toContainEqual(
        expect.objectContaining({ code: 'SENTENCE_ITEM_LATER', learningItemId: li('g') }),
      );
    });

    it('SENTENCE_ITEM_LATER: an exercise uses a sentence before all its items are introduced', () => {
      const c = conformingCourse(prefix);
      c.sentences[0]!.unitId = 'u2';
      c.sentences[0]!.learningItemIds = [li('c')];
      c.sentences.push({ sentenceId: 'sg', unitId: 'u3', learningItemIds: [li('g')] });
      exercise(c, 'l2.e2').generated = { sentenceId: 'sg' };
      expect(runBuild(c)).toContainEqual(
        expect.objectContaining({ code: 'SENTENCE_ITEM_LATER', exerciseId: 'l2.e2' }),
      );
    });
  });

  describe('useful phrases first (also in content verify)', () => {
    it('PHRASES_FIRST: the first item introduced is not a phrase', () => {
      const c = conformingCourse(prefix);
      item(c, li('a')).kind = 'word';
      c.sentences.push({ sentenceId: 's1', unitId: 'u1', learningItemIds: [li('a')] });
      expect(codes(run(c))).toContain('PHRASES_FIRST');
    });

    it('PHRASES_FIRST: fewer than half of the first unit are phrases', () => {
      const c = conformingCourse(prefix);
      // u1 introduces a and b; make the second a word: 1 of 2 is half, so still fine.
      item(c, li('b')).kind = 'word';
      c.sentences.push({ sentenceId: 's1', unitId: 'u1', learningItemIds: [li('a'), li('b')] });
      expect(codes(runBuild(c))).not.toContain('PHRASES_FIRST');
      // Add a third, a word, introduced in u1: 1 of 3.
      c.learningItems.push({
        learningItemId: li('x'),
        kind: 'word',
        unitId: 'u1',
        prerequisites: [],
      });
      exercise(c, 'l1.e4').introduces = [li('x')];
      exercise(c, 'l1.e4').type = 'chooseTranslation';
      exercise(c, 'l1.e4').practises = [li('x')];
      expect(codes(run(c))).toContain('PHRASES_FIRST');
    });

    it('GRAMMAR_FIRST_UNIT: the first unit introduces a grammar point', () => {
      const c = conformingCourse(prefix);
      c.learningItems.push({
        learningItemId: li('h'),
        kind: 'grammar',
        unitId: 'u1',
        prerequisites: [],
      });
      exercise(c, 'l1.e4').introduces = [li('h')];
      exercise(c, 'l1.e4').type = 'chooseTranslation';
      exercise(c, 'l1.e4').practises = [li('h'), li('a')];
      exercise(c, 'l1.e2').introduces = [li('b')];
      expect(codes(run(c))).toContain('GRAMMAR_FIRST_UNIT');
    });

    it('GRAMMAR_ONLY: a unit introduces only grammar points', () => {
      const c = conformingCourse(prefix);
      item(c, li('c')).kind = 'grammar';
      expect(run(c)).toContainEqual(expect.objectContaining({ code: 'GRAMMAR_ONLY' }));
    });

    it('GRAMMAR_ONLY: an exercise practises a grammar point and no word or phrase', () => {
      const c = conformingCourse(prefix);
      c.learningItems.push({
        learningItemId: li('h'),
        kind: 'grammar',
        unitId: 'u3',
        prerequisites: [],
      });
      exercise(c, 'l3.e1').introduces = [li('g'), li('h')];
      exercise(c, 'l3.e1').practises = [li('g'), li('h')];
      exercise(c, 'l3.e2').practises = [li('h')];
      expect(run(c)).toContainEqual(
        expect.objectContaining({ code: 'GRAMMAR_ONLY', exerciseId: 'l3.e2' }),
      );
    });
  });
});

// T294 (TDD): planned recycling (FR-104, SC-037). After the course's first unit, a core lesson with
// under 30% of its exercises practising an earlier unit's item is a warning; a unit under 30% over
// its core lessons is an error. RECYCLE_UNUSED is build-only.
describe.each(PREFIXES)('planned recycling over %s data', (prefix) => {
  const li = (n: string) => `${prefix}.li.${n}`;
  type Course = ReturnType<typeof conformingCourse>;
  const unit = (c: Course, id: string) =>
    c.course.sections.flatMap((s) => s.units).find((u) => u.unitId === id)!;

  /** Replaces unit u2's lessons with lessons of 10 exercises, `earlier[i]` of which (in lesson i)
   * practise an item from u1 (a), the rest only u2's own item c. The first introduces c. */
  function u2Lessons(c: Course, earlier: number[]) {
    c.exercises = c.exercises.filter((e) => !e.exerciseId.startsWith('l2.'));
    c.lessons = c.lessons.filter((l) => !l.lessonId.startsWith('l2'));
    unit(c, 'u2').lessons = [...earlier.map((_, i) => `l2${i}`), 'r2'];
    earlier.forEach((k, i) => {
      const lessonId = `l2${i}`;
      const ids: string[] = [];
      for (let n = 0; n < 10; n++) {
        const exerciseId = `${lessonId}.e${n}`;
        const intro = i === 0 && n === 0;
        c.exercises.push({
          exerciseId,
          type: intro ? 'chooseTranslation' : 'typeTranslation',
          modality: 'readWrite',
          practises: n >= 10 - k ? [li('c'), li('a')] : [li('c')],
          introduces: intro ? [li('c')] : [],
        });
        ids.push(exerciseId);
      }
      c.lessons.push({ lessonId, unitId: 'u2', exerciseIds: ids });
    });
  }
  const share = (v: Violation[]) => v.filter((x) => x.code === 'RECYCLE_SHARE');

  it('the share is a constant of 30%', () => {
    expect(RECYCLE_MIN_SHARE).toBe(0.3);
  });

  it('exactly 30% passes', () => {
    const c = conformingCourse(prefix);
    u2Lessons(c, [3]);
    expect(share(run(c))).toEqual([]);
  });

  it('just under 30% in one lesson is a warning for that lesson only', () => {
    const c = conformingCourse(prefix);
    u2Lessons(c, [2, 5]); // the unit: 7 of 20, 35%
    expect(share(run(c))).toEqual([
      { code: 'RECYCLE_SHARE', severity: 'warning', unitId: 'u2', lessonId: 'l20' },
    ]);
  });

  it('a unit under 30% over its core lessons is an error', () => {
    const c = conformingCourse(prefix);
    u2Lessons(c, [2, 3]); // 5 of 20, 25%
    expect(share(run(c))).toEqual([
      { code: 'RECYCLE_SHARE', severity: 'warning', unitId: 'u2', lessonId: 'l20' },
      { code: 'RECYCLE_SHARE', unitId: 'u2' },
    ]);
  });

  it("the course's first unit is exempt", () => {
    const c = conformingCourse(prefix);
    // u1's lesson practises only u1's own items: 0%.
    expect(share(run(c)).filter((v) => v.unitId === 'u1')).toEqual([]);
  });

  it('an exercise counts when any practised item is earlier', () => {
    const c = conformingCourse(prefix);
    u2Lessons(c, [3]);
    // The three counting exercises each practise c (this unit) and a (u1).
    const counting = c.exercises.filter(
      (e) => e.exerciseId.startsWith('l2') && e.practises.includes(li('a')),
    );
    expect(counting.every((e) => e.practises.includes(li('c')))).toBe(true);
    expect(share(run(c))).toEqual([]);
  });

  it('RECYCLE_UNUSED (build-only): an item no earlier unit introduces', () => {
    const c = conformingCourse(prefix);
    unit(c, 'u2').recycledItemIds = [li('g')];
    expect(runBuild(c)).toContainEqual(
      expect.objectContaining({ code: 'RECYCLE_UNUSED', unitId: 'u2', learningItemId: li('g') }),
    );
    expect(codes(run(c))).not.toContain('RECYCLE_UNUSED');
    const d = conformingCourse(prefix);
    unit(d, 'u2').recycledItemIds = [li('c')]; // its own item
    expect(codes(runBuild(d))).toContain('RECYCLE_UNUSED');
  });

  it("RECYCLE_UNUSED (build-only): an item used in none of the unit's sentences", () => {
    const c = conformingCourse(prefix);
    unit(c, 'u3').recycledItemIds = [li('c'), li('b')];
    expect(runBuild(c)).toContainEqual(
      expect.objectContaining({ code: 'RECYCLE_UNUSED', unitId: 'u3', learningItemId: li('b') }),
    );
  });

  it('recycling never weakens USED_BEFORE_INTRODUCTION or SENTENCE_ITEM_LATER', () => {
    const c = conformingCourse(prefix);
    unit(c, 'u2').recycledItemIds = [li('a'), li('g')];
    exercise(c, 'l2.e2').practises.push(li('g'));
    c.sentences[0]!.learningItemIds.push(li('g'));
    const v = codes(runBuild(c));
    expect(v).toContain('USED_BEFORE_INTRODUCTION');
    expect(v).toContain('SENTENCE_ITEM_LATER');
    expect(v).toContain('RECYCLE_UNUSED');
  });
});

// T271 (TDD): unit shape, review nodes, section review nodes, jump-ahead tests and the guidebook
// (data-model.md "Teach-before-test check"; FR-093 to FR-095, FR-102, FR-103).
describe.each(PREFIXES)('unit shape and pools over %s data', (prefix) => {
  const li = (n: string) => `${prefix}.li.${n}`;
  type Course = ReturnType<typeof conformingCourse>;
  const unit = (c: Course, id: string) =>
    c.course.sections.flatMap((s) => s.units).find((u) => u.unitId === id)!;
  const section = (c: Course, id: string) => c.course.sections.find((s) => s.sectionId === id)!;
  const lesson = (c: Course, id: string) => c.lessons.find((l) => l.lessonId === id)!;
  const of = (v: Violation[], code: Violation['code']) => v.filter((x) => x.code === code);

  it('REVIEW_NODE_INVALID: a unit with no review node, or one that is not last', () => {
    const c = conformingCourse(prefix);
    delete (unit(c, 'u1') as { reviewLessonId?: string }).reviewLessonId;
    unit(c, 'u1').lessons = ['l1'];
    expect(of(run(c), 'REVIEW_NODE_INVALID')).toEqual([
      { code: 'REVIEW_NODE_INVALID', sectionId: 's1', unitId: 'u1' },
    ]);
    const d = conformingCourse(prefix);
    unit(d, 'u1').lessons = ['r1', 'l1'];
    expect(of(run(d), 'REVIEW_NODE_INVALID')).toContainEqual({
      code: 'REVIEW_NODE_INVALID',
      sectionId: 's1',
      unitId: 'u1',
      lessonId: 'r1',
    });
  });

  it('REVIEW_NODE_INVALID: the pool introduces, practises another unit, or misses an item', () => {
    const intro = conformingCourse(prefix);
    exercise(intro, 'r2.e1').introduces.push(li('c'));
    expect(of(run(intro), 'REVIEW_NODE_INVALID')).toContainEqual({
      code: 'REVIEW_NODE_INVALID',
      sectionId: 's1',
      unitId: 'u2',
      lessonId: 'r2',
      exerciseId: 'r2.e1',
      learningItemId: li('c'),
    });
    const other = conformingCourse(prefix);
    exercise(other, 'r2.e1').practises.push(li('a')); // a is u1's: the device brings it back
    expect(of(run(other), 'REVIEW_NODE_INVALID')).toContainEqual({
      code: 'REVIEW_NODE_INVALID',
      sectionId: 's1',
      unitId: 'u2',
      lessonId: 'r2',
      exerciseId: 'r2.e1',
      learningItemId: li('a'),
    });
    const missing = conformingCourse(prefix);
    lesson(missing, 'r1').exerciseIds = ['r1.e1']; // b is never practised
    expect(of(run(missing), 'REVIEW_NODE_INVALID')).toEqual([
      {
        code: 'REVIEW_NODE_INVALID',
        sectionId: 's1',
        unitId: 'u1',
        lessonId: 'r1',
        learningItemId: li('b'),
      },
    ]);
  });

  it('REVIEW_NODE_INVALID: a pool of more than 60 exercises', () => {
    const c = conformingCourse(prefix);
    const ids = Array.from({ length: 61 }, (_, i) => `r1.x${i}`);
    for (const id of ids) c.exercises.push({ ...exercise(c, 'r1.e2'), exerciseId: id });
    lesson(c, 'r1').exerciseIds = ids;
    expect(of(run(c), 'REVIEW_NODE_INVALID')).toEqual([
      { code: 'REVIEW_NODE_INVALID', sectionId: 's1', unitId: 'u1', lessonId: 'r1' },
    ]);
  });

  it('a review pool is checked at the end of its unit: it may use every item of the unit', () => {
    // r1 practises b, which l1 introduces after a: fine, the pool comes after all of l1.
    expect(of(run(conformingCourse(prefix)), 'USED_BEFORE_INTRODUCTION')).toEqual([]);
  });

  it('SECTION_REVIEW_INVALID: missing, introducing, outside the section, or missing an item', () => {
    const none = conformingCourse(prefix);
    delete (section(none, 's2') as { reviewLessonId?: string }).reviewLessonId;
    expect(of(run(none), 'SECTION_REVIEW_INVALID')).toEqual([
      { code: 'SECTION_REVIEW_INVALID', sectionId: 's2' },
    ]);
    const outside = conformingCourse(prefix);
    exercise(outside, 'sr2.e1').practises.push(li('a'));
    expect(of(run(outside), 'SECTION_REVIEW_INVALID')).toContainEqual({
      code: 'SECTION_REVIEW_INVALID',
      sectionId: 's2',
      lessonId: 'sr2',
      exerciseId: 'sr2.e1',
      learningItemId: li('a'),
    });
    const intro = conformingCourse(prefix);
    exercise(intro, 'sr2.e1').introduces.push(li('g'));
    expect(of(run(intro), 'SECTION_REVIEW_INVALID')).toHaveLength(1);
    const missing = conformingCourse(prefix);
    exercise(missing, 'sr1.e1').practises = [li('a'), li('b')];
    expect(of(run(missing), 'SECTION_REVIEW_INVALID')).toEqual([
      { code: 'SECTION_REVIEW_INVALID', sectionId: 's1', lessonId: 'sr1', learningItemId: li('c') },
    ]);
  });

  it('SECTION_REVIEW_INVALID: a pool of more than 120 exercises', () => {
    const c = conformingCourse(prefix);
    const ids = Array.from({ length: 121 }, (_, i) => `sr1.x${i}`);
    for (const id of ids) c.exercises.push({ ...exercise(c, 'sr1.e1'), exerciseId: id });
    lesson(c, 'sr1').exerciseIds = ids;
    expect(of(run(c), 'SECTION_REVIEW_INVALID')).toEqual([
      { code: 'SECTION_REVIEW_INVALID', sectionId: 's1', lessonId: 'sr1' },
    ]);
  });

  it('JUMP_AHEAD_INVALID: missing after the first section, or present on the first', () => {
    const c = conformingCourse(prefix);
    delete (section(c, 's2') as { jumpAheadLessonId?: string }).jumpAheadLessonId;
    Object.assign(section(c, 's1'), { jumpAheadLessonId: 'j2' });
    expect(of(run(c), 'JUMP_AHEAD_INVALID')).toEqual([
      { code: 'JUMP_AHEAD_INVALID', sectionId: 's1', lessonId: 'j2' },
      { code: 'JUMP_AHEAD_INVALID', sectionId: 's2' },
    ]);
  });

  it('JUMP_AHEAD_INVALID: introduces, uses a later item, or leaves out an earlier unit', () => {
    const later = conformingCourse(prefix);
    exercise(later, 'j2.e2').practises.push(li('g')); // g is introduced in s2 itself
    expect(of(run(later), 'JUMP_AHEAD_INVALID')).toContainEqual({
      code: 'JUMP_AHEAD_INVALID',
      sectionId: 's2',
      lessonId: 'j2',
      exerciseId: 'j2.e2',
      learningItemId: li('g'),
    });
    const intro = conformingCourse(prefix);
    exercise(intro, 'j2.e1').introduces.push(li('b'));
    expect(of(run(intro), 'JUMP_AHEAD_INVALID')).toHaveLength(1);
    const gap = conformingCourse(prefix);
    lesson(gap, 'j2').exerciseIds = ['j2.e1']; // u2 (item c) is left out
    expect(of(run(gap), 'JUMP_AHEAD_INVALID')).toEqual([
      { code: 'JUMP_AHEAD_INVALID', sectionId: 's2', lessonId: 'j2', unitId: 'u2' },
    ]);
  });

  it('GUIDEBOOK_INVALID: no key phrases, or one the unit does not introduce', () => {
    const c = conformingCourse(prefix);
    unit(c, 'u1').keyPhraseIds = [];
    unit(c, 'u2').keyPhraseIds = [li('a')];
    expect(of(run(c), 'GUIDEBOOK_INVALID')).toEqual([
      { code: 'GUIDEBOOK_INVALID', sectionId: 's1', unitId: 'u1' },
      { code: 'GUIDEBOOK_INVALID', sectionId: 's1', unitId: 'u2', learningItemId: li('a') },
    ]);
  });

  it('UNIT_SHAPE: a warning below 4 or above 6 core lessons; the review node is extra', () => {
    const c = conformingCourse(prefix);
    expect(of(run(c), 'UNIT_SHAPE')).toEqual(
      ['u1', 'u2', 'u3'].map((u) => ({
        code: 'UNIT_SHAPE',
        severity: 'warning',
        sectionId: u === 'u3' ? 's2' : 's1',
        unitId: u,
      })),
    );
    const four = conformingCourse(prefix);
    unit(four, 'u1').lessons = ['l1', 'l1b', 'l1c', 'l1d', 'r1'];
    for (const id of ['l1b', 'l1c', 'l1d'])
      four.lessons.push({ lessonId: id, unitId: 'u1', exerciseIds: ['r1.e1'] });
    expect(of(run(four), 'UNIT_SHAPE').map((v) => v.unitId)).toEqual(['u2', 'u3']);
  });

  it('pools never count toward the recycling share', () => {
    const c = conformingCourse(prefix);
    // r2 practises only u2's own item; l2 alone still meets the share.
    expect(of(run(c), 'RECYCLE_SHARE')).toEqual([]);
  });
});

// T277 (TDD): every unit works with speaking off (FR-096, SC-032).
describe.each(PREFIXES)('SPEAKING_DEPENDENT over %s data', (prefix) => {
  const li = (n: string) => `${prefix}.li.${n}`;
  type Course = ReturnType<typeof conformingCourse>;
  const lesson = (c: Course, id: string) => c.lessons.find((l) => l.lessonId === id)!;
  const of = (v: Violation[]) => v.filter((x) => x.code === 'SPEAKING_DEPENDENT');
  const speaking = (id: string, items: string[], replacementExerciseId?: string) => ({
    exerciseId: id,
    type: 'readAloud' as const,
    modality: 'speaking' as const,
    practises: items,
    introduces: [],
    ...(replacementExerciseId ? { replacementExerciseId } : {}),
  });
  /** l1 as a full 10-exercise core lesson: its 4, plus 6 more recall exercises over a and b. */
  const fullL1 = (c: Course, speakingCount: number, replaced = false) => {
    const extra = Array.from({ length: 6 }, (_, i) => `l1.x${i}`);
    extra.forEach((id, i) => {
      if (i < speakingCount) {
        c.exercises.push(speaking(id, [li('a')], replaced ? `${id}.alt` : undefined));
        if (replaced) {
          c.exercises.push({ ...exercise(c, 'l1.e3'), exerciseId: `${id}.alt` });
        }
      } else c.exercises.push({ ...exercise(c, 'l1.e3'), exerciseId: id });
    });
    lesson(c, 'l1').exerciseIds.push(...extra);
  };

  it('passes a conforming course', () => {
    expect(of(run(conformingCourse(prefix)))).toEqual([]);
  });

  it('a core lesson under 10 exercises once speaking is removed', () => {
    const c = conformingCourse(prefix);
    fullL1(c, 1);
    expect(of(run(c))).toEqual([{ code: 'SPEAKING_DEPENDENT', unitId: 'u1', lessonId: 'l1' }]);
  });

  it('a non-speaking replacement keeps the position', () => {
    const c = conformingCourse(prefix);
    fullL1(c, 2, true);
    expect(of(run(c))).toEqual([]);
  });

  it('a pool under its presentCount once speaking is removed (review, section review, jump-ahead)', () => {
    for (const id of ['r1', 'sr1', 'j2']) {
      const c = conformingCourse(prefix);
      const l = lesson(c, id);
      l.presentCount = l.exerciseIds.length;
      const first = exercise(c, l.exerciseIds[0]!);
      Object.assign(first, { type: 'readAloud', modality: 'speaking' });
      expect(of(run(c))).toContainEqual(
        expect.objectContaining({ code: 'SPEAKING_DEPENDENT', lessonId: id }),
      );
    }
  });

  it('an item with no recall exercise left once speaking is removed', () => {
    const c = conformingCourse(prefix);
    // g's only recall exercises are r3.e1 and sr2.e1: make both speaking.
    for (const id of ['r3.e1', 'sr2.e1'])
      Object.assign(exercise(c, id), { type: 'readAloud', modality: 'speaking' });
    expect(of(run(c))).toContainEqual({ code: 'SPEAKING_DEPENDENT', learningItemId: li('g') });
  });
});
