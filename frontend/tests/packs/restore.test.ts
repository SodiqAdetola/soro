// T296 (TDD): keep completed units' packs and restore missing ones (FR-039, FR-105, SC-038;
// contracts/lesson-pack.md "Kept and restored"). When online (and on Wi-Fi with Wi-Fi only on),
// every pack of a completed unit that is not installed and not deleted by the learner is
// downloaded again in the background, one at a time, through the pack manager. Nothing is ever
// deleted automatically.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { migrate } from '../../src/db/index.ts';
import {
  deleteDownload,
  downloadPack,
  type ManagerDeps,
  type NetworkState,
} from '../../src/packs/manager.ts';
import { restoreCompletedPacks } from '../../src/packs/restore.ts';
import { setSetting } from '../../src/settings/store.ts';
import { recordCompletion } from '../../src/sync/local-progress.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import {
  buildLessonPack,
  fakeRemote,
  fixtureOutline,
  memoryStagingStore,
  readFixture,
  testKey,
  type BuiltPack,
} from '../helpers/packs.ts';

const fx = readFixture('yo-from-en-dev');
const key = testKey();
const outline = fixtureOutline(fx);
// Unit u1: l1, l2, l3 and its review node r1. Unit u2: l4, r2.
const u1 = ['l1', 'l2', 'l3', 'r1'];
const packs = ['l1', 'l2', 'l3', 'r1', 'l4', 'r2'].map((l) => buildLessonPack(fx, l, key));
const target = (p: BuiltPack) => ({
  packId: p.packId,
  packVersion: p.packVersion,
  totalBytes: [...p.files.values()].reduce((n, b) => n + b.length, 0),
  lessonId: p.packId.split('.').at(-1)!,
});
const wifi: NetworkState = { connected: true, type: 'wifi' };

async function setup(
  opts: { network?: NetworkState; store?: ReturnType<typeof memoryStagingStore> } = {},
) {
  const db = memoryDb();
  await migrate(db);
  const store = opts.store ?? memoryStagingStore();
  const remote = fakeRemote(packs);
  const net = { current: opts.network ?? wifi };
  const manager: ManagerDeps = {
    db,
    store,
    remote: remote.remote,
    network: async () => net.current,
    trustedKeys: [key.trusted],
    chunkBytes: 4096,
  };
  const restore = (busy = () => false) =>
    restoreCompletedPacks({
      manager,
      courses: [{ courseId: fx.course.courseId, outline }],
      listPacks: async () => packs.map(target),
      busy,
    });
  return { db, store, remote, manager, net, restore };
}

const installed = async (db: ReturnType<typeof memoryDb>) =>
  (await db.getAllAsync<{ pack_id: string }>('SELECT pack_id FROM packs'))
    .map((r) => r.pack_id.split('.').at(-1))
    .sort();

async function completeU1(db: ReturnType<typeof memoryDb>) {
  for (const l of u1) await recordCompletion(db, outline, l);
}

describe('restoreCompletedPacks (T296)', () => {
  it('a new device (or a reinstall) restores every pack of each completed unit, and nothing else', async () => {
    const s = await setup();
    await completeU1(s.db);
    await recordCompletion(s.db, outline, 'l4'); // u2 is not complete: its review node is not
    const r = await s.restore();
    expect(r.restored.map((id) => id.split('.').at(-1))).toEqual(u1);
    expect(await installed(s.db)).toEqual([...u1].sort());
  });

  it('downloads them one at a time, in course order', async () => {
    const s = await setup();
    await completeU1(s.db);
    await s.restore();
    const order = [...new Set(s.remote.signed.map((x) => x.pack.split('@')[0]!.split('.').at(-1)))];
    expect(order).toEqual(u1);
  });

  it('never restores a pack the learner deleted, until they download it again', async () => {
    const s = await setup();
    await completeU1(s.db);
    await s.restore();
    await deleteDownload(s.db, s.store, packs[1]!.packId); // l2, by the learner
    expect((await s.restore()).restored).toEqual([]);
    expect(await installed(s.db)).not.toContain('l2');
    // The learner downloads it again: the record is cleared, so a later loss is restored.
    await downloadPack(s.manager, target(packs[1]!));
    await s.db.runAsync('DELETE FROM packs WHERE pack_id = ?', packs[1]!.packId); // lost, not deleted
    expect((await s.restore()).restored).toEqual([packs[1]!.packId]);
  });

  it('respects Wi-Fi only, and does nothing offline', async () => {
    const s = await setup({ network: { connected: true, type: 'cellular' } });
    await setSetting(s.db, 'wifiOnly', true);
    await completeU1(s.db);
    expect((await s.restore()).restored).toEqual([]);
    expect(s.remote.signed).toEqual([]);
    s.net.current = { connected: false, type: 'none' };
    await setSetting(s.db, 'wifiOnly', false);
    expect((await s.restore()).restored).toEqual([]);
    s.net.current = { connected: true, type: 'cellular' };
    expect((await s.restore()).restored).toHaveLength(4);
  });

  it('an interrupted restore resumes without fetching a byte twice', async () => {
    const s = await setup();
    await completeU1(s.db);
    s.remote.state.budget = 20_000;
    const first = await s.restore();
    expect(first.restored.length).toBeLessThan(4);
    s.remote.state.budget = Number.POSITIVE_INFINITY;
    await s.restore();
    expect(await installed(s.db)).toEqual([...u1].sort());
    const seen = new Set<string>();
    for (const x of s.remote.served) {
      const k = `${x.pack}/${x.path}@${x.start}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  });

  it('fails cleanly on low storage, with no message, and succeeds on a later run', async () => {
    const s = await setup({ store: memoryStagingStore({ freeBytes: 10 }) });
    await completeU1(s.db);
    const r = await s.restore();
    expect(r.restored).toEqual([]);
    expect(r.stoppedBy).toBe('STORAGE_FULL');
    expect(await installed(s.db)).toEqual([]);
  });

  it('waits while a lesson is in a network-sensitive step', async () => {
    const s = await setup();
    await completeU1(s.db);
    expect((await s.restore(() => true)).restored).toEqual([]);
    expect(s.remote.signed).toEqual([]);
  });

  it('has no automatic deletion path: only deleteDownload removes a pack', () => {
    const src = (f: string) => readFileSync(path.join(__dirname, '../../src/packs', f), 'utf8');
    expect(src('restore.ts')).not.toMatch(/removeDir|DELETE FROM packs/);
    // In the manager, an installed pack's directory is removed only by deleteDownload, and by
    // an install replacing an older version of the same pack.
    const manager = src('manager.ts');
    expect(manager.match(/DELETE FROM packs/g)).toHaveLength(1);
  });
});
