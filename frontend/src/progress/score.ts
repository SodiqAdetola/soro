// The Soro Score on the device (T285; FR-100): worked out from the outline (each unit's review
// node and spine points, and the spine's bands) and the local completions, offline. The engine's
// soroScore does the counting; a unit without points (an outline from before T263) counts none.
import type { CourseOutline } from '@soro/content-schema';
import { unitsInOrder } from '@soro/content-schema';
import { soroScore } from '@soro/engine';

export function courseScore(outline: CourseOutline, completed: ReadonlySet<string>) {
  const bands = outline.spine?.bands;
  if (!bands?.length) return undefined;
  const units = unitsInOrder(outline.sections).flatMap((u) =>
    u.reviewLessonId && u.points !== undefined
      ? [{ unitId: u.unitId, reviewLessonId: u.reviewLessonId, points: u.points }]
      : [],
  );
  return soroScore({ units, completed, bands });
}
