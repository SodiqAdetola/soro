// The teach-before-test check (data-model.md "Teach-before-test check"; FR-069 to FR-072;
// T196). A pure function used by `soro pack build` and `soro content verify`. It walks the course
// order (section, unit, lesson, then position in `exerciseIds`) and returns every violation.
//
// It never reads a language code, a profile or any item text (Principle I): only IDs, exercise
// types and course structure. A replacement exercise is checked at the position of the exercise
// it replaces. Grapheme limits on Tip text need the item text, so the pack builder checks them.
import type { CefrLevel, Course, Lesson, Section, Unit } from './course.ts';
import {
  cefrLevelSchema,
  LESSON_MIN_EXERCISES,
  REVIEW_POOL_MAX,
  SECTION_POOL_MAX,
  unitsInOrder,
} from './course.ts';
import { demandOf, type Exercise } from './exercise.ts';
import type { LearningItem } from './learning-item.ts';
import { phrasesFirstViolations, type ItemKind } from './phrases-first.ts';
import type { Sentence } from './sentence.ts';
import { spineUnitsInOrder, type Spine } from './spine.ts';
import { TIP_MAX_BLOCKS, type Tip } from './tip.ts';

export type ViolationCode =
  | 'LEARNING_ITEM_UNKNOWN'
  | 'PREREQUISITE_CYCLE'
  | 'PREREQUISITE_LATER_UNIT'
  | 'NOT_INTRODUCED'
  | 'USED_BEFORE_INTRODUCTION'
  | 'PREREQUISITE_NOT_TAUGHT'
  | 'INTRODUCED_TWICE'
  | 'INTRODUCTION_NOT_RECOGNITION'
  | 'INTRODUCTION_OUTSIDE_UNIT'
  | 'CEFR_ORDER'
  | 'TIP_INVALID'
  | 'PRACTISES_MISSING'
  // Curriculum design (FR-087 to FR-089, FR-091; T263). The first three and the last two are
  // build-only: they need the spine and sentences, which packs do not carry.
  | 'SPINE_UNIT_UNKNOWN'
  | 'SPINE_UNIT_TWICE'
  | 'SPINE_ORDER'
  | 'PHRASES_FIRST'
  | 'GRAMMAR_FIRST_UNIT'
  | 'GRAMMAR_ONLY'
  | 'ITEM_WITHOUT_SENTENCE'
  | 'SENTENCE_ITEM_LATER'
  // Planned recycling (FR-104; T294). RECYCLE_UNUSED is build-only.
  | 'RECYCLE_SHARE'
  | 'RECYCLE_UNUSED'
  // Unit shape, pools and the guidebook (FR-093 to FR-095, FR-102, FR-103; T271). UNIT_SHAPE warns.
  | 'REVIEW_NODE_INVALID'
  | 'SECTION_REVIEW_INVALID'
  | 'JUMP_AHEAD_INVALID'
  | 'GUIDEBOOK_INVALID'
  | 'UNIT_SHAPE'
  // Every unit works with speaking off (FR-096; T277).
  | 'SPEAKING_DEPENDENT';

/** After the course's first unit, at least this share of each core lesson's exercises practise an
 * item introduced by an earlier unit (FR-104). A constant, not data. */
export const RECYCLE_MIN_SHARE = 0.3;

export type Violation = {
  code: ViolationCode;
  /** Set on a violation that warns but does not fail the build (RECYCLE_SHARE for one lesson). */
  severity?: 'warning';
  sectionId?: string;
  unitId?: string;
  sentenceId?: string;
  lessonId?: string;
  exerciseId?: string;
  learningItemId?: string;
  tipId?: string;
};

/** A unit has 4–6 core lessons; the review node is extra (FR-093). Outside it, UNIT_SHAPE warns. */
export const UNIT_CORE_LESSONS = { min: 4, max: 6 } as const;

/** The parts of the course data the check reads. */
export type CurriculumInput = {
  course: {
    /** The spine the course follows; checked only with the spine (build-only). */
    spineId?: string | undefined;
    sections: (Pick<Section, 'sectionId' | 'order'> & {
      cefrLevel: CefrLevel;
      /** The section review node (FR-103) and jump-ahead test (FR-102). */
      reviewLessonId?: string | undefined;
      jumpAheadLessonId?: string | undefined;
      units: (Pick<Unit, 'unitId' | 'order' | 'lessons'> & {
        tipIds: string[];
        spineUnitId?: string | undefined;
        /** Items from earlier units this unit deliberately reuses (FR-104). */
        recycledItemIds?: string[] | undefined;
        /** The guidebook's key phrases (FR-094) and the review node, last in `lessons`. */
        keyPhraseIds?: string[] | undefined;
        reviewLessonId?: string | undefined;
      })[];
    })[];
  };
  lessons: (Pick<Lesson, 'lessonId' | 'exerciseIds'> & {
    kind?: Lesson['kind'] | undefined;
    unitId?: string | undefined;
    sectionId?: string | undefined;
    /** How many exercises a pool presents (FR-003). */
    presentCount?: number | undefined;
  })[];
  exercises: (Pick<Exercise, 'exerciseId' | 'type' | 'modality'> & {
    practises: string[];
    introduces: string[];
    replacementExerciseId?: string | undefined;
    /** A generated exercise names the sentence it was made from (FR-092). */
    generated?: { sentenceId?: string | undefined } | undefined;
  })[];
  learningItems: (Pick<LearningItem, 'learningItemId' | 'unitId'> & {
    kind: ItemKind;
    prerequisites: string[];
  })[];
  tips: (Pick<Tip, 'tipId' | 'unitId' | 'blocks'> & { explainsLearningItemIds?: string[] })[];
};

/** What only `soro pack build` has: the course's sentences and the full spine. Given both, the
 * build-only codes run; `content verify` passes neither. */
export type CurriculumBuildInput = {
  sentences?: Pick<Sentence, 'sentenceId' | 'unitId' | 'learningItemIds'>[];
  spine?: Pick<Spine, 'spineId' | 'sections'>;
  /** Items a sentence uses inside a longer item's form, by sentence ID (the engine's
   * `itemsInText`): they count as used, though the longer item is the tile. */
  alsoUses?: ReadonlyMap<string, readonly string[]>;
};

type C = CurriculumInput;

export function checkCurriculum(
  course: C['course'] | Pick<Course, 'sections' | 'spineId'>,
  lessons: C['lessons'],
  exercises: C['exercises'],
  learningItems: C['learningItems'],
  tips: C['tips'],
  build: CurriculumBuildInput = {},
): Violation[] {
  const out: Violation[] = [];
  const items = new Map(learningItems.map((li) => [li.learningItemId, li]));
  const exerciseById = new Map(exercises.map((e) => [e.exerciseId, e]));
  const lessonById = new Map(lessons.map((l) => [l.lessonId, l]));
  const units = unitsInOrder(course.sections);
  const unitIndex = new Map(units.map((u, i) => [u.unitId, i]));

  // CEFR levels never decrease in section order. Equal levels are allowed.
  const levels = cefrLevelSchema.options;
  let highest = -1;
  for (const s of [...course.sections].sort((a, b) => a.order - b.order)) {
    const level = levels.indexOf(s.cefrLevel);
    if (level < highest) out.push({ code: 'CEFR_ORDER', sectionId: s.sectionId });
    highest = Math.max(highest, level);
  }

  // Prerequisites: known, not from a later unit, and acyclic.
  for (const li of learningItems) {
    for (const p of li.prerequisites) {
      const pre = items.get(p);
      if (!pre) {
        out.push({ code: 'LEARNING_ITEM_UNKNOWN', learningItemId: p });
        continue;
      }
      const [mine, theirs] = [unitIndex.get(li.unitId), unitIndex.get(pre.unitId)];
      if (mine !== undefined && theirs !== undefined && theirs > mine) {
        out.push({ code: 'PREREQUISITE_LATER_UNIT', learningItemId: li.learningItemId });
      }
    }
  }
  for (const id of itemsInCycles(learningItems, items)) {
    out.push({ code: 'PREREQUISITE_CYCLE', learningItemId: id });
  }

  // Walk the course order.
  const introduced = new Set<string>();
  const notIntroducedReported = new Set<string>();
  const firstUse = new Map<string, { lessonId: string; exerciseId: string }>();
  const usedWithoutIntro = new Set<string>();
  const introducedIn = new Map<string, string[]>(units.map((u) => [u.unitId, []]));
  const sentenceById = new Map((build.sentences ?? []).map((x) => [x.sentenceId, x]));
  const checkAt = (e: C['exercises'][number], unitId: string, lessonId: string) => {
    const at = { lessonId, exerciseId: e.exerciseId };
    if (learningItems.length && e.practises.length === 0) {
      out.push({ code: 'PRACTISES_MISSING', ...at });
    }
    // An exercise that practises a grammar point also practises a word or phrase (FR-089).
    const kinds = e.practises.map((id) => items.get(id)?.kind).filter((k) => k !== undefined);
    if (kinds.includes('grammar') && kinds.every((k) => k === 'grammar')) {
      out.push({ code: 'GRAMMAR_ONLY', ...at });
    }
    // A sentence is used only once all of its items are introduced (FR-091).
    const sentence = e.generated?.sentenceId ? sentenceById.get(e.generated.sentenceId) : undefined;
    for (const id of sentence?.learningItemIds ?? []) {
      if (items.has(id) && !introduced.has(id) && !e.introduces.includes(id)) {
        out.push({ code: 'SENTENCE_ITEM_LATER', ...at, learningItemId: id });
      }
    }
    const canIntroduce = e.modality === 'readWrite' && demandOf(e.type) === 'recognition';
    for (const id of e.introduces) {
      const li = items.get(id);
      if (!li) continue; // reported with practises
      const v = { ...at, learningItemId: id };
      if (!canIntroduce) out.push({ code: 'INTRODUCTION_NOT_RECOGNITION', ...v });
      if (li.unitId !== unitId) out.push({ code: 'INTRODUCTION_OUTSIDE_UNIT', ...v });
      if (introduced.has(id)) {
        out.push({ code: 'INTRODUCED_TWICE', ...v });
        continue;
      }
      // A prerequisite introduced by this same exercise counts as taught.
      if (
        li.prerequisites.some(
          (p) => items.has(p) && !introduced.has(p) && !e.introduces.includes(p),
        )
      ) {
        out.push({ code: 'PREREQUISITE_NOT_TAUGHT', ...v });
      }
    }
    for (const id of e.practises) {
      const v = { ...at, learningItemId: id };
      if (!items.has(id)) {
        out.push({ code: 'LEARNING_ITEM_UNKNOWN', ...v });
        continue;
      }
      if (!firstUse.has(id)) firstUse.set(id, at);
      if (!introduced.has(id) && !e.introduces.includes(id)) {
        out.push({ code: 'USED_BEFORE_INTRODUCTION', ...v });
        usedWithoutIntro.add(id);
      }
    }
    for (const id of e.introduces) {
      if (items.has(id) && !introduced.has(id)) introducedIn.get(unitId)?.push(id);
      if (items.has(id)) introduced.add(id);
    }
  };

  /** Walks a lesson's positions, each with its replacement chain. A pool's exercises are walked
   * as introducing nothing; `onPool` reports what they introduce and practise. */
  const walk = (
    lessonId: string,
    unitId: string,
    onPool?: (e: C['exercises'][number], at: { lessonId: string; exerciseId: string }) => void,
  ) => {
    const lesson = lessonById.get(lessonId);
    if (!lesson) return;
    for (const exerciseId of lesson.exerciseIds) {
      const seen = new Set<string>();
      let e = exerciseById.get(exerciseId);
      while (e && !seen.has(e.exerciseId)) {
        seen.add(e.exerciseId);
        if (onPool) {
          onPool(e, { lessonId, exerciseId: e.exerciseId });
          checkAt({ ...e, introduces: [] }, unitId, lessonId);
        } else {
          checkAt(e, unitId, lessonId);
        }
        e = e.replacementExerciseId ? exerciseById.get(e.replacementExerciseId) : undefined;
      }
    }
  };
  const unitOfItem = (id: string) => items.get(id)?.unitId;
  const declaresItems = learningItems.length > 0;
  /** Each pool's practised items, for its coverage check. */
  const practisedBy = (lessonId: string) =>
    new Set(
      (lessonById.get(lessonId)?.exerciseIds ?? []).flatMap(
        (id) => exerciseById.get(id)?.practises ?? [],
      ),
    );

  const sections = [...course.sections].sort((a, b) => a.order - b.order);
  sections.forEach((section, si) => {
    const sectionId = section.sectionId;
    const sectionUnits = [...section.units].sort((a, b) => a.order - b.order);

    // The jump-ahead test, at the start of its section (FR-102): on every section but the first.
    const jump = section.jumpAheadLessonId;
    if (si === 0 ? jump !== undefined : jump === undefined) {
      out.push({ code: 'JUMP_AHEAD_INVALID', sectionId, ...(jump ? { lessonId: jump } : {}) });
    } else if (jump !== undefined) {
      const v = { code: 'JUMP_AHEAD_INVALID' as const, sectionId, lessonId: jump };
      const before = new Set(introduced);
      const lesson = lessonById.get(jump);
      if (!lesson || lesson.exerciseIds.length > SECTION_POOL_MAX) out.push(v);
      walk(jump, '', (e, at) => {
        for (const id of e.introduces) out.push({ ...v, ...at, learningItemId: id });
        for (const id of e.practises) {
          if (items.has(id) && !before.has(id)) out.push({ ...v, ...at, learningItemId: id });
        }
      });
      const covered = new Set([...practisedBy(jump)].map(unitOfItem));
      for (const u of units.slice(0, units.indexOf(sectionUnits[0]!))) {
        if ((introducedIn.get(u.unitId) ?? []).length && !covered.has(u.unitId)) {
          out.push({ ...v, unitId: u.unitId });
        }
      }
    }

    for (const unit of sectionUnits) {
      const where = { sectionId, unitId: unit.unitId };
      const review = unit.reviewLessonId;
      const core = unit.lessons.filter((l) => l !== review);
      for (const lessonId of core) walk(lessonId, unit.unitId);
      if (core.length < UNIT_CORE_LESSONS.min || core.length > UNIT_CORE_LESSONS.max) {
        out.push({ code: 'UNIT_SHAPE', severity: 'warning', ...where });
      }
      const own = introducedIn.get(unit.unitId) ?? [];

      // The review node (FR-093, FR-095): last, over the unit's own items only.
      if (review === undefined) {
        out.push({ code: 'REVIEW_NODE_INVALID', ...where });
      } else {
        const v = { code: 'REVIEW_NODE_INVALID' as const, ...where, lessonId: review };
        if (unit.lessons.at(-1) !== review) out.push(v);
        const lesson = lessonById.get(review);
        if (!lesson || lesson.exerciseIds.length > REVIEW_POOL_MAX) out.push(v);
        walk(review, unit.unitId, (e, at) => {
          for (const id of e.introduces) out.push({ ...v, ...at, learningItemId: id });
          for (const id of e.practises) {
            if (items.has(id) && unitOfItem(id) !== unit.unitId) {
              out.push({ ...v, ...at, learningItemId: id });
            }
          }
        });
        const practised = practisedBy(review);
        for (const id of own) if (!practised.has(id)) out.push({ ...v, learningItemId: id });
      }

      // The guidebook (FR-094): 1–8 key phrases, each introduced by the unit.
      if (declaresItems) {
        const keys = unit.keyPhraseIds ?? [];
        if (!keys.length) out.push({ code: 'GUIDEBOOK_INVALID', ...where });
        for (const id of keys) {
          if (!own.includes(id))
            out.push({ code: 'GUIDEBOOK_INVALID', ...where, learningItemId: id });
        }
      }
    }

    // The section review node (FR-103), after the section's last unit, over its items.
    const sectionReview = section.reviewLessonId;
    if (sectionReview === undefined) {
      out.push({ code: 'SECTION_REVIEW_INVALID', sectionId });
      return;
    }
    const v = { code: 'SECTION_REVIEW_INVALID' as const, sectionId, lessonId: sectionReview };
    const unitIds = new Set(sectionUnits.map((u) => u.unitId));
    const lesson = lessonById.get(sectionReview);
    if (!lesson || lesson.exerciseIds.length > SECTION_POOL_MAX) out.push(v);
    walk(sectionReview, '', (e, at) => {
      for (const id of e.introduces) out.push({ ...v, ...at, learningItemId: id });
      for (const id of e.practises) {
        if (items.has(id) && !unitIds.has(unitOfItem(id)!)) {
          out.push({ ...v, ...at, learningItemId: id });
        }
      }
    });
    const practised = practisedBy(sectionReview);
    for (const u of sectionUnits) {
      for (const id of introducedIn.get(u.unitId) ?? []) {
        if (!practised.has(id)) out.push({ ...v, learningItemId: id });
      }
    }
  });

  // An item practised but never introduced anywhere is reported once, at its first use.
  for (const [id, at] of firstUse) {
    if (!introduced.has(id) && usedWithoutIntro.has(id) && !notIntroducedReported.has(id)) {
      notIntroducedReported.add(id);
      out.push({ code: 'NOT_INTRODUCED', ...at, learningItemId: id });
    }
  }

  // Useful phrases first (FR-089), over the items each unit introduces, in teaching order.
  const unitSection = new Map(
    course.sections.flatMap((sec) => sec.units.map((u) => [u.unitId, sec.sectionId] as const)),
  );
  for (const v of phrasesFirstViolations(
    units.map((u, i) => ({
      unitId: u.unitId,
      first: i === 0,
      items: (introducedIn.get(u.unitId) ?? []).map((id) => ({ kind: items.get(id)!.kind })),
    })),
  )) {
    out.push({ ...v, sectionId: unitSection.get(v.unitId)! });
  }

  // Planned recycling (FR-104): after the course's first unit, the share of each core lesson's
  // exercises that practise an item introduced by an earlier unit. Counted over the lesson's own
  // positions (a replacement takes its exercise's place).
  // Only in a course that declares learning items, like PRACTISES_MISSING.
  units.forEach((u, ui) => {
    if (ui === 0 || !learningItems.length) return;
    let unitEarlier = 0;
    let unitTotal = 0;
    for (const lessonId of u.lessons) {
      if (lessonId === u.reviewLessonId) continue; // pools are not core lessons
      const lesson = lessonById.get(lessonId);
      if (!lesson || !lesson.exerciseIds.length) continue;
      const earlier = lesson.exerciseIds.filter((id) =>
        (exerciseById.get(id)?.practises ?? []).some((p) => {
          const li = items.get(p);
          const at = li ? unitIndex.get(li.unitId) : undefined;
          return at !== undefined && at < ui;
        }),
      ).length;
      unitEarlier += earlier;
      unitTotal += lesson.exerciseIds.length;
      if (!meetsShare(earlier, lesson.exerciseIds.length)) {
        out.push({ code: 'RECYCLE_SHARE', severity: 'warning', unitId: u.unitId, lessonId });
      }
    }
    if (unitTotal && !meetsShare(unitEarlier, unitTotal)) {
      out.push({ code: 'RECYCLE_SHARE', unitId: u.unitId });
    }
  });

  // Speaking off (FR-096): each position counts when its exercise, or its replacement, is not a
  // speaking exercise. A core lesson keeps 10 (when speaking took it below), a pool its
  // presentCount, and every introduced item a recall exercise somewhere.
  const presentable = (id: string): C['exercises'][number] | undefined => {
    const seen = new Set<string>();
    let e = exerciseById.get(id);
    while (e && e.modality === 'speaking' && !seen.has(e.exerciseId)) {
      seen.add(e.exerciseId);
      e = e.replacementExerciseId ? exerciseById.get(e.replacementExerciseId) : undefined;
    }
    return e && e.modality !== 'speaking' ? e : undefined;
  };
  const lessonUnit = new Map(units.flatMap((u) => u.lessons.map((l) => [l, u.unitId] as const)));
  const recall = new Set<string>();
  /** Items with a recall exercise when speaking is on: only these can lose it to speaking. */
  const recallWithSpeaking = new Set<string>();
  for (const l of lessons) {
    for (const id of l.exerciseIds) {
      const e = exerciseById.get(id);
      if (e && demandOf(e.type) !== 'recognition') {
        for (const p of e.practises) recallWithSpeaking.add(p);
      }
    }
    const kept = l.exerciseIds.map(presentable).filter((e) => e !== undefined);
    for (const e of kept) {
      if (demandOf(e.type) !== 'recognition') for (const p of e.practises) recall.add(p);
    }
    const kind = l.kind ?? 'core';
    // A core lesson under 10 only because of speaking; a pool under what it presents.
    const short =
      kind === 'core'
        ? kept.length < LESSON_MIN_EXERCISES && l.exerciseIds.length > kept.length
        : l.presentCount !== undefined && kept.length < l.presentCount;
    if (short) {
      const unitId = lessonUnit.get(l.lessonId);
      out.push({
        code: 'SPEAKING_DEPENDENT',
        ...(unitId ? { unitId } : l.sectionId ? { sectionId: l.sectionId } : {}),
        lessonId: l.lessonId,
      });
    }
  }
  for (const id of introduced) {
    if (recallWithSpeaking.has(id) && !recall.has(id)) {
      out.push({ code: 'SPEAKING_DEPENDENT', learningItemId: id });
    }
  }

  // Build-only: spine order (FR-087) and sentences (FR-089, FR-091).
  if (build.spine) out.push(...spineViolations(course, units, build.spine));
  const sentences = build.sentences;
  if (sentences) {
    for (const x of sentences) {
      const at = unitIndex.get(x.unitId);
      for (const id of x.learningItemIds) {
        const li = items.get(id);
        const from = li ? unitIndex.get(li.unitId) : undefined;
        if (at !== undefined && from !== undefined && from > at) {
          out.push({ code: 'SENTENCE_ITEM_LATER', sentenceId: x.sentenceId, learningItemId: id });
        }
      }
    }
    units.forEach((u, ui) => {
      const used = new Set(
        sentences.filter((x) => x.unitId === u.unitId).flatMap((x) => x.learningItemIds),
      );
      const inside = new Set(
        sentences
          .filter((x) => x.unitId === u.unitId)
          .flatMap((x) => build.alsoUses?.get(x.sentenceId) ?? []),
      );
      // Each recycled item comes from an earlier unit and is used in one of this unit's sentences.
      for (const id of u.recycledItemIds ?? []) {
        const li = items.get(id);
        const from = li ? unitIndex.get(li.unitId) : undefined;
        if (from === undefined || from >= ui || !used.has(id)) {
          out.push({ code: 'RECYCLE_UNUSED', unitId: u.unitId, learningItemId: id });
        }
      }
      for (const id of introducedIn.get(u.unitId) ?? []) {
        if (items.get(id)?.kind === 'word' && !used.has(id) && !inside.has(id)) {
          out.push({ code: 'ITEM_WITHOUT_SENTENCE', unitId: u.unitId, learningItemId: id });
        }
      }
    });
  }

  // Tips: listed by their unit, 1–6 blocks, and naming only known learning items.
  const tipIds = new Set(tips.map((t) => t.tipId));
  const unitById = new Map(units.map((u) => [u.unitId, u]));
  for (const t of tips) {
    const unit = unitById.get(t.unitId);
    if (
      !unit ||
      !unit.tipIds.includes(t.tipId) ||
      t.blocks.length < 1 ||
      t.blocks.length > TIP_MAX_BLOCKS
    ) {
      out.push({ code: 'TIP_INVALID', tipId: t.tipId });
    }
    for (const id of t.explainsLearningItemIds ?? []) {
      if (!items.has(id))
        out.push({ code: 'LEARNING_ITEM_UNKNOWN', tipId: t.tipId, learningItemId: id });
    }
  }
  for (const u of units) {
    for (const id of u.tipIds) if (!tipIds.has(id)) out.push({ code: 'TIP_INVALID', tipId: id });
  }
  return out;
}

/** `part / total >= RECYCLE_MIN_SHARE`, in integers so exactly 30% passes. */
const meetsShare = (part: number, total: number) =>
  part * 10 >= total * Math.round(RECYCLE_MIN_SHARE * 10);

/** Units map to spine units one to one, in spine order, as far as the course has reached; a
 * unit's section has its spine section's level; and the course names this spine (FR-087). */
function spineViolations(
  course: C['course'] | Pick<Course, 'sections' | 'spineId'>,
  units: readonly { unitId: string; spineUnitId?: string | undefined }[],
  spine: Pick<Spine, 'spineId' | 'sections'>,
): Violation[] {
  const out: Violation[] = [];
  const spineUnits = spineUnitsInOrder(spine);
  const index = new Map(spineUnits.map((u, i) => [u.spineUnitId, i]));
  const sectionOf = new Map(
    course.sections.flatMap((s) => s.units.map((u) => [u.unitId, s] as const)),
  );
  const sameSpine = course.spineId === undefined || course.spineId === spine.spineId;
  const used = new Set<string>();
  let expected = 0;
  for (const u of units) {
    const section = sectionOf.get(u.unitId)!;
    const v = { sectionId: section.sectionId, unitId: u.unitId };
    const i = sameSpine && u.spineUnitId !== undefined ? index.get(u.spineUnitId) : undefined;
    if (i === undefined) {
      out.push({ code: 'SPINE_UNIT_UNKNOWN', ...v });
      continue;
    }
    if (used.has(u.spineUnitId!)) {
      out.push({ code: 'SPINE_UNIT_TWICE', ...v });
      continue;
    }
    used.add(u.spineUnitId!);
    if (i !== expected || spineUnits[i]!.cefrLevel !== section.cefrLevel) {
      out.push({ code: 'SPINE_ORDER', ...v });
    }
    expected = Math.max(expected, i + 1);
  }
  return out;
}

/** Every learning item that lies on a prerequisite cycle, sorted. */
function itemsInCycles(
  list: C['learningItems'],
  items: ReadonlyMap<string, C['learningItems'][number]>,
): string[] {
  // Tarjan's strongly connected components: an item is on a cycle if its component has more
  // than one member (self-prerequisites are rejected by the schema).
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cyclic: string[] = [];
  const visit = (v: string) => {
    idx.set(v, index);
    low.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of items.get(v)?.prerequisites ?? []) {
      if (!items.has(w)) continue;
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, idx.get(w)!));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      if (component.length > 1) cyclic.push(...component);
    }
  };
  for (const li of list) if (!idx.has(li.learningItemId)) visit(li.learningItemId);
  return cyclic.sort();
}
