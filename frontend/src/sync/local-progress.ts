// Local progress (T064; data-model.md device tables `completions`, `unlocks` and `attempts`;
// FR-005, FR-036). Completions and unlocks are grow-only sets: rows are only ever inserted, so a
// replayed lesson never loses anything. `hlc` stays NULL until the sync client fills it (T072,
// T080).
import { unitsInOrder, type CourseOutline } from '@soro/content-schema';
import type { Db } from '../db/index.ts';

export type Progress = { completed: ReadonlySet<string>; unlocked: ReadonlySet<string> };

/** What `attempts.state` holds: the engine session state and the saved answers (data-model.md
 * "Answer attempt"). Both are plain JSON; the session is validated by the engine on restore. */
export type AttemptRecord = { session: unknown; answers: unknown[] };

/** Every lesson ID in course order: sections by `order`, then units by `order`, then lessons as
 * the unit lists them. Unlocking follows this order across sections (FR-005). */
export function orderedLessonIds(outline: CourseOutline): string[] {
  return unitsInOrder(outline.sections).flatMap((u) => u.lessons);
}

export function nextLessonId(outline: CourseOutline, lessonId: string): string | undefined {
  const ids = orderedLessonIds(outline);
  const i = ids.indexOf(lessonId);
  return i < 0 ? undefined : ids[i + 1];
}

/** The first lesson is always unlocked; any other only once an unlock is recorded (FR-005). */
export function isUnlocked(outline: CourseOutline, progress: Progress, lessonId: string): boolean {
  return orderedLessonIds(outline)[0] === lessonId || progress.unlocked.has(lessonId);
}

export async function readProgress(db: Db): Promise<Progress> {
  const ids = async (table: 'completions' | 'unlocks') =>
    new Set(
      (await db.getAllAsync<{ lesson_id: string }>(`SELECT lesson_id FROM ${table}`)).map(
        (r) => r.lesson_id,
      ),
    );
  return { completed: await ids('completions'), unlocked: await ids('unlocks') };
}

/** Records a completed lesson, unlocks the next one and clears the finished attempt, together. */
export async function recordCompletion(
  db: Db,
  outline: CourseOutline,
  lessonId: string,
): Promise<void> {
  const next = nextLessonId(outline, lessonId);
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR IGNORE INTO completions (lesson_id) VALUES (?)', lessonId);
    if (next) await db.runAsync('INSERT OR IGNORE INTO unlocks (lesson_id) VALUES (?)', next);
    await db.runAsync('DELETE FROM attempts WHERE lesson_id = ?', lessonId);
  });
}

export async function saveAttempt(db: Db, lessonId: string, record: AttemptRecord): Promise<void> {
  await db.runAsync(
    'INSERT INTO attempts (lesson_id, state) VALUES (?, ?) ' +
      'ON CONFLICT (lesson_id) DO UPDATE SET state = excluded.state',
    lessonId,
    JSON.stringify(record),
  );
}

export async function loadAttempt(db: Db, lessonId: string): Promise<AttemptRecord | null> {
  const row = await db.getFirstAsync<{ state: string }>(
    'SELECT state FROM attempts WHERE lesson_id = ?',
    lessonId,
  );
  if (!row) return null;
  try {
    const v: unknown = JSON.parse(row.state);
    if (typeof v === 'object' && v !== null && !Array.isArray(v) && 'session' in v) {
      const answers = (v as { answers?: unknown }).answers;
      return {
        session: (v as { session: unknown }).session,
        answers: Array.isArray(answers) ? answers : [],
      };
    }
  } catch {
    // fall through
  }
  return null;
}

export async function clearAttempt(db: Db, lessonId: string): Promise<void> {
  await db.runAsync('DELETE FROM attempts WHERE lesson_id = ?', lessonId);
}
