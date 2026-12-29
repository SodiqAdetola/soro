// One unit's status for the unit screens (added 2026-12-29), from the shared console data, read again
// on every visit so the counts are true.
import { useEffect } from 'react';
import { useConsoleData } from '../data/ConsoleData.tsx';
import { wasPreviewed } from '../preview/previewed.ts';

export function useUnit(courseId: string, unitId: string) {
  const { courses, statuses, reload } = useConsoleData();
  useEffect(() => void reload(), [reload, courseId, unitId]);
  const status = statuses[courseId];
  const units = status?.outcome.data?.units;
  const at = units?.findIndex((u) => u.unitId === unitId) ?? -1;
  const unit = units?.[at];
  const course = courses?.outcome.data?.find((c) => c.courseId === courseId);
  return {
    status,
    reload,
    course,
    unit,
    n: at + 1,
    hasAudio: course?.hasAudio !== false,
    previewed: !!unit && wasPreviewed(courseId, unit),
    lessonsBlocked: status?.outcome.data?.lessonsBlocked,
  };
}
