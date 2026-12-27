// Withdrawn content in a lesson session (FR-013; data-model.md `Exercise.dependsOnItemIds`; T079).
// An exercise that depends on a withdrawn item is never presented: it leaves the queue as
// `skipped` with reason `withdrawn`, without penalty, so the lesson still completes (FR-029).
import type { Exercise } from '@soro/content-schema';

/** The exercises whose `dependsOnItemIds` include any withdrawn item. */
export function withdrawnExerciseIds(
  exercises: readonly Exercise[],
  withdrawnItemIds: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  if (withdrawnItemIds.size === 0) return out;
  for (const e of exercises) {
    if (e.dependsOnItemIds.some((id) => withdrawnItemIds.has(id))) out.add(e.exerciseId);
  }
  return out;
}
