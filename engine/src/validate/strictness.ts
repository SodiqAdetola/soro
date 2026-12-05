// Strictness resolution (data-model.md `Exercise.strictness`; spec FR-017).
//
// Typed exercises resolve to `ignore` for every dimension the profile declares, whatever the
// exercise or lesson sets: typed answers never require marks (constitution v3.0.0 Principle III;
// FR-017, 2026-12-04). Where the marks are shown to the learner (tiles, choice, matching), the
// first of these that is set wins, per dimension:
//   1. the exercise's own author-set value;
//   2. the lesson's `defaultStrictness` (also author-set);
//   3. `strict`.
// Keys the profile does not declare are dropped. Nothing here names a dimension.
import {
  TYPED_TYPES,
  type Exercise,
  type LanguageProfile,
  type StrictnessMap,
} from '@soro/content-schema';
import type { Strictness } from './index.ts';

const TYPED: ReadonlySet<string> = new Set(TYPED_TYPES);

export function resolveStrictness(args: {
  exercise: Pick<Exercise, 'type' | 'strictness'>;
  profile: Pick<LanguageProfile, 'dimensions'>;
  lessonDefault?: StrictnessMap | undefined;
}): Strictness {
  if (TYPED.has(args.exercise.type)) {
    return Object.fromEntries(args.profile.dimensions.map((d) => [d.id, 'ignore']));
  }
  return Object.fromEntries(
    args.profile.dimensions.map((d) => [
      d.id,
      args.exercise.strictness?.[d.id] ?? args.lessonDefault?.[d.id] ?? 'strict',
    ]),
  );
}
