// Grades an exercise answer with the engine (FR-014 to FR-021). The answer's language is the
// language of its accepted items: the target profile for target-language answers, the base
// profile for typed base-language answers (decided 2026-11-28). Strictness comes from the
// exercise, then the lesson default, then the FR-017 default by type (engine resolveStrictness).
import type { ContentItem, Exercise, StrictnessMap } from '@soro/content-schema';
import {
  joinWords,
  resolveStrictness,
  validateAnswer,
  type Difference,
  type EngineUnavailable,
  type LanguageProfile,
  type Outcome,
} from '@soro/engine';

export type AnswerInput =
  | { kind: 'typed'; value: string }
  | { kind: 'tiles'; value: string[] }
  | { kind: 'selected'; optionItemId: string }
  | { kind: 'pairs'; pairs: { promptItemId: string; optionItemId: string }[] };

export type Graded = {
  outcome: Outcome;
  /** The correct form shown after answering (FR-018), exactly as authored. */
  matched: string;
  differences: Difference[];
  wordsWithDifferences: number[];
  /** The profile of the answer's language: segments `matched` and names its dimensions. */
  profile: LanguageProfile;
  /** For match pairs: each prompt with its correct answer. */
  pairs?: { prompt: string; answer: string }[];
  /** What the learner gave, as saved in the attempt (data-model.md "Answer attempt"). */
  input: { kind: 'typed' | 'tiles' | 'selected'; value?: string };
};

export type GradeContext = {
  items: ReadonlyMap<string, ContentItem>;
  target: LanguageProfile;
  base: LanguageProfile;
  lessonDefault?: StrictnessMap | undefined;
};

/** The profile for an exercise's answers: the language of its first accepted item. */
export function answerProfile(exercise: Exercise, ctx: GradeContext): LanguageProfile {
  const item = ctx.items.get(exercise.accepted[0]!.itemId);
  return item &&
    item.languageCode === ctx.base.languageCode &&
    item.languageCode !== ctx.target.languageCode
    ? ctx.base
    : ctx.target;
}

export const itemText = (ctx: GradeContext, itemId: string): string =>
  ctx.items.get(itemId)?.text ?? '';

const WORST: Record<Outcome, number> = { correct: 0, acceptedWithDifferences: 1, incorrect: 2 };

export function gradeExercise(
  exercise: Exercise,
  answer: AnswerInput,
  ctx: GradeContext,
): Graded | EngineUnavailable {
  const profile = answerProfile(exercise, ctx);
  const strictness = resolveStrictness({ exercise, profile, lessonDefault: ctx.lessonDefault });
  const validate = (input: string, accepted: string[]) =>
    validateAnswer({ input, accepted, profile, strictness });

  if (answer.kind === 'pairs') {
    let outcome: Outcome = 'correct';
    const pairs = exercise.promptItemIds.map((promptId, i) => ({
      prompt: itemText(ctx, promptId),
      answer: exercise.accepted[i]?.text ?? '',
    }));
    for (const [i, promptId] of exercise.promptItemIds.entries()) {
      const chosen = answer.pairs.find((p) => p.promptItemId === promptId);
      const expected = exercise.accepted[i]?.text;
      if (!chosen || expected === undefined) {
        outcome = 'incorrect';
        continue;
      }
      const r = validate(itemText(ctx, chosen.optionItemId), [expected]);
      if (!('outcome' in r)) return r;
      if (WORST[r.outcome] > WORST[outcome]) outcome = r.outcome;
    }
    return {
      outcome,
      matched: pairs.map((p) => p.answer).join(', '),
      differences: [],
      wordsWithDifferences: [],
      profile,
      pairs,
      input: { kind: 'selected' },
    };
  }

  const value =
    answer.kind === 'typed'
      ? answer.value
      : answer.kind === 'tiles'
        ? joinWords(answer.value, profile)
        : itemText(ctx, answer.optionItemId);
  const r = validate(
    value,
    exercise.accepted.map((a) => a.text),
  );
  if (!('outcome' in r)) return r;
  return {
    ...r,
    profile,
    input: { kind: answer.kind === 'selected' ? 'selected' : answer.kind, value },
  };
}
