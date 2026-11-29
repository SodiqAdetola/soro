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
  | 'PRACTISES_MISSING';

export type Violation = {
  code: ViolationCode;
  sectionId?: string;
  lessonId?: string;
  exerciseId?: string;
  learningItemId?: string;
  tipId?: string;
};

/** The parts of the course data the check reads. */
export type CurriculumInput = {
  course: {
    sections: (Pick<Section, 'sectionId' | 'order'> & {
      cefrLevel: CefrLevel;
      units: (Pick<Unit, 'unitId' | 'order' | 'lessons'> & { tipIds: string[] })[];
    })[];
  };
  lessons: Pick<Lesson, 'lessonId' | 'unitId' | 'exerciseIds'>[];
  exercises: (Pick<Exercise, 'exerciseId' | 'type' | 'modality'> & {
    practises: string[];
    introduces: string[];
    replacementExerciseId?: string | undefined;
  })[];
  learningItems: (Pick<LearningItem, 'learningItemId' | 'unitId'> & { prerequisites: string[] })[];
  tips: (Pick<Tip, 'tipId' | 'unitId' | 'blocks'> & { explainsLearningItemIds?: string[] })[];
};

type C = CurriculumInput;

export function checkCurriculum(
  course: C['course'] | Pick<Course, 'sections'>,
  lessons: C['lessons'],
  exercises: C['exercises'],
  learningItems: C['learningItems'],
  tips: C['tips'],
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
  const checkAt = (e: C['exercises'][number], unitId: string, lessonId: string) => {
    const at = { lessonId, exerciseId: e.exerciseId };
    if (learningItems.length && e.practises.length === 0) {
      out.push({ code: 'PRACTISES_MISSING', ...at });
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
    for (const id of e.introduces) if (items.has(id)) introduced.add(id);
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
