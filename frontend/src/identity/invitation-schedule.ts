// When to invite an anonymous learner to create an account (T096; FR-042; US5 scenarios 3 and 4):
// - first, after their first completed lesson;
// - after that, not until at least one more unit has been completed than when it was last shown;
// - only on the lesson-complete screen, so never mid-lesson; it never blocks anything, and every
//   showing counts as dismissed (the card can be closed, or simply left).
// A signed-in learner is never invited. Device-only state (`invitation_state`).
import { unitsInOrder, type CourseOutline } from '@soro/content-schema';
import type { Db } from '../db/index.ts';

export type InvitationState = { shownCount: number; unitsCompleted: number };

export function shouldInvite(ctx: {
  isAnonymous: boolean;
  completedLessons: number;
  completedUnits: number;
  state: InvitationState | null;
}): boolean {
  if (!ctx.isAnonymous || ctx.completedLessons < 1) return false;
  if (!ctx.state || ctx.state.shownCount === 0) return true;
  return ctx.completedUnits > ctx.state.unitsCompleted;
}

/** Units whose lessons are all completed. */
export function completedUnitCount(outline: CourseOutline, completed: ReadonlySet<string>): number {
  // A unit is complete when its review node is (FR-100); an outline from before review nodes
  // (T271) when all its lessons are.
  return unitsInOrder(outline.sections).filter((u) =>
    u.reviewLessonId
      ? completed.has(u.reviewLessonId)
      : u.lessons.length > 0 && u.lessons.every((l) => completed.has(l)),
  ).length;
}

export async function readInvitationState(db: Db): Promise<InvitationState | null> {
  const r = await db.getFirstAsync<{ shown_count: number; units_completed: number }>(
    'SELECT shown_count, units_completed FROM invitation_state WHERE id = 1',
  );
  return r ? { shownCount: r.shown_count, unitsCompleted: r.units_completed } : null;
}

export async function recordInvitationShown(
  db: Db,
  completedUnits: number,
  now: Date = new Date(),
): Promise<void> {
  await db.runAsync(
    'INSERT INTO invitation_state (id, shown_count, units_completed, last_shown_at) VALUES (1, 1, ?, ?) ' +
      'ON CONFLICT (id) DO UPDATE SET shown_count = shown_count + 1, ' +
      'units_completed = excluded.units_completed, last_shown_at = excluded.last_shown_at',
    completedUnits,
    now.toISOString(),
  );
}

/** Decides on the lesson-complete screen, and records the showing. */
export async function inviteAfterCompletion(
  db: Db,
  outline: CourseOutline,
  identity: { isAnonymous: boolean } | null,
): Promise<boolean> {
  if (!identity) return false;
  const completed = new Set(
    (await db.getAllAsync<{ lesson_id: string }>('SELECT lesson_id FROM completions')).map(
      (r) => r.lesson_id,
    ),
  );
  const completedUnits = completedUnitCount(outline, completed);
  const invite = shouldInvite({
    isAnonymous: identity.isAnonymous,
    completedLessons: completed.size,
    completedUnits,
    state: await readInvitationState(db),
  });
  if (invite) await recordInvitationShown(db, completedUnits);
  return invite;
}
