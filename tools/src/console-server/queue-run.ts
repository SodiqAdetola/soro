// From a saved run to the review queue (added 2026-12-28): the checks, per language, then the
// assignment to the caller. Shared by a paid job's last two steps (jobs.ts) and by the free
// recovery of a run that was saved but never reached review (ops/saved-runs.ts).
import type { Outcome, Values } from '../lib/command.ts';

type Step = (name: string, values: Values) => Promise<Outcome>;

/** Checks, then assigns. Returns the first refusal, or undefined when everything is in review. */
export async function checkAndAssign(
  step: Step,
  p: {
    check: { itemId: string; languageCode: string }[];
    assign: string[];
    reviewerId: string;
    onChecked?: (n: number) => void;
    onAllChecked?: () => void;
    onAssigned?: (n: number) => void;
  },
): Promise<Outcome | undefined> {
  for (const language of [...new Set(p.check.map((i) => i.languageCode))]) {
    const ids = [
      ...new Set(p.check.filter((i) => i.languageCode === language).map((i) => i.itemId)),
    ];
    const checked = await step('check', { language, items: ids.join(',') });
    if (!checked.ok) return checked;
    p.onChecked?.(ids.length);
  }
  p.onAllChecked?.();
  const ids = [...new Set(p.assign)];
  if (ids.length) {
    const assigned = await step('review assign', {
      items: ids.join(','),
      reviewer: p.reviewerId,
    });
    if (!assigned.ok) return assigned;
  }
  p.onAssigned?.(ids.length);
  return undefined;
}
