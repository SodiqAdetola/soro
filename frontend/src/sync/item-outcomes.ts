// Per-item history on the device (data-model.md device table `item_outcomes`; FR-071, FR-073;
// T203). Each answer appends one row per practised learning item, in the same transaction as the
// attempt write (FR-036), so the history and the saved attempt never disagree. Rows hold only
// IDs, outcomes and dimension IDs: never answer text or audio. The sync client (T209) sends rows
// not yet synced as one `recordItemOutcomes` op per answer attempt (op ID = attempt ID).
import type { ItemOutcome } from '@soro/engine';
import type { Db } from '../db/index.ts';
import { uuidv7 } from '../lib/uuidv7.ts';
import { writeAttempt, type AttemptRecord } from './local-progress.ts';
import { nextHlc } from './outbox.ts';

export type InputKind = 'typed' | 'tiles' | 'selected' | 'spoken';

/** The item outcomes of one answer attempt. */
export type AttemptOutcomes = {
  attemptId: string;
  courseId: string;
  lessonId: string;
  exerciseId: string;
  inputKind: InputKind;
  items: readonly ItemOutcome[];
};

/** Saves the attempt state and appends its item outcomes, together. */
export async function saveAnswer(
  db: Db,
  lessonId: string,
  record: AttemptRecord,
  outcomes: AttemptOutcomes | undefined,
  newId: () => string = () => uuidv7(),
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await writeAttempt(db, lessonId, record);
    // One HLC for the attempt's item outcomes: they sync as one recordItemOutcomes op (T209).
    const hlc = outcomes?.items.length ? await nextHlc(db) : null;
    for (const item of outcomes?.items ?? []) {
      await db.runAsync(
        'INSERT INTO item_outcomes (outcome_id, attempt_id, course_id, lesson_id, exercise_id, ' +
          'learning_item_id, outcome, dimension_ids, input_kind, hlc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        newId(),
        outcomes!.attemptId,
        outcomes!.courseId,
        outcomes!.lessonId,
        outcomes!.exerciseId,
        item.learningItemId,
        item.outcome,
        JSON.stringify(item.dimensionIds),
        outcomes!.inputKind,
        hlc,
      );
    }
  });
}

/** Items with any non-skipped recorded outcome in this course: what the learner has met
 * (`seenLearningItemIds`, FR-071). */
export async function seenLearningItemIds(db: Db, courseId: string): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ learning_item_id: string }>(
    "SELECT DISTINCT learning_item_id FROM item_outcomes WHERE course_id = ? AND outcome != 'skipped'",
    courseId,
  );
  return new Set(rows.map((r) => r.learning_item_id));
}

/** Tips already shown at unit start on this device (device-only; FR-072). */
export async function seenTipIds(db: Db): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ tip_id: string }>('SELECT tip_id FROM tips_seen');
  return new Set(rows.map((r) => r.tip_id));
}

export async function markTipSeen(db: Db, tipId: string, now: () => Date = () => new Date()) {
  await db.runAsync(
    'INSERT OR IGNORE INTO tips_seen (tip_id, at) VALUES (?, ?)',
    tipId,
    now().toISOString(),
  );
}
