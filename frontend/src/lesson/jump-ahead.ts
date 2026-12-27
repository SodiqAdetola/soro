// The jump-ahead test on the device (T287; FR-102). Its queue is chosen offline with the engine's
// selectJumpAhead over the earlier units, the incomplete ones first; at the end jumpAheadResult
// decides, and a pass is recorded with recordJumpAhead (T286). Failing has no penalty.
import type { CourseOutline, Exercise, LearningItem } from '@soro/content-schema';
import { unitsInOrder } from '@soro/content-schema';
import { jumpAheadResult, selectJumpAhead, type AttemptState } from '@soro/engine';
import type { Db } from '../db/index.ts';
import { clearAttempt, readProgress, recordJumpAhead } from '../sync/local-progress.ts';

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

export async function selectJumpAheadQueue(args: {
  db: Db;
  outline: CourseOutline;
  lessonId: string;
  pool: readonly Exercise[];
  learningItems: readonly LearningItem[];
  count: number;
  playable: (e: Exercise) => boolean;
}): Promise<string[]> {
  const order = new Map(unitsBefore(args.outline, args.lessonId).map((u, i) => [u.unitId, i]));
  const unitOf = Object.fromEntries(
    [...args.learningItems]
      .filter((l) => order.has(l.unitId))
      .sort((a, b) => order.get(a.unitId)! - order.get(b.unitId)!)
      .map((l) => [l.learningItemId, l.unitId]),
  );
  const { completed } = await readProgress(args.db);
  const attemptNo =
    (
      await args.db.getFirstAsync<{ n: number }>(
        'SELECT COUNT(DISTINCT attempt_id) AS n FROM item_outcomes WHERE lesson_id = ?',
        args.lessonId,
      )
    )?.n ?? 0;
  return selectJumpAhead({
    pool: args.pool,
    unitOf,
    completeUnits: completeUnits(args.outline, completed),
    count: args.count,
    attemptNo,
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

/** Decides the result and, on a pass, records it (one transaction, with sync ops). */
export async function finishJumpAhead(
  db: Db,
  outline: CourseOutline,
  lessonId: string,
  state: Pick<AttemptState, 'answered' | 'missed'>,
): Promise<JumpAheadOutcome> {
  const rules = outline.spine?.jumpAhead ?? { questions: 20, passShare: 0.85, minAnswered: 10 };
  const result = jumpAheadResult(state, rules);
  const correct = new Set(state.answered).size;
  const answered = new Set([...state.answered, ...(state.missed ?? [])]).size;
  const needed = Math.ceil((Math.round(rules.passShare * 100) * answered) / 100);
  if (result === 'passed') {
    const { completedUnits } = await recordJumpAhead(db, outline, lessonId);
    return { result, correct, answered, needed, completedUnits };
  }
  await clearAttempt(db, lessonId);
  return { result, correct, answered, needed, completedUnits: [] };
}
