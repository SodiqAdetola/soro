// T078: the content update client (research A7; FR-013, FR-059; data-model.md
// `content_cursor.last_revision`, `withdrawn_items`). Withdrawals apply at once on any connection;
// corrected files wait for Wi-Fi when Wi-Fi only is on.
import { migrate } from '../../src/db/index.ts';
import { loadInstalledLesson } from '../../src/packs/installed.ts';
import { downloadPack, type ManagerDeps, type NetworkState } from '../../src/packs/manager.ts';
import {
  applyContentUpdates,
  processPendingUpdates,
  type Revision,
} from '../../src/packs/updates.ts';
import { setSetting } from '../../src/settings/store.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import {
  buildLessonPack,
  fakeRemote,
  memoryStagingStore,
  readFixture,
  testKey,
} from '../helpers/packs.ts';

const fx = readFixture('yo-from-en-dev');
const key = testKey();
const v1 = buildLessonPack(fx, 'l1', key);
const v2 = buildLessonPack(fx, 'l1', key, { packVersion: 2, courseVersion: '9.9.9' });
const size = (p: typeof v1) => [...p.files.values()].reduce((n, b) => n + b.length, 0);
const latest = { [v1.packId]: { packId: v2.packId, packVersion: 2, totalBytes: size(v2) } };

async function setup(network: NetworkState = { connected: true, type: 'wifi' }) {
  const db = memoryDb();
  await migrate(db);
  const store = memoryStagingStore();
  const remote = fakeRemote([v1, v2]);
  const net = { current: network };
  const manager: ManagerDeps = {
    db,
    store,
    remote: remote.remote,
    network: async () => net.current,
    trustedKeys: [key.trusted],
    chunkBytes: 4096,
  };
  await downloadPack(manager, { packId: v1.packId, packVersion: 1, totalBytes: size(v1) });
  remote.served.length = 0;
  return { db, store, remote, manager, net };
}

/** A paged revision feed, as content_updates returns it. */
function feed(revisions: Revision[], pageSize = 2) {
  const calls: number[] = [];
  return {
    calls,
    fetchUpdates: async (since: number) => {
      calls.push(since);
      return revisions.filter((r) => r.revision > since).slice(0, pageSize);
    },
    pageSize,
  };
}

const withdrawn = (revision: number, itemId: string, packs = [v1.packId]): Revision => ({
  revision,
  itemId,
  action: 'withdrawn',
  newVersion: null,
  affectedPacks: packs,
});
const corrected = (revision: number, itemId: string, packs = [v1.packId]): Revision => ({
  revision,
  itemId,
  action: 'corrected',
  newVersion: 2,
  affectedPacks: packs,
});

const cursor = async (db: ReturnType<typeof memoryDb>) =>
  (await db.getFirstAsync<{ last_revision: number }>('SELECT last_revision FROM content_cursor'))!
    .last_revision;

it('applies withdrawals from the cursor, following every page, and advances the cursor', async () => {
  const { db } = await setup();
  const f = feed([withdrawn(1, 'a'), withdrawn(2, 'b'), withdrawn(3, 'c')]);
  const r = await applyContentUpdates({ db, fetchUpdates: f.fetchUpdates, pageSize: f.pageSize });
  expect(r).toEqual({ ok: true, withdrawn: ['a', 'b', 'c'], queued: [] });
  expect(f.calls).toEqual([0, 2]); // a short page means the feed is drained
  expect(await cursor(db)).toBe(3);
  const rows = await db.getAllAsync(
    'SELECT item_id, revision FROM withdrawn_items ORDER BY item_id',
  );
  expect(rows).toEqual([
    { item_id: 'a', revision: 1 },
    { item_id: 'b', revision: 2 },
    { item_id: 'c', revision: 3 },
  ]);
});

it('withdrawals apply on mobile data even with Wi-Fi only on, and reach the installed lesson', async () => {
  const { db, store, manager } = await setup({ connected: true, type: 'cellular' });
  await setSetting(db, 'wifiOnly', true);
  const item = fx.exercises.find((e) => fx.lessons[0]!.exerciseIds.includes(e.exerciseId))!
    .dependsOnItemIds[0]!;
  await applyContentUpdates({ db, fetchUpdates: feed([withdrawn(1, item)]).fetchUpdates });
  const found = await loadInstalledLesson(
    { db, source: store, trustedKeys: manager.trustedKeys },
    'l1',
  );
  expect(found?.lesson.pack.withdrawnItemIds).toContain(item);
});

it('is idempotent: the same revisions again change nothing', async () => {
  const { db } = await setup();
  const revs = [withdrawn(1, 'a'), corrected(2, 'b')];
  await applyContentUpdates({ db, fetchUpdates: async () => revs });
  await db.runAsync('UPDATE content_cursor SET last_revision = 0');
  await applyContentUpdates({ db, fetchUpdates: async (s) => revs.filter((r) => r.revision > s) });
  expect(await db.getAllAsync('SELECT * FROM withdrawn_items')).toHaveLength(1);
  expect(await db.getAllAsync('SELECT * FROM pending_pack_updates')).toHaveLength(1);
});

it('leaves the cursor where it was when the feed cannot be read', async () => {
  const { db } = await setup();
  const r = await applyContentUpdates({
    db,
    fetchUpdates: async () => {
      throw new Error('offline');
    },
  });
  expect(r).toEqual({ ok: false });
  expect(await cursor(db)).toBe(0);
});

it('queues corrections only for installed packs', async () => {
  const { db } = await setup();
  const r = await applyContentUpdates({
    db,
    fetchUpdates: feed([corrected(1, 'x', [v1.packId, 'other.u1.l9'])]).fetchUpdates,
  });
  expect(r).toEqual({ ok: true, withdrawn: [], queued: [v1.packId] });
});

describe('processPendingUpdates', () => {
  it('waits for Wi-Fi when Wi-Fi only is on, then fetches only the changed files', async () => {
    const { db, store, remote, manager, net } = await setup({ connected: true, type: 'cellular' });
    await setSetting(db, 'wifiOnly', true);
    await applyContentUpdates({ db, fetchUpdates: feed([corrected(1, 'x')]).fetchUpdates });
    const deps = { manager, latestTarget: async (id: string) => latest[id] ?? null };

    expect(await processPendingUpdates(deps)).toEqual({ updated: [], waiting: [v1.packId] });
    expect(remote.served).toEqual([]);

    net.current = { connected: true, type: 'wifi' };
    expect(await processPendingUpdates(deps)).toEqual({ updated: [v1.packId], waiting: [] });
    expect(new Set(remote.served.map((s) => s.path))).toEqual(
      new Set(['manifest.json', 'manifest.sig', 'course-config.json']),
    );
    expect(await db.getAllAsync('SELECT * FROM pending_pack_updates')).toEqual([]);
    const found = await loadInstalledLesson(
      { db, source: store, trustedKeys: manager.trustedKeys },
      'l1',
    );
    expect(found?.lesson.pack.manifest.packVersion).toBe(2);
  });

  it('drops a pending update for a pack that was deleted', async () => {
    const { db, manager } = await setup();
    await db.runAsync(
      'INSERT INTO pending_pack_updates (pack_id, revision) VALUES (?, 1)',
      'gone.u1.l1',
    );
    expect(await processPendingUpdates({ manager, latestTarget: async () => null })).toEqual({
      updated: [],
      waiting: [],
    });
    expect(await db.getAllAsync('SELECT * FROM pending_pack_updates')).toEqual([]);
  });
});
