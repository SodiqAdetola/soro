// Per-item outcome attribution (contracts/engine-api.md "Per-item outcomes"; data-model.md
// "Answer attempt"; FR-073; T202).
//
// Each difference (or not-recognised spoken word) is located by its word index in the matched
// answer. Forms are found in the matched answer with the profile's tokenizer, never by spaces,
// so a `segmentation: none` language works the same. A difference inside a match of one of an
// item's forms is attributed to that item. An item with none is `correct`. If any difference
// cannot be attributed, or the answer is wrong with nothing to locate (a choice, or a language
// with no `letter` dimension), every item gets the exercise outcome. No answer text is returned.
import type { LanguageProfile, LearningItem } from '@soro/content-schema';
import type { Difference, DimensionId } from '../classify/index.ts';
import { normalize } from '../normalize/index.ts';
import { tokenize } from '../tokenize/index.ts';
import type { Outcome } from '../validate/index.ts';

export type ItemOutcomeValue = Outcome | 'skipped';

export type ItemOutcome = {
  learningItemId: string;
  outcome: ItemOutcomeValue;
  dimensionIds: DimensionId[];
};

/** A spoken word's result (data-model.md "Answer attempt" `words`). */
export type WordResult = {
  index: number;
  expected: string;
  status: 'recognised' | 'notRecognised';
};

export type AttributeArgs = {
  exercise: { practises: readonly string[] };
  /** The lesson's learning items (lesson.json). */
  learningItems: readonly Pick<LearningItem, 'learningItemId' | 'formItemIds'>[];
  /** The text of each form item. */
  formTexts: Readonly<Record<string, string>>;
  result: {
    outcome: ItemOutcomeValue;
    matched?: string;
    differences?: readonly Pick<Difference, 'dimensionId' | 'position'>[];
    words?: readonly WordResult[];
  };
  /** The profile that graded the answer. */
  profile: LanguageProfile;
};

/** A token key for matching forms: NFC, lowercased, without punctuation (FR-020). */
const key = (s: string) => normalize(s).toLowerCase().replace(/\p{P}/gu, '');

type Mark = { token: number; dimensionId?: DimensionId };

export function attributeItemOutcomes(args: AttributeArgs): ItemOutcome[] {
  const { exercise, result, profile } = args;
  const outcome = result.outcome;
  const all = (dimensionIds: DimensionId[]) =>
    exercise.practises.map((learningItemId) => ({ learningItemId, outcome, dimensionIds }));

  if (outcome === 'skipped' || outcome === 'correct') return all([]);

  const marks: Mark[] = [
    ...(result.differences ?? []).map((d) => ({
      token: d.position.token,
      dimensionId: d.dimensionId,
    })),
    ...(result.words ?? [])
      .filter((w) => w.status === 'notRecognised')
      .map((w) => ({ token: w.index })),
  ];
  const allDims = distinct(marks.flatMap((m) => (m.dimensionId ? [m.dimensionId] : [])));
  if (marks.length === 0 || result.matched === undefined) return all(allDims);

  // The token positions each practised item's forms cover in the matched answer.
  const answer = tokenize(result.matched, profile).map((t) => key(t.text));
  const forms = new Map(args.learningItems.map((l) => [l.learningItemId, l.formItemIds]));
  const covered = new Map<string, Set<number>>();
  for (const id of exercise.practises) {
    const positions = new Set<number>();
    for (const formId of forms.get(id) ?? []) {
      const text = args.formTexts[formId];
      if (text === undefined) continue;
      const form = tokenize(text, profile)
        .map((t) => key(t.text))
        .filter((t) => t !== '');
      if (!form.length) continue;
      for (let i = 0; i + form.length <= answer.length; i++) {
        if (form.every((t, k) => answer[i + k] === t)) {
          for (let k = 0; k < form.length; k++) positions.add(i + k);
        }
      }
    }
    covered.set(id, positions);
  }

  const owners = (token: number) => exercise.practises.filter((id) => covered.get(id)!.has(token));
  if (marks.some((m) => owners(m.token).length === 0)) return all(allDims);

  return exercise.practises.map((learningItemId) => {
    const mine = marks.filter((m) => covered.get(learningItemId)!.has(m.token));
    return mine.length
      ? {
          learningItemId,
          outcome,
          dimensionIds: distinct(mine.flatMap((m) => (m.dimensionId ? [m.dimensionId] : []))),
        }
      : { learningItemId, outcome: 'correct' as const, dimensionIds: [] };
  });
}

const distinct = <T>(xs: T[]): T[] => [...new Set(xs)];
