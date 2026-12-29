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
  provenance?:
    { sourceItemVersion?: number; take?: { index: number; of: number } } | null | undefined;
};

/** The takes voiced together with the newest version: going back, their take numbers fall. */
function newestTakes<T extends ClipRow>(sorted: readonly T[]): T[] {
  const out = sorted.slice(0, 1);
  for (const row of sorted.slice(1)) {
    const [later, take] = [out.at(-1)!.provenance?.take, row.provenance?.take];
    if (!later || !take || take.of !== later.of || take.index >= later.index) break;
    out.push(row);
  }
  return out;
}

/**
 * Of one text's clip versions: the newest still to decide, else the approved one of the takes
 * voiced last, else the newest. An approved clip older than those takes does not stand: sending all
 * of them back asks for a new one. Nor does a withdrawn clip, or one of an earlier version of the
 * text than the newest clip's.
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
    newestTakes(sorted).find((r) => r.approval_status === 'approved' && usable.includes(r)) ??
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
