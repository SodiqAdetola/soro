// The jump-ahead test's rules (T287; FR-102), without the device's storage: which units it
// covers, its queue (the engine's selectJumpAhead over the earlier units, the incomplete ones
// first) and its result (jumpAheadResult). jump-ahead.ts reads and records progress around these;
// the lesson runner and the review console's preview use them directly.
import type { CourseOutline, Exercise, LearningItem } from '@soro/content-schema';
import { unitsInOrder } from '@soro/content-schema';
import { jumpAheadResult, selectJumpAhead, type AttemptState } from '@soro/engine';

/** Earlier units whose review node is complete. */
export function completeUnits(outline: CourseOutline, completed: ReadonlySet<string>): Set<string> {
  return new Set(
    unitsInOrder(outline.sections)
      .filter((u) => (u.reviewLessonId ? completed.has(u.reviewLessonId) : false))
      .map((u) => u.unitId),
  );
}

/** The units before a section (by its jump-ahead lesson). */
export function unitsBefore(outline: CourseOutline, jumpLessonId: string) {
  const sections = [...outline.sections].sort((a, b) => a.order - b.order);
  const at = sections.findIndex((s) => s.jumpAheadLessonId === jumpLessonId);
  return at < 0 ? [] : unitsInOrder(sections.slice(0, at));
}

/** Whether the section's jump-ahead test is offered: only while an earlier unit is incomplete. */
export function jumpAheadOffered(
  outline: CourseOutline,
  jumpLessonId: string,
  completed: ReadonlySet<string>,
): boolean {
  const done = completeUnits(outline, completed);
  return unitsBefore(outline, jumpLessonId).some((u) => !done.has(u.unitId));
}

/** The test's queue, from the learner's completed lessons and attempt count. */
export function chooseJumpAheadQueue(args: {
  outline: CourseOutline;
  lessonId: string;
  pool: readonly Exercise[];
  learningItems: readonly LearningItem[];
  count: number;
  playable: (e: Exercise) => boolean;
  completed: ReadonlySet<string>;
  attemptNo: number;
}): string[] {
  const order = new Map(unitsBefore(args.outline, args.lessonId).map((u, i) => [u.unitId, i]));
  const unitOf = Object.fromEntries(
    [...args.learningItems]
      .filter((l) => order.has(l.unitId))
      .sort((a, b) => order.get(a.unitId)! - order.get(b.unitId)!)
      .map((l) => [l.learningItemId, l.unitId]),
  );
  return selectJumpAhead({
    pool: args.pool,
    unitOf,
    completeUnits: completeUnits(args.outline, args.completed),
    count: args.count,
    attemptNo: args.attemptNo,
    playable: args.playable,
  });
}

export type JumpAheadOutcome = {
  result: 'passed' | 'notPassed' | 'noResult';
  correct: number;
  answered: number;
  /** Correct answers needed to pass, out of those answered. */
  needed: number;
  completedUnits: string[];
};

/** Decides a finished test. `completedUnits` is left empty: recording a pass fills it. */
export function jumpAheadOutcome(
  outline: CourseOutline,
  state: Pick<AttemptState, 'answered' | 'missed'>,
): JumpAheadOutcome {
  const rules = outline.spine?.jumpAhead ?? { questions: 20, passShare: 0.85, minAnswered: 10 };
  const result = jumpAheadResult(state, rules);
  const correct = new Set(state.answered).size;
  const answered = new Set([...state.answered, ...(state.missed ?? [])]).size;
  const needed = Math.ceil((Math.round(rules.passShare * 100) * answered) / 100);
  return { result, correct, answered, needed, completedUnits: [] };
}
