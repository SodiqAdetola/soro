// The sync client (T080, T209; research A8; contracts/backend-api.md "Sync"; FR-036, FR-037,
// FR-046, FR-073; SC-014).
//
// syncOnce:
//   1. queues anything written before sync existed (rows with no HLC);
//   2. pushes the outbox, plus one `recordItemOutcomes` op per answer attempt from unsynced
//      `item_outcomes` rows (op ID = attempt ID, so a retry is the same op), in batches, until the
//      server acknowledges them; a failure leaves everything queued for the next run;
//   3. pulls everything after the last server clock and merges it with the engine merge, so the
//      device follows the same rules as the server; pulled HLCs advance the local clock.
// startSync runs it at start, on reconnect, on return to the foreground and every 60 seconds while
// the app is open (no Realtime), one run at a time.
import {
  HLC_ZERO,
  merge,
  NEVER_SYNCED_SETTINGS,
  type AttemptEntry,
  type ItemOutcomeRecord,
  type ProgressState,
  type SettingEntry,
  type SyncOp,
} from '@soro/engine';
import { BackendError, type Backend } from '../api/client.ts';
import type { Db } from '../db/index.ts';
import { appendOp, nextHlc, observeHlc } from './outbox.ts';

export type Pulled = {
  completions: { lessonId: string; hlc: string }[];
  unlocks: { lessonId: string; hlc: string }[];
  attempts: { lessonId: string; state: unknown; hlc: string }[];
  settings: { key: string; value: unknown; hlc: string }[];
  itemOutcomes: ItemOutcomeRecord[];
  serverHlc: string;
};

export interface SyncBackend {
  push(ops: SyncOp[]): Promise<{ appliedOpIds: string[]; serverHlc: string }>;
  pull(sinceHlc: string | null): Promise<Pulled>;
}

/** sync_push and sync_pull over the backend transport. */
export function backendSync(backend: Backend): SyncBackend {
  return {
    push: (ops) => backend.rpc('sync_push', { payload: { ops } }),
    pull: (sinceHlc) => backend.rpc('sync_pull', { since_hlc: sinceHlc }),
  };
}

export type SyncResult =
  /** `changedSettings`: setting keys the pull changed, so the app can apply them (T101). */
  | { ok: true; pushed: number; pulled: number; changedSettings: string[] }
  | { ok: false; error: 'NETWORK' | 'NOT_SIGNED_IN' | 'FORBIDDEN' | 'VALIDATION' | 'RATE_LIMITED' };

const OUTBOX_BATCH = 200;
const ATTEMPT_BATCH = 100;
const MAX_ROUNDS = 50;
const KEEP_SENT_DAYS = 7;

const errorOf = (e: unknown): Extract<SyncResult, { ok: false }>['error'] => {
  if (e instanceof BackendError) {
    if (['NOT_SIGNED_IN', 'FORBIDDEN', 'VALIDATION', 'RATE_LIMITED'].includes(e.code)) {
      return e.code as 'NOT_SIGNED_IN' | 'FORBIDDEN' | 'VALIDATION' | 'RATE_LIMITED';
    }
  }
  return 'NETWORK';
};

export async function syncOnce(
  db: Db,
  backend: SyncBackend,
  now: () => Date = () => new Date(),
): Promise<SyncResult> {
  await queueUnsynced(db);
  let pushed = 0;
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const batch = await nextBatch(db);
      if (batch.ops.length === 0) break;
      const ack = await backend.push(batch.ops);
      const applied = new Set(ack.appliedOpIds);
      await db.withTransactionAsync(async () => {
        const sentAt = now().toISOString();
        for (const id of batch.outboxIds) {
          if (applied.has(id)) {
            await db.runAsync('UPDATE sync_outbox SET sent_at = ? WHERE op_id = ?', sentAt, id);
          }
        }
        for (const id of batch.attemptIds) {
          if (applied.has(id)) {
            await db.runAsync('UPDATE item_outcomes SET synced = 1 WHERE attempt_id = ?', id);
          }
        }
        await observeHlc(db, ack.serverHlc);
      });
      pushed += applied.size;
      if (batch.ops.some((o) => !applied.has(o.opId))) break;
    }
    const cursor =
      (
        await db.getFirstAsync<{ pull_cursor: string | null }>(
          'SELECT pull_cursor FROM sync_state WHERE id = 1',
        )
      )?.pull_cursor ?? null;
    const pulled = await backend.pull(cursor);
    const { count, changedSettings } = await applyPulled(db, pulled);
    const cutoff = new Date(now().getTime() - KEEP_SENT_DAYS * 86_400_000).toISOString();
    await db.runAsync('DELETE FROM sync_outbox WHERE sent_at IS NOT NULL AND sent_at < ?', cutoff);
    if (changedSettings.length) notifySettingsPulled(changedSettings);
    return { ok: true, pushed, pulled: count, changedSettings };
  } catch (e) {
    return { ok: false, error: errorOf(e) };
  }
}

/** Gives every row written before the outbox existed an HLC and an op (pre-T080 progress). */
async function queueUnsynced(db: Db): Promise<void> {
  const completions = await db.getAllAsync<{ lesson_id: string }>(
    'SELECT lesson_id FROM completions WHERE hlc IS NULL',
  );
  const unlocks = await db.getAllAsync<{ lesson_id: string }>(
    'SELECT lesson_id FROM unlocks WHERE hlc IS NULL',
  );
  const attempts = await db.getAllAsync<{ lesson_id: string; state: string }>(
    'SELECT lesson_id, state FROM attempts WHERE hlc IS NULL',
  );
  const settings = await db.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM settings WHERE hlc IS NULL',
  );
  const outcomes = await db.getAllAsync<{ attempt_id: string }>(
    'SELECT DISTINCT attempt_id FROM item_outcomes WHERE hlc IS NULL',
  );
  if (
    !completions.length &&
    !unlocks.length &&
    !attempts.length &&
    !settings.length &&
    !outcomes.length
  )
    return;
  await db.withTransactionAsync(async () => {
    for (const { lesson_id } of completions) {
      const hlc = await appendOp(db, { kind: 'completeLesson', lessonId: lesson_id });
      await db.runAsync('UPDATE completions SET hlc = ? WHERE lesson_id = ?', hlc, lesson_id);
    }
    for (const { lesson_id } of unlocks) {
      const hlc = await appendOp(db, { kind: 'unlockLesson', lessonId: lesson_id });
      await db.runAsync('UPDATE unlocks SET hlc = ? WHERE lesson_id = ?', hlc, lesson_id);
    }
    for (const { lesson_id, state } of attempts) {
      const parsed = JSON.parse(state) as { session?: unknown } | null;
      const hlc = await appendOp(db, {
        kind: 'putAttempt',
        lessonId: lesson_id,
        state: parsed && typeof parsed === 'object' ? (parsed.session ?? null) : null,
      });
      await db.runAsync('UPDATE attempts SET hlc = ? WHERE lesson_id = ?', hlc, lesson_id);
    }
    for (const { key, value } of settings) {
      const hlc = await appendOp(db, { kind: 'putSetting', key, value: JSON.parse(value) });
      await db.runAsync('UPDATE settings SET hlc = ? WHERE key = ?', hlc, key);
    }
    for (const { attempt_id } of outcomes) {
      await db.runAsync(
        'UPDATE item_outcomes SET hlc = ? WHERE attempt_id = ?',
        await nextHlc(db),
        attempt_id,
      );
    }
  });
}

type OutcomeRow = {
  outcome_id: string;
  attempt_id: string;
  course_id: string;
  lesson_id: string;
  exercise_id: string;
  learning_item_id: string;
  outcome: ItemOutcomeRecord['outcome'];
  dimension_ids: string;
  input_kind: ItemOutcomeRecord['inputKind'];
  hlc: string;
};

async function nextBatch(db: Db, outboxLimit = OUTBOX_BATCH, attemptLimit = ATTEMPT_BATCH) {
  const rows = await db.getAllAsync<{ op_id: string; op: string }>(
    'SELECT op_id, op FROM sync_outbox WHERE sent_at IS NULL ORDER BY created_hlc LIMIT ?',
    outboxLimit,
  );
  const attempts = await db.getAllAsync<{ attempt_id: string }>(
    'SELECT attempt_id FROM item_outcomes WHERE synced = 0 AND hlc IS NOT NULL ' +
      'GROUP BY attempt_id ORDER BY min(hlc) LIMIT ?',
    attemptLimit,
  );
  const ops: SyncOp[] = rows.map((r) => JSON.parse(r.op) as SyncOp);
  for (const { attempt_id } of attempts) {
    const items = await db.getAllAsync<OutcomeRow>(
      'SELECT * FROM item_outcomes WHERE attempt_id = ? AND synced = 0 ORDER BY outcome_id',
      attempt_id,
    );
    const first = items[0]!;
    ops.push({
      opId: attempt_id,
      hlc: first.hlc,
      deviceId: first.hlc.slice(22),
      kind: 'recordItemOutcomes',
      courseId: first.course_id,
      lessonId: first.lesson_id,
      exerciseId: first.exercise_id,
      inputKind: first.input_kind,
      items: items.map((i) => ({
        outcomeId: i.outcome_id,
        learningItemId: i.learning_item_id,
        outcome: i.outcome,
        dimensionIds: JSON.parse(i.dimension_ids) as string[],
      })),
    });
  }
  return {
    ops,
    outboxIds: rows.map((r) => r.op_id),
    attemptIds: attempts.map((a) => a.attempt_id),
  };
}

/** Every op not yet acknowledged, for the anonymous-to-account merge (T095; FR-045): the merge
 * request carries what the anonymous identity had not synced. At most `max`; null if more. */
export async function pendingOps(db: Db, max = 500): Promise<SyncOp[] | null> {
  await queueUnsynced(db);
  const batch = await nextBatch(db, max + 1, max + 1);
  return batch.ops.length > max ? null : batch.ops;
}

/** Marks everything queued as delivered: after a merge, the account holds it (T095). */
export async function markAllDelivered(db: Db, now: Date = new Date()): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE sync_outbox SET sent_at = ? WHERE sent_at IS NULL',
      now.toISOString(),
    );
    await db.runAsync('UPDATE item_outcomes SET synced = 1 WHERE synced = 0');
  });
}

/** Changes not yet acknowledged by the server: unsent ops plus unsynced answer attempts (FR-047). */
export async function unsyncedCount(db: Db): Promise<number> {
  const outbox = await db.getFirstAsync<{ n: number }>(
    'SELECT count(*) AS n FROM sync_outbox WHERE sent_at IS NULL',
  );
  const attempts = await db.getFirstAsync<{ n: number }>(
    'SELECT count(DISTINCT attempt_id) AS n FROM item_outcomes WHERE synced = 0',
  );
  const unqueued = await db.getFirstAsync<{ n: number }>(
    'SELECT (SELECT count(*) FROM completions WHERE hlc IS NULL) + ' +
      '(SELECT count(*) FROM unlocks WHERE hlc IS NULL) + ' +
      '(SELECT count(*) FROM attempts WHERE hlc IS NULL) AS n',
  );
  return (outbox?.n ?? 0) + (attempts?.n ?? 0) + (unqueued?.n ?? 0);
}

// Pulled settings (T101; FR-046): the app applies a setting changed on another device, such as
// `theme`, without a restart.
const settingsListeners = new Set<(keys: string[]) => void>();
export function onSettingsPulled(cb: (keys: string[]) => void): () => void {
  settingsListeners.add(cb);
  return () => settingsListeners.delete(cb);
}
function notifySettingsPulled(keys: string[]) {
  for (const cb of settingsListeners) cb(keys);
}

// One sync, sign-in, sign-out or deletion at a time (T101): a background run never pushes or
// pulls while the identity on the device is changing.
let chain: Promise<unknown> = Promise.resolve();
export function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => {});
  return run;
}

const fromEntries = <V>(entries: [string, V][]) => Object.fromEntries(entries) as Record<string, V>;

/** Merges pulled rows into the device tables with the engine merge (contracts/engine-api.md). */
async function applyPulled(
  db: Db,
  p: Pulled,
): Promise<{ count: number; changedSettings: string[] }> {
  const remote: ProgressState = {
    completions: fromEntries(p.completions.map((c) => [c.lessonId, c.hlc])),
    unlocks: fromEntries(p.unlocks.map((c) => [c.lessonId, c.hlc])),
    attempts: fromEntries(p.attempts.map((a) => [a.lessonId, { state: a.state, hlc: a.hlc }])),
    settings: fromEntries(
      p.settings
        .filter((s) => !NEVER_SYNCED_SETTINGS.includes(s.key))
        .map((s) => [s.key, { value: s.value, hlc: s.hlc }]),
    ),
    itemOutcomes: fromEntries(p.itemOutcomes.map((o) => [o.outcomeId, o])),
  };
  const local = await localState(db, remote);
  const merged = merge(local, remote);
  const changedSettings: string[] = [];

  await db.withTransactionAsync(async () => {
    for (const [lessonId, hlc] of Object.entries(merged.completions)) {
      if (local.completions[lessonId] === hlc) continue;
      await db.runAsync(
        'INSERT INTO completions (lesson_id, hlc) VALUES (?, ?) ON CONFLICT (lesson_id) DO UPDATE SET hlc = excluded.hlc',
        lessonId,
        hlc,
      );
    }
    for (const [lessonId, hlc] of Object.entries(merged.unlocks)) {
      if (local.unlocks[lessonId] === hlc) continue;
      await db.runAsync(
        'INSERT INTO unlocks (lesson_id, hlc) VALUES (?, ?) ON CONFLICT (lesson_id) DO UPDATE SET hlc = excluded.hlc',
        lessonId,
        hlc,
      );
    }
    for (const [lessonId, a] of Object.entries(merged.attempts)) {
      if (local.attempts[lessonId]?.hlc === a.hlc) continue;
      const stored = a.state === null ? null : { session: a.state, answers: [] };
      await db.runAsync(
        'INSERT INTO attempts (lesson_id, state, hlc) VALUES (?, ?, ?) ' +
          'ON CONFLICT (lesson_id) DO UPDATE SET state = excluded.state, hlc = excluded.hlc',
        lessonId,
        JSON.stringify(stored),
        a.hlc,
      );
    }
    for (const [key, s] of Object.entries(merged.settings)) {
      if (local.settings[key]?.hlc === s.hlc) continue;
      changedSettings.push(key);
      await db.runAsync(
        'INSERT INTO settings (key, value, hlc) VALUES (?, ?, ?) ' +
          'ON CONFLICT (key) DO UPDATE SET value = excluded.value, hlc = excluded.hlc',
        key,
        JSON.stringify(s.value),
        s.hlc,
      );
    }
    for (const o of Object.values(merged.itemOutcomes)) {
      if (local.itemOutcomes[o.outcomeId]) continue;
      await db.runAsync(
        'INSERT OR IGNORE INTO item_outcomes (outcome_id, attempt_id, course_id, lesson_id, ' +
          'exercise_id, learning_item_id, outcome, dimension_ids, input_kind, hlc, synced) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
        o.outcomeId,
        o.outcomeId,
        o.courseId,
        o.lessonId,
        o.exerciseId,
        o.learningItemId,
        o.outcome,
        JSON.stringify(o.dimensionIds),
        o.inputKind,
        o.hlc,
      );
    }
    const seen = [
      ...p.completions.map((c) => c.hlc),
      ...p.unlocks.map((c) => c.hlc),
      ...p.attempts.map((a) => a.hlc),
      ...p.settings.map((s) => s.hlc),
      ...p.itemOutcomes.map((o) => o.hlc),
      p.serverHlc,
    ];
    for (const h of seen) await observeHlc(db, h);
    await db.runAsync('UPDATE sync_state SET pull_cursor = ? WHERE id = 1', p.serverHlc);
  });
  return {
    count:
      p.completions.length +
      p.unlocks.length +
      p.attempts.length +
      p.settings.length +
      p.itemOutcomes.length,
    changedSettings,
  };
}

/** The device's state for the keys that were pulled. */
async function localState(db: Db, remote: ProgressState): Promise<ProgressState> {
  const pick = async <V>(
    keys: string[],
    sql: string,
    row: (r: Record<string, unknown>) => [string, V] | undefined,
  ) => {
    const out: [string, V][] = [];
    for (const k of keys) {
      const r = await db.getFirstAsync<Record<string, unknown>>(sql, k);
      const e = r ? row(r) : undefined;
      if (e) out.push(e);
    }
    return fromEntries(out);
  };
  const hlcOf = (r: Record<string, unknown>) => (r.hlc as string | null) ?? HLC_ZERO;
  return {
    completions: await pick(
      Object.keys(remote.completions),
      'SELECT lesson_id, hlc FROM completions WHERE lesson_id = ?',
      (r) => [r.lesson_id as string, hlcOf(r)],
    ),
    unlocks: await pick(
      Object.keys(remote.unlocks),
      'SELECT lesson_id, hlc FROM unlocks WHERE lesson_id = ?',
      (r) => [r.lesson_id as string, hlcOf(r)],
    ),
    attempts: await pick<AttemptEntry>(
      Object.keys(remote.attempts),
      'SELECT lesson_id, state, hlc FROM attempts WHERE lesson_id = ?',
      (r) => {
        const parsed = JSON.parse(r.state as string) as { session?: unknown } | null;
        return [
          r.lesson_id as string,
          {
            state: parsed && typeof parsed === 'object' ? (parsed.session ?? null) : null,
            hlc: hlcOf(r),
          },
        ];
      },
    ),
    settings: await pick<SettingEntry>(
      Object.keys(remote.settings),
      'SELECT key, value, hlc FROM settings WHERE key = ?',
      (r) => [r.key as string, { value: JSON.parse(r.value as string), hlc: hlcOf(r) }],
    ),
    itemOutcomes: await pick<ItemOutcomeRecord>(
      Object.keys(remote.itemOutcomes),
      'SELECT outcome_id FROM item_outcomes WHERE outcome_id = ?',
      (r) => {
        const o = remote.itemOutcomes[r.outcome_id as string]!;
        return [o.outcomeId, o];
      },
    ),
  };
}

export type SyncTriggers = {
  run: () => Promise<void>;
  onReconnect: (cb: () => void) => () => void;
  onForeground: (cb: () => void) => () => void;
  every: (ms: number, cb: () => void) => () => void;
};

export const SYNC_INTERVAL_MS = 60_000;

/** Runs `run` at start, on reconnect, on foreground and every minute, one at a time; a trigger
 * while a run is in progress makes one more run afterwards. Returns a stop function. */
export function startSync(t: SyncTriggers): () => void {
  let running = false;
  let again = false;
  let stopped = false;
  const trigger = () => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    void t
      .run()
      .catch(() => {})
      .finally(() => {
        running = false;
        if (again) {
          again = false;
          trigger();
        }
      });
  };
  const subs = [
    t.onReconnect(trigger),
    t.onForeground(trigger),
    t.every(SYNC_INTERVAL_MS, trigger),
  ];
  trigger();
  return () => {
    stopped = true;
    for (const unsub of subs) unsub();
  };
}
