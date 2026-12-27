// Modality skips in a lesson session (FR-027, FR-028, FR-032; data-model.md
// `Exercise.replacementExerciseId`; T106).
//
// With a modality skipped ("can't listen now", or listening turned off), a queued exercise of
// that modality is not presentable. With listening skipped, neither is an audio-dependent
// speaking exercise (`listenRepeat`, `dialogueRespond`). An exercise that is not presentable is
// replaced in place by its `replacementExerciseId` when that exercise is presentable; otherwise
// it is removed. Either way it is recorded in `skipped` (reason `replaced` or `modality`), never as
// an answer, so nothing counts as an error and the lesson still completes (FR-029).
import { isAudioDependent, type Exercise, type Modality } from '@soro/content-schema';

export type ModalitySkip = { exerciseId: string; reason: 'modality' | 'replaced' };

export function isPresentable(e: Exercise, skipped: ReadonlySet<Modality>): boolean {
  if (skipped.has(e.modality)) return false;
  return !(skipped.has('listening') && isAudioDependent(e.type));
}

/** The queue with every exercise that is not presentable replaced or removed, and the skips to
 * record. A replacement is not queued a second time when it is already queued or answered. */
export function applyModalitySkips(
  queue: readonly string[],
  answered: readonly string[],
  catalogue: ReadonlyMap<string, Exercise>,
  skippedModalities: readonly Modality[],
): { queue: string[]; skips: ModalitySkip[] } {
  const skipped = new Set(skippedModalities);
  if (skipped.size === 0) return { queue: [...queue], skips: [] };
  const ok = (id: string) => isPresentable(catalogue.get(id)!, skipped);
  const kept = new Set([...answered, ...queue.filter(ok)]);
  const out: string[] = [];
  const skips: ModalitySkip[] = [];
  const recorded = new Set<string>();
  for (const id of queue) {
    if (ok(id)) {
      out.push(id);
      continue;
    }
    const rid = catalogue.get(id)!.replacementExerciseId;
    const replacement = rid === undefined ? undefined : catalogue.get(rid);
    const replaced = replacement !== undefined && isPresentable(replacement, skipped);
    if (replaced && !kept.has(replacement.exerciseId)) {
      out.push(replacement.exerciseId);
      kept.add(replacement.exerciseId);
    }
    if (!recorded.has(id)) {
      recorded.add(id);
      skips.push({ exerciseId: id, reason: replaced ? 'replaced' : 'modality' });
    }
  }
  return { queue: out, skips };
}
