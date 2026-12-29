// Whether a unit was looked at as a learner would see it (added 2026-12-29): the preview records
// nothing in the course, so the time of the last look is kept in this browser only. A look counts
// until the unit's next spot check, since what is there may have changed.
import type { UnitStatus } from '../gateway/types.ts';

const key = (courseId: string, unitId: string) => `soro.previewed.${courseId}.${unitId}`;

export function markPreviewed(courseId: string, unitId: string, now = new Date()) {
  try {
    window.localStorage.setItem(key(courseId, unitId), now.toISOString());
  } catch {
    // Without storage the preview is offered again.
  }
}

export function wasPreviewed(
  courseId: string,
  u: Pick<UnitStatus, 'unitId' | 'spotCheck'>,
): boolean {
  try {
    const at = window.localStorage.getItem(key(courseId, u.unitId));
    return !!at && at >= (u.spotCheck.at ?? '');
  } catch {
    return false;
  }
}
