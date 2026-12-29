// A unit's goal and scenario on their way to review (added 2026-12-29), for a drafting run (jobs.ts)
// and for making the lessons (ops/lessons.ts).
import type { Outcome } from '../lib/command.ts';
import type { RunCommand } from './operation.ts';
import { checkAndAssign } from './queue-run.ts';

/** Makes the unit's goal and scenario and puts them in the caller's review queue. */
export async function queueUnitTexts(
  run: RunCommand,
  p: { courseId: string; unitId: string; reviewerId: string; baseLanguage: string },
): Promise<{ ok: true; waiting: number } | { ok: false; outcome: Outcome }> {
  const made = await run('unit texts', { course: p.courseId, unit: p.unitId });
  if (!made.ok) return { ok: false, outcome: made };
  const { submitted, toReview } = made.data as { submitted: number; toReview: string[] };
  if (submitted) {
    const refused = await checkAndAssign(run, {
      check: toReview.map((itemId) => ({ itemId, languageCode: p.baseLanguage })),
      assign: toReview,
      reviewerId: p.reviewerId,
    });
    if (refused) return { ok: false, outcome: refused };
  }
  return { ok: true, waiting: toReview.length };
}
