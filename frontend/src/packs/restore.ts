// Keep and restore completed units' packs (T296; FR-039, FR-105, SC-038; contracts/lesson-pack.md
// "Kept and restored"). The app never deletes an installed pack on its own; this module only ever
// adds. When online, and on Wi-Fi when Wi-Fi only is on, it finds every pack of a completed unit
// (its core lessons and review node) that is not installed and that the learner has not deleted
// on this device (`pack_deletions`), and downloads them one at a time through the pack manager:
// staged, Range-resumed, verified and installed atomically. No prompt and no message: a failure
// stops this run and the next sync run tries again. It never runs while a lesson is in a
// network-sensitive step (`busy`).
import type { CourseOutline } from '@soro/content-schema';
import { unitsInOrder } from '@soro/content-schema';
import { readProgress } from '../sync/local-progress.ts';
import {
  downloadAllowed,
  downloadPack,
  type DownloadError,
  type ManagerDeps,
  type PackTarget,
} from './manager.ts';

export type RestoreResult = { restored: string[]; stoppedBy?: DownloadError | 'BUSY' };

/** A unit is complete when its review node is (FR-100); an outline from before review nodes
 * counts a unit complete when all its lessons are. */
export function completedUnitLessons(
  outline: Pick<CourseOutline, 'sections'>,
  completed: ReadonlySet<string>,
): { unitId: string; lessonId: string }[] {
  return unitsInOrder(outline.sections)
    .filter((u) =>
      u.reviewLessonId ? completed.has(u.reviewLessonId) : u.lessons.every((l) => completed.has(l)),
    )
    .flatMap((u) => u.lessons.map((lessonId) => ({ unitId: u.unitId, lessonId })));
}

export async function restoreCompletedPacks(args: {
  manager: ManagerDeps;
  courses: readonly { courseId: string; outline: Pick<CourseOutline, 'sections'> }[];
  /** `list_packs` for a course: the released version and size of each pack. */
  listPacks: (courseId: string) => Promise<(PackTarget & { lessonId: string })[]>;
  /** True while a lesson is in a network-sensitive step; the restore waits for the next run. */
  busy?: () => boolean;
}): Promise<RestoreResult> {
  const { db } = args.manager;
  const restored: string[] = [];
  const busy = args.busy ?? (() => false);
  if (busy()) return { restored, stoppedBy: 'BUSY' };
  const allowed = await downloadAllowed(db, args.manager.network);
  if (!allowed.ok) return { restored, stoppedBy: allowed.error };
  const { completed } = await readProgress(db);
  const ids = async (sql: string) =>
    new Set((await db.getAllAsync<{ pack_id: string }>(sql)).map((r) => r.pack_id));
  const installed = await ids('SELECT pack_id FROM packs');
  const deleted = await ids('SELECT pack_id FROM pack_deletions');
  for (const course of args.courses) {
    const wanted = completedUnitLessons(course.outline, completed).map(
      ({ unitId, lessonId }) => `${course.courseId}.${unitId}.${lessonId}`,
    );
    const missing = wanted.filter((id) => !installed.has(id) && !deleted.has(id));
    if (!missing.length) continue;
    const offered = new Map(
      (await args.listPacks(course.courseId).catch(() => [])).map((p) => [p.packId, p]),
    );
    for (const packId of missing) {
      const target = offered.get(packId);
      if (!target) continue;
      if (busy()) return { restored, stoppedBy: 'BUSY' };
      const r = await downloadPack(args.manager, target);
      if (!r.ok) return { restored, stoppedBy: r.error };
      restored.push(packId);
    }
  }
  return { restored };
}
