// T080 and T209: the sync client (research A8; contracts/backend-api.md "Sync"; FR-036, FR-037,
// FR-046, FR-073; SC-014). Every progress write appends an op in the same transaction; sync pushes
// until acknowledged and pulls through the engine merge; nothing is lost or duplicated.
import { applyOps, EMPTY_PROGRESS, type ProgressState, type SyncOp } from '@soro/engine';
import { migrate, type Db } from '../../src/db/index.ts';
import { getSetting, setSetting } from '../../src/settings/store.ts';
import {
  exclusive,
  onSettingsPulled,
  startSync,
  syncOnce,
  type SyncBackend,
  type Pulled,
} from '../../src/sync/client.ts';
import { saveAnswer, seenLearningItemIds } from '../../src/sync/item-outcomes.ts';
import { loadAttempt, readProgress, recordCompletion } from '../../src/sync/local-progress.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { fixtureOutline, readFixture } from '../helpers/packs.ts';

const outline = fixtureOutline(readFixture('yo-from-en-dev'));
let n = 0;
const uuid = () => `0190a000-0000-7000-8000-${String(++n).padStart(12, '0')}`;

/** One learner's server: sync_push and sync_pull with the engine merge (parity: T074). */
function fakeServer() {
  let ops: SyncOp[] = [];
  const seen = new Set<string>();
  const calls = { push: 0, pull: 0, sinces: [] as (string | null)[] };
  const state = () => applyOps(EMPTY_PROGRESS, ops);
  const pulled = (s: ProgressState): Pulled => ({
    completions: Object.entries(s.completions).map(([lessonId, hlc]) => ({ lessonId, hlc })),
    unlocks: Object.entries(s.unlocks).map(([lessonId, hlc]) => ({ lessonId, hlc })),
    attempts: Object.entries(s.attempts).map(([lessonId, a]) => ({ lessonId, ...a })),
    settings: Object.entries(s.settings).map(([key, v]) => ({ key, ...v })),
    itemOutcomes: Object.values(s.itemOutcomes).map((o) => ({
      ...o,
      dimensionIds: [...o.dimensionIds],
    })),
    serverHlc: `${String(Date.now()).padStart(15, '0')}.00000.server`,
  });
  const failNext = { push: false, ackLost: false };
  const backend: SyncBackend = {
    async push(batch) {
      calls.push++;
      if (failNext.push) {
        failNext.push = false;
        throw new Error('offline');
      }
      for (const op of batch) {
        if ('answers' in ((op as { state?: object }).state ?? {})) throw new Error('VALIDATION');
        if (!seen.has(op.opId)) ops.push(op);
        seen.add(op.opId);
      }
      if (failNext.ackLost) {
        failNext.ackLost = false;
        throw new Error('connection lost after apply');
      }
      return { appliedOpIds: batch.map((o) => o.opId), serverHlc: pulled(state()).serverHlc };
    },
    async pull(since) {
      calls.pull++;
      calls.sinces.push(since);
      return pulled(state());
    },
  };
  return { backend, calls, failNext, state, ops: () => ops, reset: () => (ops = []) };
}

async function device() {
  const db = memoryDb();
  await migrate(db);
  return db;
}

const outbox = (db: Db) =>
  db.getAllAsync<{ op: string; sent_at: string | null }>(
    'SELECT op, sent_at FROM sync_outbox ORDER BY created_hlc',
  );
const unsent = async (db: Db) =>
  (await outbox(db)).filter((r) => !r.sent_at).map((r) => JSON.parse(r.op) as SyncOp);

async function answer(db: Db, lessonId: string, itemIds: string[]) {
  const attemptId = uuid();
  await saveAnswer(
    db,
    lessonId,
    {
      session: {
        v: 1,
        lessonId,
        queue: [],
        answered: ['e1'],
        skipped: [],
        skippedModalities: [],
        position: 1,
      },
      answers: [{ attemptId, input: { kind: 'typed', value: 'secret answer' } }],
    },
    {
      attemptId,
      courseId: 'yo-from-en-dev',
      lessonId,
      exerciseId: 'e1',
      inputKind: 'typed',
      items: itemIds.map((learningItemId) => ({
        learningItemId,
        outcome: 'correct' as const,
        dimensionIds: [],
      })),
    },
    uuid,
  );
  return attemptId;
}

describe('the outbox', () => {
  it('appends ops with increasing HLCs in the same transaction as each write', async () => {
    const db = await device();
    await recordCompletion(db, outline, 'l1');
    await setSetting(db, 'theme', 'dark');
    const ops = await unsent(db);
    expect(ops.map((o) => o.kind)).toEqual([
      'completeLesson',
      'unlockLesson',
      'putAttempt',
      'putSetting',
    ]);
    const hlcs = ops.map((o) => o.hlc);
    expect([...hlcs].sort()).toEqual(hlcs);
    expect(new Set(hlcs).size).toBe(hlcs.length);
    expect(new Set(ops.map((o) => o.deviceId)).size).toBe(1);
    const progress = await db.getAllAsync<{ hlc: string | null }>('SELECT hlc FROM completions');
    expect(progress[0]!.hlc).toBe(ops[0]!.hlc);
  });

  it('never queues micConsent', async () => {
    const db = await device();
    await setSetting(db, 'micConsent', true);
    expect(await unsent(db)).toEqual([]);
    expect(await getSetting(db, 'micConsent', false)).toBe(true);
  });

  it('keeps only the newest unsent attempt and setting per key (last writer wins anyway)', async () => {
    const db = await device();
    await answer(db, 'l1', ['li.1']);
    await answer(db, 'l1', ['li.2']);
    await setSetting(db, 'theme', 'dark');
    await setSetting(db, 'theme', 'light');
    const ops = await unsent(db);
    expect(ops.filter((o) => o.kind === 'putAttempt')).toHaveLength(1);
    expect(
      ops.filter((o) => o.kind === 'putSetting').map((o) => (o as { value: unknown }).value),
    ).toEqual(['light']);
  });

  it('a synced attempt carries the session state only, never the answers', async () => {
    const db = await device();
    await answer(db, 'l1', ['li.1']);
    const put = (await unsent(db)).find((o) => o.kind === 'putAttempt') as { state: object };
    expect(JSON.stringify(put.state)).not.toContain('secret answer');
    expect(put.state).not.toHaveProperty('answers');
  });
});

describe('syncOnce', () => {
  it('pushes ops and one recordItemOutcomes per answer attempt, then marks them acknowledged', async () => {
    const db = await device();
    const server = fakeServer();
    const a1 = await answer(db, 'l1', ['li.1', 'li.2']);
    const a2 = await answer(db, 'l1', ['li.3']);
    await recordCompletion(db, outline, 'l1');

    expect(await syncOnce(db, server.backend)).toMatchObject({ ok: true });
    const pushed = server.ops();
    const records = pushed.filter((o) => o.kind === 'recordItemOutcomes');
    expect(records.map((o) => o.opId).sort()).toEqual([a1, a2].sort());
    expect(JSON.stringify(records)).not.toContain('secret answer');
    expect(await unsent(db)).toEqual([]);
    expect(await db.getAllAsync('SELECT outcome_id FROM item_outcomes WHERE synced = 0')).toEqual(
      [],
    );

    const before = server.ops().length;
    await syncOnce(db, server.backend);
    expect(server.ops().length).toBe(before);
  });

  it('keeps everything when the push fails, and sends it next time (nothing lost)', async () => {
    const db = await device();
    const server = fakeServer();
    await recordCompletion(db, outline, 'l1');
    await answer(db, 'l2', ['li.1']);
    server.failNext.push = true;
    expect(await syncOnce(db, server.backend)).toEqual({ ok: false, error: 'NETWORK' });
    expect((await unsent(db)).length).toBeGreaterThan(0);
    expect(await syncOnce(db, server.backend)).toMatchObject({ ok: true });
    expect(Object.keys(server.state().completions)).toEqual(['l1']);
    expect(Object.keys(server.state().itemOutcomes)).toHaveLength(1);
  });

  it('a lost acknowledgement leads to a retry that duplicates nothing', async () => {
    const db = await device();
    const server = fakeServer();
    await answer(db, 'l1', ['li.1', 'li.2']);
    server.failNext.ackLost = true;
    await syncOnce(db, server.backend);
    await syncOnce(db, server.backend);
    expect(Object.keys(server.state().itemOutcomes)).toHaveLength(2);
  });

  it('pulls from the last server clock', async () => {
    const db = await device();
    const server = fakeServer();
    await syncOnce(db, server.backend);
    await syncOnce(db, server.backend);
    expect(server.calls.sinces[0]).toBeNull();
    expect(server.calls.sinces[1]).toMatch(/\.server$/);
  });

  it('queues progress recorded before sync existed (rows with no HLC)', async () => {
    const db = await device();
    await db.runAsync("INSERT INTO completions (lesson_id) VALUES ('old')");
    await db.runAsync("INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')");
    const server = fakeServer();
    await syncOnce(db, server.backend);
    expect(Object.keys(server.state().completions)).toEqual(['old']);
    expect(server.state().settings.theme?.value).toBe('dark');
  });
});

describe('two devices (FR-037, FR-046)', () => {
  it('offline progress on both merges to the union; nothing decreases', async () => {
    const server = fakeServer();
    const a = await device();
    const b = await device();
    await recordCompletion(a, outline, 'l1');
    await answer(a, 'l1', ['li.a']);
    await recordCompletion(b, outline, 'l2');
    await answer(b, 'l2', ['li.b']);
    for (const d of [a, b, a]) await syncOnce(d, server.backend);
    for (const d of [a, b]) {
      const p = await readProgress(d);
      expect([...p.completed].sort()).toEqual(['l1', 'l2']);
      expect(p.unlocked.has('l2')).toBe(true);
      expect([...(await seenLearningItemIds(d, 'yo-from-en-dev'))].sort()).toEqual([
        'li.a',
        'li.b',
      ]);
    }
  });

  it('the attempt written last wins on both devices, and a pulled attempt resumes', async () => {
    const server = fakeServer();
    const a = await device();
    const b = await device();
    await answer(a, 'l3', ['li.1']);
    await syncOnce(a, server.backend);
    await syncOnce(b, server.backend);
    expect((await loadAttempt(b, 'l3'))?.session).toMatchObject({ lessonId: 'l3', position: 1 });
    // B moves on after seeing A's attempt; its HLC follows A's, so it wins everywhere.
    await saveAnswer(
      b,
      'l3',
      {
        session: {
          v: 1,
          lessonId: 'l3',
          queue: [],
          answered: [],
          skipped: [],
          skippedModalities: [],
          position: 7,
        },
        answers: [],
      },
      undefined,
    );
    await syncOnce(b, server.backend);
    await syncOnce(a, server.backend);
    for (const d of [a, b])
      expect((await loadAttempt(d, 'l3'))?.session).toMatchObject({ position: 7 });
  });

  it('settings follow the last writer; micConsent stays on each device', async () => {
    const server = fakeServer();
    const a = await device();
    const b = await device();
    await setSetting(a, 'theme', 'dark');
    await setSetting(a, 'micConsent', true);
    await syncOnce(a, server.backend);
    await syncOnce(b, server.backend);
    expect(await getSetting(b, 'theme', 'system')).toBe('dark');
    expect(await getSetting(b, 'micConsent', false)).toBe(false);
  });

  it('reports the settings a pull changed, so the app applies them at once (T101)', async () => {
    const server = fakeServer();
    const a = await device();
    const b = await device();
    await setSetting(a, 'theme', 'dark');
    await syncOnce(a, server.backend);
    const heard: string[][] = [];
    const off = onSettingsPulled((keys) => heard.push(keys));
    const r = await syncOnce(b, server.backend);
    expect(r.ok && r.changedSettings).toEqual(['theme']);
    // Nothing new on the next pull, so nothing to apply.
    const again = await syncOnce(b, server.backend);
    expect(again.ok && again.changedSettings).toEqual([]);
    off();
    expect(heard).toEqual([['theme']]);
  });

  it('a completion on one device clears the attempt on the other', async () => {
    const server = fakeServer();
    const a = await device();
    const b = await device();
    await answer(b, 'l1', ['li.1']);
    await syncOnce(b, server.backend);
    await syncOnce(a, server.backend);
    await recordCompletion(a, outline, 'l1');
    await syncOnce(a, server.backend);
    await syncOnce(b, server.backend);
    expect(await loadAttempt(b, 'l1')).toBeNull();
    expect((await readProgress(b)).completed.has('l1')).toBe(true);
  });
});

describe('startSync (SC-014)', () => {
  function harness() {
    const listeners: Record<string, () => void> = {};
    let tick: (() => void) | undefined;
    const runs: number[] = [];
    let release: (() => void) | undefined;
    const stop = startSync({
      run: () =>
        new Promise<void>((resolve) => {
          runs.push(runs.length);
          release = resolve;
        }),
      onReconnect: (cb) => ((listeners.reconnect = cb), () => {}),
      onForeground: (cb) => ((listeners.foreground = cb), () => {}),
      every: (ms, cb) => {
        expect(ms).toBe(60_000);
        tick = cb;
        return () => (tick = undefined);
      },
    });
    const settle = async () => {
      release?.();
      await new Promise((r) => setTimeout(r, 0));
    };
    return { listeners, tick: () => tick?.(), runs, stop, settle };
  }

  it('syncs at start, on reconnect, on return to the foreground and every 60 seconds', async () => {
    const h = harness();
    expect(h.runs).toHaveLength(1);
    await h.settle();
    h.listeners.reconnect!();
    await h.settle();
    h.listeners.foreground!();
    await h.settle();
    h.tick();
    await h.settle();
    expect(h.runs).toHaveLength(4);
    h.stop();
  });

  it('runs one sync at a time, and runs once more if asked while busy', async () => {
    const h = harness();
    h.listeners.reconnect!();
    h.tick();
    expect(h.runs).toHaveLength(1);
    await h.settle();
    expect(h.runs).toHaveLength(2);
    await h.settle();
    expect(h.runs).toHaveLength(2);
    h.stop();
  });
});

describe('exclusive (T101)', () => {
  it('runs one sync or identity change at a time, in order, and survives a failure', async () => {
    const log: string[] = [];
    const step =
      (name: string, ms: number, fail = false) =>
      async () => {
        log.push(`start ${name}`);
        await new Promise((r) => setTimeout(r, ms));
        log.push(`end ${name}`);
        if (fail) throw new Error(name);
        return name;
      };
    const a = exclusive(step('sync', 20));
    const b = exclusive(step('signOut', 1, true));
    const c = exclusive(step('sync2', 1));
    expect(await a).toBe('sync');
    await expect(b).rejects.toThrow('signOut');
    expect(await c).toBe('sync2');
    expect(log).toEqual([
      'start sync',
      'end sync',
      'start signOut',
      'end signOut',
      'start sync2',
      'end sync2',
    ]);
  });
});
