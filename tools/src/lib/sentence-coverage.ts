// A plan unit's sentence coverage (2026-12-28): the engine's `sentenceCoverage` over the course's
// approved items, for drafting (what to ask for) and `soro course generate --check` (whether the
// unit is too thin). The rules are the plan's, else the shared defaults; everything about the
// language comes from its profile.
import {
  sentenceRulesFor,
  type CoursePlan,
  type LanguageProfile,
  type LearningItem,
  type PlanUnit,
  type Sentence,
} from '@soro/content-schema';
import {
  itemsInText,
  sentenceCoverage,
  type CoverageSentence,
  type SentenceCoverage,
} from '@soro/engine';

export function unitCoverage(a: {
  plan: Pick<CoursePlan, 'sentenceRules' | 'personalNames'>;
  unit: PlanUnit;
  profile: LanguageProfile;
  learningItems: ReadonlyMap<string, LearningItem>;
  /** An approved item's text. */
  text: (itemId: string) => string | undefined;
  sentences: readonly CoverageSentence[];
}): SentenceCoverage {
  const item = (learningItemId: string) => ({
    learningItemId,
    forms: (a.learningItems.get(learningItemId)?.formItemIds ?? []).flatMap((f) => {
      const t = a.text(f);
      return t === undefined ? [] : [t];
    }),
  });
  return sentenceCoverage({
    rules: sentenceRulesFor(a.plan, a.unit),
    items: a.unit.targetItems.map((t) => item(t.learningItemId)),
    recycled: a.unit.recycledItems.map(item),
    sentences: a.sentences,
    names: (a.plan.personalNames?.names ?? []).map((n) => n.normalize('NFC')),
    profile: a.profile,
  });
}

/** What the unit falls short of, one line each; none when it has enough. */
export function coverageShortfalls(c: SentenceCoverage): string[] {
  return [
    ...(c.sentences < c.enough ? [`${c.sentences} of about ${c.target} sentences`] : []),
    ...c.items
      .filter((i) => i.sentences < i.min)
      .map((i) => `${i.learningItemId} in ${i.sentences} of at least ${i.min} sentences`),
    ...(c.people.found.length < c.people.min
      ? [`${c.people.found.length} of at least ${c.people.min} people addressed`]
      : []),
    ...(c.timesOfDay.found.length < c.timesOfDay.min
      ? [`${c.timesOfDay.found.length} of at least ${c.timesOfDay.min} times of day`]
      : []),
    ...(c.exchanges.count < c.exchanges.min
      ? [`${c.exchanges.count} of at least ${c.exchanges.min} two-line exchanges`]
      : []),
    ...(c.mixedRegisters.length
      ? [`${c.mixedRegisters.length} with mixed levels of respect in one line`]
      : []),
  ];
}

/** The items each sentence uses, also inside a longer item's form, by sentence ID: a word taught
 * on its own and heard only inside phrases is still used (`ITEM_WITHOUT_SENTENCE`). */
export function usesInsideForms(
  sentences: readonly Sentence[],
  learningItems: readonly LearningItem[],
  text: (itemId: string) => string | undefined,
  profile: LanguageProfile,
): Map<string, string[]> {
  const items = learningItems.map((li) => ({
    learningItemId: li.learningItemId,
    forms: li.formItemIds.flatMap((f) => text(f) ?? []),
  }));
  return new Map(
    sentences.map((s) => [s.sentenceId, itemsInText(text(s.targetItemId) ?? '', items, profile)]),
  );
}
