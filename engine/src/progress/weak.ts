// Weak items and pools (contracts/engine-api.md "Weak items and pools"; FR-095, FR-102, FR-103;
// T273). Pure and deterministic: no clock and no random source. The same history and the same
// exercises give the same result, whatever order they are listed in.
import { demandOf, type Exercise } from '@soro/content-schema';
import type { AttemptState } from '../session/index.ts';
import type { ItemOutcomeValue } from '../session/item-outcomes.ts';

/** One per-item outcome as the device stores it (data-model.md `item_outcomes`). */
/** What ranking reads from a per-item outcome; a full sync `ItemOutcomeRecord` satisfies it. */
export type OutcomeForRanking = {
  outcomeId?: string;
  learningItemId: string;
  outcome: ItemOutcomeValue;
  /** HLC: plain string order is clock order (sync/hlc.ts). */
  hlc: string;
};

/** The share of a review taken from earlier units: floor(0.3 × count) (FR-095). A constant. */
export const EARLIER_SHARE = 0.3;
const earlierCount = (count: number) => Math.floor((count * Math.round(EARLIER_SHARE * 10)) / 10);

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** `learningItemIds` (in course order), weakest first: (1) every item ever answered incorrectly,
 * fewest outcomes since its latest incorrect first, then more incorrect in all; (2) items with no
 * outcomes; (3) the rest, those with an accepted-with-differences outcome first (fewest outcomes
 * since the latest of those first), then the ones only ever correct. Among equals, the least
 * recently practised first, then course order. Skipped outcomes are ignored. */
export function rankWeakItems(
  history: readonly OutcomeForRanking[],
  learningItemIds: readonly string[],
): string[] {
  const byItem = new Map<string, OutcomeForRanking[]>();
  for (const o of history) {
    if (o.outcome === 'skipped') continue;
    const list = byItem.get(o.learningItemId) ?? [];
    list.push(o);
    byItem.set(o.learningItemId, list);
  }
  const keys = learningItemIds.map((id, index) => {
    const list = [...(byItem.get(id) ?? [])].sort(
      (a, b) => cmp(a.hlc, b.hlc) || cmp(a.outcomeId ?? '', b.outcomeId ?? ''),
    );
    const lastIndexOf = (o: ItemOutcomeValue) => list.map((x) => x.outcome).lastIndexOf(o);
    const wrong = lastIndexOf('incorrect');
    const differ = lastIndexOf('acceptedWithDifferences');
    const latest = list.at(-1)?.hlc ?? '';
    if (wrong >= 0) {
      const incorrect = list.filter((x) => x.outcome === 'incorrect').length;
      return { id, index, group: 0, since: list.length - 1 - wrong, more: -incorrect, latest };
    }
    if (!list.length) return { id, index, group: 1, since: 0, more: 0, latest };
    if (differ >= 0)
      return { id, index, group: 2, since: list.length - 1 - differ, more: 0, latest };
    return { id, index, group: 3, since: 0, more: 0, latest };
  });
  return keys
    .sort(
      (a, b) =>
        a.group - b.group ||
        a.since - b.since ||
        a.more - b.more ||
        cmp(a.latest, b.latest) ||
        a.index - b.index,
    )
    .map((k) => k.id);
}

type Playable = (e: Exercise) => boolean;

/** Exercises that may be chosen: playable, introducing nothing, one per ID, sorted by ID so the
 * order they were given in does not matter. */
function usable(exercises: readonly Exercise[], playable: Playable): Exercise[] {
  const byId = new Map<string, Exercise>();
  for (const e of exercises) {
    if (e.introduces.length === 0 && playable(e) && !byId.has(e.exerciseId)) {
      byId.set(e.exerciseId, e);
    }
  }
  return [...byId.values()].sort((a, b) => cmp(a.exerciseId, b.exerciseId));
}

const rotate = <T>(list: T[], n: number): T[] =>
  list.length ? [...list.slice(n % list.length), ...list.slice(0, n % list.length)] : list;

/** An item's exercises in the order they are used: recall before recognition, then by ID, each
 * kind rotated by `attemptNo` so a new attempt uses another exercise of the same item. */
function optionsFor(item: string, exercises: readonly Exercise[], attemptNo: number): Exercise[] {
  const mine = exercises.filter((e) => e.practises.includes(item));
  const recall = mine.filter((e) => demandOf(e.type) !== 'recognition');
  const recognition = mine.filter((e) => demandOf(e.type) === 'recognition');
  return [...rotate(recall, attemptNo), ...rotate(recognition, attemptNo)];
}

/** Up to `n` exercises: round after round, one for each item in `order` (the first round in
 * `firstRound`'s order when given), skipping items with none left. */
function pick(
  exercises: readonly Exercise[],
  order: readonly string[],
  n: number,
  attemptNo: number,
  used: Set<string>,
  firstRound: readonly string[] = order,
): string[] {
  const out: string[] = [];
  const options = new Map(order.map((i) => [i, optionsFor(i, exercises, attemptNo)]));
  for (const i of firstRound) {
    if (!options.has(i)) options.set(i, optionsFor(i, exercises, attemptNo));
  }
  for (let round = 0; out.length < n; round++) {
    let progress = false;
    for (const item of round === 0 ? firstRound : order) {
      if (out.length >= n) break;
      const next = options.get(item)!.find((e) => !used.has(e.exerciseId));
      if (!next) continue;
      used.add(next.exerciseId);
      out.push(next.exerciseId);
      progress = true;
    }
    if (!progress) break;
  }
  return out;
}

export type SelectReviewArgs = {
  /** The review node's own pool (the unit's items only). */
  pool: readonly Exercise[];
  /** rankWeakItems over the unit's items. */
  ranked: readonly string[];
  /** Exercises of installed packs of earlier units (core lessons and review nodes). */
  earlier: readonly Exercise[];
  /** rankWeakItems over the items those practise. */
  earlierRanked: readonly string[];
  count: number;
  attemptNo: number;
  playable: Playable;
};

/** The review node's queue (FR-095): floor(0.3 × count) from `earlier`, the rest from `pool`,
 * which fills any shortfall; each part weakest first. The unit's part is queued first. */
export function selectReview(args: SelectReviewArgs): string[] {
  return selectWithEarlier(args, args.ranked);
}

export type SelectSectionReviewArgs = SelectReviewArgs & {
  /** Each unit's items, ranked, in unit order. */
  rankedByUnit: readonly (readonly string[])[];
};

/** The section review node's queue (FR-103): as selectReview, but the pool part first covers the
 * weakest item of each unit (in the order those items rank), then the rest in rank order. */
export function selectSectionReview(args: SelectSectionReviewArgs): string[] {
  const pool = usable(args.pool, args.playable);
  const rank = new Map(args.ranked.map((id, i) => [id, i]));
  const has = (id: string) => pool.some((e) => e.practises.includes(id));
  const heads = args.rankedByUnit
    .map((items) => items.find(has))
    .filter((id): id is string => id !== undefined)
    .sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  const first = [...heads, ...args.ranked.filter((id) => !heads.includes(id))];
  return selectWithEarlier(args, args.ranked, first);
}

function selectWithEarlier(
  args: SelectReviewArgs,
  ranked: readonly string[],
  firstRound: readonly string[] = ranked,
): string[] {
  const used = new Set<string>();
  const earlier = pick(
    usable(args.earlier, args.playable),
    args.earlierRanked,
    earlierCount(args.count),
    args.attemptNo,
    used,
  );
  const own = pick(
    usable(args.pool, args.playable),
    ranked,
    args.count - earlier.length,
    args.attemptNo,
    used,
    firstRound,
  );
  return [...own, ...earlier];
}

export type SelectJumpAheadArgs = {
  pool: readonly Exercise[];
  /** Every earlier item's unit, in course order of the units. */
  unitOf: Readonly<Record<string, string>>;
  completeUnits: ReadonlySet<string>;
  count: number;
  attemptNo: number;
  playable: Playable;
};

/** The jump-ahead queue (FR-102): `count` exercises spread as evenly as possible over the earlier
 * units not yet complete, then topped up from completed ones, also spread evenly. An exercise
 * belongs to the latest unit of the items it practises. */
export function selectJumpAhead(args: SelectJumpAheadArgs): string[] {
  const units = [...new Set(Object.values(args.unitOf))];
  const at = new Map(units.map((u, i) => [u, i]));
  const unitOfExercise = (e: Exercise) =>
    e.practises
      .map((p) => args.unitOf[p])
      .filter((u): u is string => u !== undefined)
      .sort((a, b) => at.get(b)! - at.get(a)!)[0];
  const byUnit = new Map<string, Exercise[]>();
  for (const e of usable(args.pool, args.playable)) {
    const u = unitOfExercise(e);
    if (u === undefined) continue;
    byUnit.set(u, [...(byUnit.get(u) ?? []), e]);
  }
  const out: string[] = [];
  const spread = (group: string[]) => {
    const lists = group.map((u) => rotate(byUnit.get(u) ?? [], args.attemptNo));
    for (let round = 0; out.length < args.count; round++) {
      let progress = false;
      for (const list of lists) {
        if (out.length >= args.count) break;
        const e = list[round];
        if (!e) continue;
        out.push(e.exerciseId);
        progress = true;
      }
      if (!progress) break;
    }
  };
  spread(units.filter((u) => !args.completeUnits.has(u)));
  spread(units.filter((u) => args.completeUnits.has(u)));
  return out;
}

/** The result of a jump-ahead attempt (FR-102): skipped questions are left out; `noResult` below
 * `minAnswered` answered, else `passed` at a share correct of at least `passShare`. */
export function jumpAheadResult(
  state: Pick<AttemptState, 'answered' | 'missed'>,
  rules: { passShare: number; minAnswered: number },
): 'passed' | 'notPassed' | 'noResult' {
  const correct = new Set(state.answered);
  const wrong = new Set((state.missed ?? []).filter((id) => !correct.has(id)));
  const answered = correct.size + wrong.size;
  if (answered < rules.minAnswered) return 'noResult';
  // In whole hundredths, so 17 of 20 at 0.85 passes exactly.
  return correct.size * 100 >= Math.round(rules.passShare * 100) * answered
    ? 'passed'
    : 'notPassed';
}
