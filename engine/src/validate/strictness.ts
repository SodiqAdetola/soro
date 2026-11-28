// Strictness resolution (data-model.md `Exercise.strictness`; spec FR-017).
//
// For each dimension the profile declares, the first of these that is set wins:
//   1. the exercise's own author-set value;
//   2. the lesson's `defaultStrictness` (also author-set);
//   3. the FR-017 default by exercise type: `lenient` for typed exercises at every stage,
//      `strict` where the marks are shown to the learner (tiles, choice, matching).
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
  const fallback = TYPED.has(args.exercise.type) ? 'lenient' : 'strict';
  return Object.fromEntries(
    args.profile.dimensions.map((d) => [
      d.id,
      args.exercise.strictness?.[d.id] ?? args.lessonDefault?.[d.id] ?? fallback,
    ]),
  );
}
