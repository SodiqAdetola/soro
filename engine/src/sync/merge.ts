// Progress sync merge (research A8; contracts/engine-api.md "Sync merge"; FR-037, FR-045,
// FR-046, FR-073; T072, T208). The same rules run on the device (sync client, T080) and on the
// server (`sync_push`, T074, checked for parity by backend/tests/functions/sync-parity.test.ts).
//
// - completions and unlocks: grow-only sets, keeping the earliest HLC for each lesson;
// - attempts: last writer wins per lesson, by HLC (whose order ends with the device ID);
//   `state: null` records a cleared attempt (the lesson was completed or abandoned);
// - settings: last writer wins per key; `micConsent` is never merged (NEVER_SYNCED_SETTINGS);
// - item outcomes: a grow-only set keyed by `outcomeId`.
//
// Every op is idempotent by construction, so applying an op twice is the same as applying it
// once; the server's `sync_ops_applied` only saves repeated work. Equal HLCs with different
// values cannot come from a correct device (its clock is strictly monotonic); they are still
// resolved deterministically, by canonical JSON, so the laws hold for any input.
//
// This module imports only ./hlc.ts, so the backend's Deno parity test can load it directly.
import { compareHlc, type Hlc } from './hlc.ts';

export type ItemOutcomeValue = 'correct' | 'acceptedWithDifferences' | 'incorrect' | 'skipped';
export type InputKind = 'typed' | 'tiles' | 'selected' | 'spoken';

export type AttemptEntry = { state: unknown; hlc: Hlc };
export type SettingEntry = { value: unknown; hlc: Hlc };
export type ItemOutcomeRecord = {
  outcomeId: string;
  courseId: string;
  lessonId: string;
  exerciseId: string;
  inputKind: InputKind;
  learningItemId: string;
  outcome: ItemOutcomeValue;
  dimensionIds: readonly string[];
  hlc: Hlc;
};

export type ProgressState = {
  /** lessonId → the HLC of the first completion. */
  readonly completions: Readonly<Record<string, Hlc>>;
  /** lessonId → the HLC of the first unlock. */
  readonly unlocks: Readonly<Record<string, Hlc>>;
  readonly attempts: Readonly<Record<string, AttemptEntry>>;
  readonly settings: Readonly<Record<string, SettingEntry>>;
  readonly itemOutcomes: Readonly<Record<string, ItemOutcomeRecord>>;
};

type OpBase = { opId: string; hlc: Hlc; deviceId: string };
export type SyncOp = OpBase &
  (
    | { kind: 'completeLesson'; lessonId: string }
    | { kind: 'unlockLesson'; lessonId: string }
    | { kind: 'putAttempt'; lessonId: string; state: unknown }
    | { kind: 'putSetting'; key: string; value: unknown }
    | {
        kind: 'recordItemOutcomes';
        courseId: string;
        lessonId: string;
        exerciseId: string;
        inputKind: InputKind;
        items: readonly {
          outcomeId: string;
          learningItemId: string;
          outcome: ItemOutcomeValue;
          dimensionIds: readonly string[];
        }[];
      }
  );
export type SyncOpKind = SyncOp['kind'];

/** Settings that stay on the device (data-model.md `settings`). */
export const NEVER_SYNCED_SETTINGS: readonly string[] = ['micConsent'];

export const EMPTY_PROGRESS: ProgressState = Object.freeze({
  completions: {},
  unlocks: {},
  attempts: {},
  settings: {},
  itemOutcomes: {},
});

const has = (r: object, k: string) => Object.prototype.hasOwnProperty.call(r, k);

/** JSON with sorted object keys: a total, deterministic tie-break. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Merges two keyed maps with a commutative, associative, idempotent choice per key. Keys come
 * out sorted, so equal states are equal objects. */
function mergeMap<V>(
  a: Readonly<Record<string, V>>,
  b: Readonly<Record<string, V>>,
  pick: (x: V, y: V) => V,
  keep: (key: string) => boolean = () => true,
): Record<string, V> {
  const out: [string, V][] = [];
  const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of [...ks].sort()) {
    if (!keep(k)) continue;
    const x = has(a, k) ? a[k] : undefined;
    const y = has(b, k) ? b[k] : undefined;
    out.push([k, x === undefined ? y! : y === undefined ? x : pick(x, y)]);
  }
  return Object.fromEntries(out);
}

const earliest = (x: Hlc, y: Hlc) => (compareHlc(x, y) <= 0 ? x : y);

/** Last writer wins by HLC; equal HLCs fall back to canonical JSON. */
function latest<V extends { hlc: Hlc }>(x: V, y: V): V {
  const c = compareHlc(x.hlc, y.hlc);
  if (c !== 0) return c > 0 ? x : y;
  return canonical(x) >= canonical(y) ? x : y;
}

/** The same outcome ID always carries the same record; for malformed input, pick canonically. */
const sameOutcome = (x: ItemOutcomeRecord, y: ItemOutcomeRecord) =>
  canonical(x) >= canonical(y) ? x : y;

const synced = (key: string) => !NEVER_SYNCED_SETTINGS.includes(key);

export function merge(a: ProgressState, b: ProgressState): ProgressState {
  return {
    completions: mergeMap(a.completions, b.completions, earliest),
    unlocks: mergeMap(a.unlocks, b.unlocks, earliest),
    attempts: mergeMap(a.attempts, b.attempts, latest),
    settings: mergeMap(a.settings, b.settings, latest, synced),
    itemOutcomes: mergeMap(a.itemOutcomes, b.itemOutcomes, sameOutcome),
  };
}

const one = <V>(key: string, value: V): Record<string, V> => Object.fromEntries([[key, value]]);

/** The state holding only this op's effect. */
export function opToState(op: SyncOp): ProgressState {
  switch (op.kind) {
    case 'completeLesson':
      return { ...EMPTY_PROGRESS, completions: one(op.lessonId, op.hlc) };
    case 'unlockLesson':
      return { ...EMPTY_PROGRESS, unlocks: one(op.lessonId, op.hlc) };
    case 'putAttempt':
      return {
        ...EMPTY_PROGRESS,
        attempts: one(op.lessonId, { state: op.state ?? null, hlc: op.hlc }),
      };
    case 'putSetting':
      return synced(op.key)
        ? { ...EMPTY_PROGRESS, settings: one(op.key, { value: op.value, hlc: op.hlc }) }
        : EMPTY_PROGRESS;
    case 'recordItemOutcomes': {
      const entries = op.items.map((i): [string, ItemOutcomeRecord] => [
        i.outcomeId,
        {
          outcomeId: i.outcomeId,
          courseId: op.courseId,
          lessonId: op.lessonId,
          exerciseId: op.exerciseId,
          inputKind: op.inputKind,
          learningItemId: i.learningItemId,
          outcome: i.outcome,
          dimensionIds: [...i.dimensionIds],
          hlc: op.hlc,
        },
      ]);
      // Duplicate outcome IDs inside one op resolve like any other duplicate.
      const items = entries.reduce<Record<string, ItemOutcomeRecord>>(
        (acc, [k, v]) => mergeMap(acc, one(k, v), sameOutcome),
        {},
      );
      return { ...EMPTY_PROGRESS, itemOutcomes: items };
    }
  }
}

/** Applies ops in any order, any number of times, with the same result. The ops are folded
 * into one state with the same per-key choices as `merge`, then merged once, so a long op log
 * costs linear time. */
export function applyOps(state: ProgressState, ops: readonly SyncOp[]): ProgressState {
  const acc = {
    completions: new Map<string, Hlc>(),
    unlocks: new Map<string, Hlc>(),
    attempts: new Map<string, AttemptEntry>(),
    settings: new Map<string, SettingEntry>(),
    itemOutcomes: new Map<string, ItemOutcomeRecord>(),
  };
  const put = <V>(m: Map<string, V>, k: string, v: V, pick: (x: V, y: V) => V) => {
    const cur = m.get(k);
    m.set(k, cur === undefined ? v : pick(cur, v));
  };
  for (const op of ops) {
    const s = opToState(op);
    for (const name of ['completions', 'unlocks'] as const)
      for (const [k, v] of Object.entries(s[name])) put(acc[name], k, v, earliest);
    for (const [k, v] of Object.entries(s.attempts)) put(acc.attempts, k, v, latest);
    for (const [k, v] of Object.entries(s.settings)) put(acc.settings, k, v, latest);
    for (const [k, v] of Object.entries(s.itemOutcomes)) put(acc.itemOutcomes, k, v, sameOutcome);
  }
  return merge(state, {
    completions: Object.fromEntries(acc.completions),
    unlocks: Object.fromEntries(acc.unlocks),
    attempts: Object.fromEntries(acc.attempts),
    settings: Object.fromEntries(acc.settings),
    itemOutcomes: Object.fromEntries(acc.itemOutcomes),
  });
}
