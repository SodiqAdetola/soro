// The jump-ahead test on the device (T287; FR-102). Its queue is chosen offline with the engine's
// selectJumpAhead over the earlier units, the incomplete ones first; at the end jumpAheadResult
// decides, and a pass is recorded with recordJumpAhead (T286). Failing has no penalty. The rules
// themselves are in jump-ahead-rules.ts; this module reads and records the device's progress.
import type { CourseOutline, Exercise, LearningItem } from '@soro/content-schema';
import type { AttemptState } from '@soro/engine';
import type { Db } from '../db/index.ts';
import { clearAttempt, readProgress, recordJumpAhead } from '../sync/local-progress.ts';
import { lessonAttemptCount } from './review.ts';
import {
  chooseJumpAheadQueue,
  jumpAheadOutcome,
  type JumpAheadOutcome,
} from './jump-ahead-rules.ts';

export {
  completeUnits,
  jumpAheadOffered,
  unitsBefore,
  type JumpAheadOutcome,
} from './jump-ahead-rules.ts';

export async function selectJumpAheadQueue(args: {
  db: Db;
  outline: CourseOutline;
  lessonId: string;
  pool: readonly Exercise[];
  learningItems: readonly LearningItem[];
  count: number;
  playable: (e: Exercise) => boolean;
}): Promise<string[]> {
  const { db, ...rest } = args;
  const { completed } = await readProgress(db);
  return chooseJumpAheadQueue({
    ...rest,
    completed,
    attemptNo: await lessonAttemptCount(db, args.lessonId),
  });
}

/** Decides the result and, on a pass, records it (one transaction, with sync ops). */
export async function finishJumpAhead(
  db: Db,
  outline: CourseOutline,
  lessonId: string,
  state: Pick<AttemptState, 'answered' | 'missed'>,
): Promise<JumpAheadOutcome> {
  const outcome = jumpAheadOutcome(outline, state);
  if (outcome.result === 'passed') {
    const { completedUnits } = await recordJumpAhead(db, outline, lessonId);
    return { ...outcome, completedUnits };
  }
  await clearAttempt(db, lessonId);
  return outcome;
}
