// Spot checks (data-model.md `SpotCheck`; FR-097, SC-036; T278). `spot-checks.json` in a designed
// course is an append-only list. A unit is covered when its latest check lists every item it
// introduces, every sentence of the unit and every clip they use. IDs, not versions, are compared,
// so a correction needs no new check, but a new item, sentence or clip does.
import { z } from 'zod';
import { idSchema, isoDateTimeSchema } from './common.ts';

/** A pseudonymous reviewer ID, `rev-<code>-NN`. */
export const reviewerIdSchema = z.string().regex(/^rev-[a-z0-9-]+-\d{2}$/, 'reviewerId');

export const spotCheckSchema = z.strictObject({
  unitId: idSchema,
  reviewerId: reviewerIdSchema,
  at: isoDateTimeSchema,
  learningItemIds: z.array(idSchema),
  sentenceIds: z.array(idSchema),
  audioItemIds: z.array(idSchema),
  result: z.enum(['passed', 'problemsFixed']),
  /** Worked out from the approval records, never typed: the checker approved any of it. */
  sameAsApprover: z.boolean(),
  /** No personal data. */
  note: z.string().min(1).max(500).optional(),
});
export const spotChecksFileSchema = z.array(spotCheckSchema);
export type SpotCheck = z.infer<typeof spotCheckSchema>;

export type SpotCheckCoverage =
  | { status: 'missing' }
  | { status: 'stale'; added: string[] }
  | { status: 'covered'; sameAsApprover: boolean };

/** Whether the unit's latest spot check covers what it has now. */
export function spotCheckCoverage(
  unit: {
    unitId: string;
    learningItemIds: readonly string[];
    sentenceIds: readonly string[];
    audioItemIds: readonly string[];
  },
  checks: readonly SpotCheck[],
): SpotCheckCoverage {
  const latest = checks
    .filter((c) => c.unitId === unit.unitId)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .at(-1);
  if (!latest) return { status: 'missing' };
  const listed = new Set([
    ...latest.learningItemIds,
    ...latest.sentenceIds,
    ...latest.audioItemIds,
  ]);
  const added = [...unit.learningItemIds, ...unit.sentenceIds, ...unit.audioItemIds].filter(
    (id) => !listed.has(id),
  );
  return added.length
    ? { status: 'stale', added }
    : { status: 'covered', sameAsApprover: latest.sameAsApprover };
}
