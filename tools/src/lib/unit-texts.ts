// A unit's goal and scenario (added 2026-12-29): the plan's `canDo` and `scenario` are what a learner
// reads first in the unit, so they are content items like any other, approved in text review
// (001 data-model.md "PlanUnit"). `soro unit texts` makes them from the approved plan, with no AI,
// as a run file beside the drafts, so they are submitted, checked, reviewed and recovered the same
// way. Their IDs are the ones `soro course generate` gives the unit.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const UNIT_TEXTS_TASK = 'unit.texts';

export const unitTextIds = (baseLanguage: string, unitId: string) => ({
  goal: `${baseLanguage}.cando.${unitId}`,
  scenario: `${baseLanguage}.scenario.${unitId}`,
});

/** The units whose goal and scenario were made, in unit order, with their item IDs. */
export function unitsWithTexts(runsDir: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!existsSync(runsDir)) return out;
  for (const f of readdirSync(runsDir).sort()) {
    if (!f.endsWith('.json')) continue;
    try {
      const run = JSON.parse(readFileSync(path.join(runsDir, f), 'utf8')) as {
        task?: string;
        unitId?: string;
        items?: { itemId: string }[];
      };
      if (run.task !== UNIT_TEXTS_TASK || !run.unitId) continue;
      out.set(
        run.unitId,
        (run.items ?? []).map((i) => i.itemId),
      );
    } catch {
      // `soro doctor` reports a file that cannot be read.
    }
  }
  return out;
}
