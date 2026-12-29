// Which version of a clip a text stands on (spec 002 FR-022, FR-023; research D9). Takes are versions
// of one audio item, so the newest version is not always the answer: of two takes, take 1 may be
// the one approved, and take 2 is then recorded as sent back ("another take chosen"). Status, the
// review queue and voicing all use this rule. Before it (2026-12-29) such a clip counted as sent
// back, and voicing requested takes would have paid to voice it again.
import { UNDECIDED } from './draft-records.ts';

export type ClipRow = {
  version: number;
  approval_status: string;
  withdrawn?: boolean;
  provenance?: { sourceItemVersion?: number } | null | undefined;
};

/**
 * Of one text's clip versions: the newest still to decide, else the newest approved, else the
 * newest. A withdrawn clip, or one made from an earlier version of the text than the newest clip
 * was, stands only when nothing else does.
 */
export function standingClip<T extends ClipRow>(rows: readonly T[]): T | undefined {
  const sorted = [...rows].sort((a, b) => b.version - a.version);
  const newest = sorted[0];
  const madeFrom = newest?.provenance?.sourceItemVersion ?? 0;
  const usable = sorted.filter(
    (r) => !r.withdrawn && (r.provenance?.sourceItemVersion ?? madeFrom) >= madeFrom,
  );
  return (
    usable.find((r) => UNDECIDED.has(r.approval_status)) ??
    usable.find((r) => r.approval_status === 'approved') ??
    newest
  );
}

/** The clip each text stands on, by the text's ID. */
export function standingClips<
  T extends ClipRow & { item_id: string; provenance?: { sourceItemId?: string } | null },
>(rows: readonly T[]): Map<string, T> {
  const byText = new Map<string, T[]>();
  for (const row of rows) {
    const key = row.provenance?.sourceItemId ?? row.item_id;
    byText.set(key, [...(byText.get(key) ?? []), row]);
  }
  return new Map([...byText].map(([key, list]) => [key, standingClip(list)!]));
}
