// The review node and the section review node on the device (T276; FR-095, FR-103). At the start
// of an attempt the queue is chosen offline from the per-item history (`item_outcomes`) with the
// engine's selectReview / selectSectionReview: about 70% from the node's own pool and 30% from
// the exercises of earlier units' packs that are installed on this device (core lessons and
// review nodes of any earlier unit; for a section review node, of units before the section).
// Everything is read from local storage: a review never downloads anything, and an earlier pack
// that is not installed is simply not used.
import type {
  ContentItem,
  CourseOutline,
  Exercise,
  LearningItem,
  Lesson,
} from '@soro/content-schema';
import { unitsInOrder } from '@soro/content-schema';
import { rankWeakItems, selectReview, selectSectionReview } from '@soro/engine';
import type { Db } from '../db/index.ts';
import type { InstalledCourse } from '../packs/installed.ts';

export type ReviewMaterial = {
  /** Exercises, items and learning items of the installed earlier packs. */
  exercises: Exercise[];
  items: ContentItem[];
  learningItems: LearningItem[];
  /** The pack directory holding each earlier item, for its media. */
  itemDirs: Map<string, string>;
};

/** The units before the node: for a unit's review node, every earlier unit; for a section
 * review node, every unit of an earlier section. And the node's own units. */
export function reviewScope(outline: Pick<CourseOutline, 'sections'>, lesson: Lesson) {
  const units = unitsInOrder(outline.sections);
  if (lesson.kind === 'sectionReview') {
    const sections = [...outline.sections].sort((a, b) => a.order - b.order);
    const at = sections.findIndex((s) => s.sectionId === lesson.sectionId);
    const own = at < 0 ? [] : [...sections[at]!.units].sort((a, b) => a.order - b.order);
    const first = own[0] ? units.indexOf(own[0]) : 0;
    return { earlier: units.slice(0, first), own };
  }
  const at = units.findIndex((u) => u.unitId === lesson.unitId);
  return { earlier: units.slice(0, Math.max(at, 0)), own: at < 0 ? [] : [units[at]!] };
}

/** The exercises of every installed pack of the earlier units, from local storage only. */
export function earlierMaterial(
  course: InstalledCourse,
  earlierUnitLessons: string[],
): ReviewMaterial {
  const out: ReviewMaterial = { exercises: [], items: [], learningItems: [], itemDirs: new Map() };
  const seen = new Set<string>();
  for (const id of earlierUnitLessons) {
    const installed = course.lessons.get(id);
    if (!installed) continue;
    const pack = installed.pack.lesson;
    for (const e of pack.exercises) {
      if (!seen.has(e.exerciseId)) {
        seen.add(e.exerciseId);
        out.exercises.push(e);
      }
    }
    for (const i of pack.items) {
      if (!out.itemDirs.has(i.itemId)) {
        out.itemDirs.set(i.itemId, installed.dir);
        out.items.push(i);
      }
    }
    for (const l of pack.learningItems) {
      if (!out.learningItems.some((x) => x.learningItemId === l.learningItemId)) {
        out.learningItems.push(l);
      }
    }
  }
  return out;
}

/** One recorded item outcome, as the review selection ranks them. */
export type OutcomeRecord = {
  outcomeId: string;
  learningItemId: string;
  outcome: 'correct' | 'acceptedWithDifferences' | 'incorrect' | 'skipped';
  hlc: string;
};

/** Attempts of a lesson that recorded outcomes on this device. */
export async function lessonAttemptCount(db: Db, lessonId: string): Promise<number> {
  return (
    (
      await db.getFirstAsync<{ n: number }>(
        'SELECT COUNT(DISTINCT attempt_id) AS n FROM item_outcomes WHERE lesson_id = ?',
        lessonId,
      )
    )?.n ?? 0
  );
}

/** The course's item history on this device. */
export async function itemHistory(db: Db, courseId: string): Promise<OutcomeRecord[]> {
  const rows = await db.getAllAsync<{
    outcome_id: string;
    learning_item_id: string;
    outcome: OutcomeRecord['outcome'];
    hlc: string | null;
  }>(
    'SELECT outcome_id, learning_item_id, outcome, hlc FROM item_outcomes WHERE course_id = ?',
    courseId,
  );
  return rows.map((h) => ({
    outcomeId: h.outcome_id,
    learningItemId: h.learning_item_id,
    outcome: h.outcome,
    hlc: h.hlc ?? '',
  }));
}

/** Chooses the attempt's queue from the item history, without the device's storage.
 * `playable` leaves out what this attempt cannot present. With no history (a new learner),
 * the engine's selection uses its no-history fallback. */
export function chooseReviewQueue(args: {
  outline: Pick<CourseOutline, 'sections'>;
  lesson: Lesson;
  pool: readonly Exercise[];
  poolLearningItems: readonly LearningItem[];
  /** Earlier units' material (earlierMaterial). */
  material: Pick<ReviewMaterial, 'exercises' | 'learningItems'>;
  history: readonly OutcomeRecord[];
  attemptNo: number;
  playable: (e: Exercise) => boolean;
}): string[] {
  const { lesson, material, history: records } = args;
  const { earlier, own } = reviewScope(args.outline, lesson);
  const unitIds = own.map((u) => u.unitId);
  const itemsOf = (list: readonly LearningItem[], units: readonly string[]) =>
    units.flatMap((u) => list.filter((l) => l.unitId === u).map((l) => l.learningItemId));
  const ownItems = itemsOf(args.poolLearningItems, unitIds);
  const earlierItems = itemsOf(
    material.learningItems,
    earlier.map((u) => u.unitId),
  );
  const common = {
    pool: [...args.pool].filter((e) => lesson.exerciseIds.includes(e.exerciseId)),
    ranked: rankWeakItems(records, ownItems),
    earlier: material.exercises,
    earlierRanked: rankWeakItems(records, earlierItems),
    count: lesson.presentCount ?? lesson.exerciseIds.length,
    // The attempt number varies which exercise of an item is used.
    attemptNo: args.attemptNo,
    playable: args.playable,
  };
  return lesson.kind === 'sectionReview'
    ? selectSectionReview({
        ...common,
        rankedByUnit: unitIds.map((u) =>
          rankWeakItems(records, itemsOf(args.poolLearningItems, [u])),
        ),
      })
    : selectReview(common);
}

/** Chooses the attempt's queue. `playable` leaves out what this attempt cannot present. */
export async function selectReviewQueue(args: {
  db: Db;
  course: InstalledCourse;
  lesson: Lesson;
  pool: readonly Exercise[];
  poolLearningItems: readonly LearningItem[];
  playable: (e: Exercise) => boolean;
}): Promise<{ queue: string[]; material: ReviewMaterial }> {
  const { db, course, lesson } = args;
  const { earlier } = reviewScope(course.outline, lesson);
  const material = earlierMaterial(
    course,
    earlier.flatMap((u) => u.lessons),
  );
  const queue = chooseReviewQueue({
    outline: course.outline,
    lesson,
    pool: args.pool,
    poolLearningItems: args.poolLearningItems,
    material,
    history: await itemHistory(db, course.courseId),
    attemptNo: await lessonAttemptCount(db, lesson.lessonId),
    playable: args.playable,
  });
  return { queue, material };
}

/** A saved review attempt may queue an exercise from an earlier pack the learner has since
 * deleted: it is removed as skipped (T276), so the attempt carries on. */
export function withoutMissingExercises(raw: unknown, exercises: readonly Exercise[]): unknown {
  const state = raw as { queue?: unknown; skipped?: unknown } | null;
  if (!state || !Array.isArray(state.queue) || !Array.isArray(state.skipped)) return raw;
  const have = new Set(exercises.map((e) => e.exerciseId));
  const missing = (state.queue as string[]).filter((id) => !have.has(id));
  if (!missing.length) return raw;
  return {
    ...state,
    queue: (state.queue as string[]).filter((id) => have.has(id)),
    skipped: [
      ...(state.skipped as unknown[]),
      ...[...new Set(missing)].map((exerciseId) => ({ exerciseId, reason: 'mediaFailure' })),
    ],
  };
}
