// T286 (TDD): passing a jump-ahead test on the device (FR-102). recordJumpAhead writes, with their
// sync ops, in one transaction: a completion for every lesson of every earlier unit and every
// earlier section's section review node, and the unlock of the section's first lesson. The test
// itself is never a completion, and no item outcome is invented.
import { applyOps, EMPTY_PROGRESS, type SyncOp } from '@soro/engine';
import { migrate, type Db } from '../../src/db/index.ts';
import { readProgress, recordCompletion, recordJumpAhead } from '../../src/sync/local-progress.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { fixtureOutline, readFixture } from '../helpers/packs.ts';

const outline = fixtureOutline(readFixture('yo-from-en-dev'));
// Section a1: u1 (l1, l2, l3, r1), u2 (l4, r2), then sr1. Section a1b: j1b, u3 (l5, r3), sr2.
const EARLIER = ['l1', 'l2', 'l3', 'r1', 'l4', 'r2', 'sr1'];

async function device() {
  const db = memoryDb();
  await migrate(db);
  return db;
}
const ops = async (db: Db) =>
  (await db.getAllAsync<{ op: string }>('SELECT op FROM sync_outbox ORDER BY created_hlc')).map(
    (r) => JSON.parse(r.op) as SyncOp,
  );

describe('recordJumpAhead (T286)', () => {
  it('completes every earlier lesson and section review node, and unlocks the section', async () => {
    const db = await device();
    const r = await recordJumpAhead(db, outline, 'j1b');
    expect(r.completedUnits).toEqual(['u1', 'u2']);
    const p = await readProgress(db);
    expect([...p.completed].sort()).toEqual([...EARLIER].sort());
    expect(p.unlocked.has('l5')).toBe(true);
    expect(p.completed.has('j1b')).toBe(false);
  });

  it('appends one op per write, and they replay to the same state', async () => {
    const db = await device();
    await recordJumpAhead(db, outline, 'j1b');
    const all = await ops(db);
    const kinds = all.map((o) => o.kind);
    expect(kinds.filter((k) => k === 'completeLesson')).toHaveLength(EARLIER.length);
    expect(kinds.filter((k) => k === 'unlockLesson')).toHaveLength(1);
    expect(kinds).not.toContain('recordItemOutcomes');
    const state = applyOps(EMPTY_PROGRESS, all);
    expect(Object.keys(state.completions).sort()).toEqual([...EARLIER].sort());
    expect(applyOps(state, all)).toEqual(state); // replays change nothing
    expect(Object.keys(state.itemOutcomes)).toEqual([]);
  });

  it('writes nothing if the app dies part way (one transaction)', async () => {
    const db = await device();
    const run = db.runAsync.bind(db);
    let n = 0;
    db.runAsync = (async (...args: Parameters<Db['runAsync']>) => {
      if (String(args[0]).startsWith('INSERT INTO completions') && ++n === 4)
        throw new Error('killed');
      return run(...args);
    }) as Db['runAsync'];
    await expect(recordJumpAhead(db, outline, 'j1b')).rejects.toThrow('killed');
    db.runAsync = run;
    const p = await readProgress(db);
    expect(p.completed.size).toBe(0);
    expect(await ops(db)).toEqual([]);
  });

  it('keeps lessons completed earlier as they were, and is idempotent', async () => {
    const db = await device();
    await recordCompletion(db, outline, 'l1');
    const before = await db.getFirstAsync<{ hlc: string }>(
      "SELECT hlc FROM completions WHERE lesson_id = 'l1'",
    );
    await recordJumpAhead(db, outline, 'j1b');
    await recordJumpAhead(db, outline, 'j1b');
    const after = await db.getFirstAsync<{ hlc: string }>(
      "SELECT hlc FROM completions WHERE lesson_id = 'l1'",
    );
    expect(after).toEqual(before);
    expect((await readProgress(db)).completed.size).toBe(EARLIER.length);
  });

  it('merges with lessons completed on a second device', async () => {
    const a = await device();
    const b = await device();
    await recordJumpAhead(a, outline, 'j1b');
    await recordCompletion(b, outline, 'l5');
    const merged = applyOps(EMPTY_PROGRESS, [...(await ops(a)), ...(await ops(b))]);
    expect(Object.keys(merged.completions).sort()).toEqual([...EARLIER, 'l5'].sort());
    expect(merged.completions.j1b).toBeUndefined();
  });

  it('refuses a lesson that is not a jump-ahead test', async () => {
    await expect(recordJumpAhead(await device(), outline, 'l5')).rejects.toThrow(/jump-ahead/);
  });
});
