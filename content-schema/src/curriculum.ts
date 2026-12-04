// The teach-before-test check (data-model.md "Teach-before-test check"; FR-069 to FR-072;
// T196). A pure function used by `soro pack build` and `soro content verify`. It walks the course
// order (section, unit, lesson, then position in `exerciseIds`) and returns every violation.
//
// It never reads a language code, a profile or any item text (Principle I): only IDs, exercise
// types and course structure. A replacement exercise is checked at the position of the exercise
// it replaces. Grapheme limits on Tip text need the item text, so the pack builder checks them.
import type { CefrLevel, Course, Lesson, Section, Unit } from './course.ts';
import { cefrLevelSchema, unitsInOrder } from './course.ts';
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
  | 'RECYCLE_UNUSED';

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

/** The parts of the course data the check reads. */
export type CurriculumInput = {
  course: {
    /** The spine the course follows; checked only with the spine (build-only). */
    spineId?: string | undefined;
    sections: (Pick<Section, 'sectionId' | 'order'> & {
      cefrLevel: CefrLevel;
      units: (Pick<Unit, 'unitId' | 'order' | 'lessons'> & {
        tipIds: string[];
        spineUnitId?: string | undefined;
        /** Items from earlier units this unit deliberately reuses (FR-104). */
        recycledItemIds?: string[] | undefined;
      })[];
    })[];
  };
  lessons: Pick<Lesson, 'lessonId' | 'unitId' | 'exerciseIds'>[];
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

  for (const unit of units) {
    for (const lessonId of unit.lessons) {
      const lesson = lessonById.get(lessonId);
      if (!lesson) continue;
      for (const exerciseId of lesson.exerciseIds) {
        // The exercise and its replacement chain, all at this position.
        const seen = new Set<string>();
        let e = exerciseById.get(exerciseId);
        while (e && !seen.has(e.exerciseId)) {
          seen.add(e.exerciseId);
          checkAt(e, unit.unitId, lessonId);
          e = e.replacementExerciseId ? exerciseById.get(e.replacementExerciseId) : undefined;
        }
      }
    }
  }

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
      // Each recycled item comes from an earlier unit and is used in one of this unit's sentences.
      for (const id of u.recycledItemIds ?? []) {
        const li = items.get(id);
        const from = li ? unitIndex.get(li.unitId) : undefined;
        if (from === undefined || from >= ui || !used.has(id)) {
          out.push({ code: 'RECYCLE_UNUSED', unitId: u.unitId, learningItemId: id });
        }
      }
      for (const id of introducedIn.get(u.unitId) ?? []) {
        if (items.get(id)?.kind === 'word' && !used.has(id)) {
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
