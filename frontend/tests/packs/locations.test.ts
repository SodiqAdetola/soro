// T302: installed pack locations are stored relative to the app's documents folder. iOS gives an
// app's data folder a new absolute path when the app is updated; the files move with it, so a
// relative location still reads. Full paths recorded before T302 are converted on start-up when
// the pack still reads and verifies; a pack that no longer reads is downloaded again.
import { migrate } from '../../src/db/index.ts';
import { loadInstalledCourses } from '../../src/packs/installed.ts';
import { resolvePackDir, storedPackPath } from '../../src/packs/locations.ts';
import { migratePackPaths } from '../../src/packs/path-migration.ts';
import { downloadPack, type ManagerDeps } from '../../src/packs/manager.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import {
  buildLessonPack,
  fakeRemote,
  memoryStagingStore,
  moveDocumentsFolder,
  readFixture,
  testKey,
} from '../helpers/packs.ts';

const BEFORE = 'file:///var/mobile/Containers/Data/Application/AAAA-1111/Documents/';
const AFTER = 'file:///var/mobile/Containers/Data/Application/BBBB-2222/Documents/';

const fx = readFixture('yo-from-en-dev');
const key = testKey();
const packs = ['l1', 'l2'].map((l) => buildLessonPack(fx, l, key));
const target = (p: (typeof packs)[number]) => ({
  packId: p.packId,
  packVersion: p.packVersion,
  totalBytes: [...p.files.values()].reduce((n, b) => n + b.length, 0),
});
const [l1, l2] = packs as [(typeof packs)[number], (typeof packs)[number]];

async function installed(root = BEFORE) {
  const db = memoryDb();
  await migrate(db);
  const remote = fakeRemote(packs);
  const store = memoryStagingStore({ root });
  const deps = (s: typeof store): ManagerDeps => ({
    db,
    store: s,
    remote: remote.remote,
    network: async () => ({ connected: true, type: 'wifi' }),
    trustedKeys: [key.trusted],
    chunkBytes: 1 << 20,
  });
  for (const p of packs) expect(await downloadPack(deps(store), target(p))).toEqual({ ok: true });
  return { db, remote, store, deps };
}

const paths = (db: Awaited<ReturnType<typeof installed>>['db']) =>
  db.getAllAsync<{ pack_id: string; path: string }>(
    'SELECT pack_id, path FROM packs ORDER BY pack_id',
  );
const lessonsOf = async (
  db: Awaited<ReturnType<typeof installed>>['db'],
  store: ReturnType<typeof memoryStagingStore>,
) => {
  const [course] = await loadInstalledCourses({ db, source: store, trustedKeys: [key.trusted] });
  return [...(course?.lessons.keys() ?? [])].sort();
};

/** Rewrites the records as the app recorded them before T302: full paths under `root`. */
const asFullPaths = (db: Awaited<ReturnType<typeof installed>>['db'], root: string) =>
  db.runAsync('UPDATE packs SET path = ? || path', root);

describe('pack locations', () => {
  it('are stored relative to the documents folder and resolved against the current one', () => {
    const store = memoryStagingStore({ root: AFTER });
    expect(storedPackPath(store, `${AFTER}packs/${l1.packId}@1`)).toBe(`packs/${l1.packId}@1`);
    expect(resolvePackDir(store, `packs/${l1.packId}@1`)).toBe(`${AFTER}packs/${l1.packId}@1`);
    // A full path from before T302, under an earlier documents folder (also Expo Go's scoped one).
    for (const old of [
      `${BEFORE}packs/${l1.packId}@1`,
      `${BEFORE}ExponentExperienceData/%40anonymous%2Fsoro-1/packs/${l1.packId}@1`,
    ]) {
      expect(resolvePackDir(store, old)).toBe(`${AFTER}packs/${l1.packId}@1`);
    }
  });

  it('an update that moves the documents folder keeps every lesson, with nothing downloaded', async () => {
    const { db, remote, store, deps } = await installed();
    expect((await paths(db)).map((r) => r.path)).toEqual(packs.map((p) => `packs/${p.packId}@1`));
    const served = remote.served.length;

    const updated = memoryStagingStore({ root: AFTER });
    moveDocumentsFolder(store, updated);

    expect(await lessonsOf(db, updated)).toEqual(['l1', 'l2']);
    expect(await downloadPack(deps(updated), target(l1))).toEqual({ ok: true });
    expect(remote.served.length).toBe(served);
  });
});

describe('migratePackPaths (full paths recorded before T302)', () => {
  it('converts each full path to the relative form when the pack still reads, once', async () => {
    const { db, store } = await installed();
    await asFullPaths(db, BEFORE);
    const updated = memoryStagingStore({ root: AFTER });
    moveDocumentsFolder(store, updated);

    expect(await migratePackPaths(db, updated, [key.trusted])).toEqual({
      converted: [l1.packId, l2.packId],
      dropped: [],
    });
    expect((await paths(db)).map((r) => r.path)).toEqual(packs.map((p) => `packs/${p.packId}@1`));
    expect(await lessonsOf(db, updated)).toEqual(['l1', 'l2']);
    expect(await migratePackPaths(db, updated, [key.trusted])).toEqual({
      converted: [],
      dropped: [],
    });
  });

  it('runs at start-up, before anything else reads the packs', async () => {
    const { db, store } = await installed();
    await asFullPaths(db, BEFORE);
    const updated = memoryStagingStore({ root: AFTER });
    moveDocumentsFolder(store, updated);
    let prepareContent!: (typeof import('../../src/packs/prepare.ts'))['prepareContent'];
    jest.isolateModules(() => {
      // As in a production build: no dev seed.
      jest.doMock('../../src/packs/dev-seed.ts', () => ({}));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      ({ prepareContent } = require('../../src/packs/prepare.ts'));
    });
    await prepareContent(db, updated, [key.trusted]);
    expect((await paths(db)).map((r) => r.path)).toEqual(packs.map((p) => `packs/${p.packId}@1`));
  });
});

describe('a pack that genuinely no longer reads is downloaded again', () => {
  it('the migration drops its record (not as a learner delete) and removes what is left', async () => {
    const { db, remote, store, deps } = await installed();
    await asFullPaths(db, BEFORE);
    const updated = memoryStagingStore({ root: AFTER });
    moveDocumentsFolder(store, updated);
    // l1's files are gone; one of l2's files is damaged.
    updated.dirs.delete(`${AFTER}packs/${l1.packId}@1`);
    const l2Dir = updated.dirs.get(`${AFTER}packs/${l2.packId}@1`)!;
    l2Dir.set('lesson.json', new Uint8Array([1, 2, 3]));

    expect(await migratePackPaths(db, updated, [key.trusted])).toEqual({
      converted: [],
      dropped: [l1.packId, l2.packId],
    });
    expect(await paths(db)).toEqual([]);
    expect(updated.dirs.has(`${AFTER}packs/${l2.packId}@1`)).toBe(false);
    expect(await db.getAllAsync('SELECT pack_id FROM pack_deletions')).toEqual([]);

    const served = remote.served.length;
    for (const p of packs)
      expect(await downloadPack(deps(updated), target(p))).toEqual({ ok: true });
    expect(remote.served.length).toBeGreaterThan(served);
    expect(await lessonsOf(db, updated)).toEqual(['l1', 'l2']);
  });

  it('the pack manager downloads a recorded version again when its files no longer verify', async () => {
    const { db, remote, store, deps } = await installed();
    store.dirs.get(`${BEFORE}packs/${l1.packId}@1`)!.delete('lesson.json');
    expect(await lessonsOf(db, store)).toEqual(['l2']);

    const served = remote.served.length;
    expect(await downloadPack(deps(store), target(l1))).toEqual({ ok: true });
    expect(remote.served.length).toBeGreaterThan(served);
    expect(await lessonsOf(db, store)).toEqual(['l1', 'l2']);
    expect((await paths(db)).map((r) => r.path)).toEqual(packs.map((p) => `packs/${p.packId}@1`));
  });
});
