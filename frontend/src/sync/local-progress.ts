// Local progress (T064; data-model.md device tables `completions`, `unlocks` and `attempts`;
// FR-005, FR-036). Completions and unlocks are grow-only sets: rows are only ever inserted, so a
// replayed lesson never loses anything. Every write appends its sync op in the same transaction
// and stores the op's HLC on the row (T080, outbox.ts). A finished or abandoned attempt is kept as
// a cleared attempt (`state` JSON null) with its HLC, so the clear syncs like any other write.
import { courseLessonOrder, unitsInOrder, type CourseOutline } from '@soro/content-schema';
import type { Db } from '../db/index.ts';
import { appendOp } from './outbox.ts';

export type Progress = { completed: ReadonlySet<string>; unlocked: ReadonlySet<string> };

/** What `attempts.state` holds: the engine session state and the saved answers (data-model.md
 * "Answer attempt"). Both are plain JSON; the session is validated by the engine on restore. */
export type AttemptRecord = { session: unknown; answers: unknown[] };

/** Every lesson ID in course order: sections by `order`, then units by `order`, then lessons as
 * the unit lists them (its review node last), then the section review node. Unlocking follows
 * this order across sections (FR-005); jump-ahead tests are not in it (FR-102). */
export function orderedLessonIds(outline: CourseOutline): string[] {
  return courseLessonOrder(outline.sections);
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
    const done = await appendOp(db, { kind: 'completeLesson', lessonId });
    await db.runAsync(
      'INSERT INTO completions (lesson_id, hlc) VALUES (?, ?) ' +
        'ON CONFLICT (lesson_id) DO UPDATE SET hlc = coalesce(completions.hlc, excluded.hlc)',
      lessonId,
      done,
    );
    if (next) {
      const unlocked = await appendOp(db, { kind: 'unlockLesson', lessonId: next });
      await db.runAsync(
        'INSERT INTO unlocks (lesson_id, hlc) VALUES (?, ?) ' +
          'ON CONFLICT (lesson_id) DO UPDATE SET hlc = coalesce(unlocks.hlc, excluded.hlc)',
        next,
        unlocked,
      );
    }
    await writeAttempt(db, lessonId, null);
  });
}

/** Records a passed jump-ahead test (T286; FR-102): a completion for every lesson of every unit
 * before the test's section and for every earlier section's section review node, and the unlock
 * of the section's first lesson, each with its op, in one transaction. The test itself is not a
 * completion and no item outcome is recorded. Completions are grow-only, so lessons completed
 * before keep their HLC. Returns the units marked complete, for the result screen. */
export async function recordJumpAhead(
  db: Db,
  outline: CourseOutline,
  jumpLessonId: string,
): Promise<{ completedUnits: string[] }> {
  const sections = [...outline.sections].sort((a, b) => a.order - b.order);
  const section = sections.find((s) => s.jumpAheadLessonId === jumpLessonId);
  if (!section) throw new Error(`recordJumpAhead: ${jumpLessonId} is not a jump-ahead test`);
  const earlier = sections.filter((s) => s.order < section.order);
  const units = unitsInOrder(earlier);
  const lessons = courseLessonOrder(earlier);
  const first = unitsInOrder([section])[0]?.lessons[0];
  await db.withTransactionAsync(async () => {
    for (const lessonId of lessons) {
      const hlc = await appendOp(db, { kind: 'completeLesson', lessonId });
      await db.runAsync(
        'INSERT INTO completions (lesson_id, hlc) VALUES (?, ?) ' +
          'ON CONFLICT (lesson_id) DO UPDATE SET hlc = coalesce(completions.hlc, excluded.hlc)',
        lessonId,
        hlc,
      );
    }
    if (first) {
      const hlc = await appendOp(db, { kind: 'unlockLesson', lessonId: first });
      await db.runAsync(
        'INSERT INTO unlocks (lesson_id, hlc) VALUES (?, ?) ' +
          'ON CONFLICT (lesson_id) DO UPDATE SET hlc = coalesce(unlocks.hlc, excluded.hlc)',
        first,
        hlc,
      );
    }
    await writeAttempt(db, jumpLessonId, null);
  });
  return { completedUnits: units.map((u) => u.unitId) };
}

/** Writes `attempts` and appends its putAttempt op. Call inside a transaction. Only the engine
 * session state is synced, never the saved answers (they may hold answer text). */
export async function writeAttempt(db: Db, lessonId: string, record: AttemptRecord | null) {
  const hlc = await appendOp(db, {
    kind: 'putAttempt',
    lessonId,
    state: record ? record.session : null,
  });
  await db.runAsync(
    'INSERT INTO attempts (lesson_id, state, hlc) VALUES (?, ?, ?) ' +
      'ON CONFLICT (lesson_id) DO UPDATE SET state = excluded.state, hlc = excluded.hlc',
    lessonId,
    JSON.stringify(record),
    hlc,
  );
}

export async function saveAttempt(db: Db, lessonId: string, record: AttemptRecord): Promise<void> {
  await db.withTransactionAsync(() => writeAttempt(db, lessonId, record));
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
  await db.withTransactionAsync(() => writeAttempt(db, lessonId, null));
}
