// T070: the pack manager (contracts/lesson-pack.md rules 1–5; research A6 and R-06; FR-038,
// FR-039, FR-059, FR-060; SC-020). Downloads go to staging, are verified, then installed with one
// directory rename; interrupted downloads resume without fetching a byte twice.
import { migrate } from '../../src/db/index.ts';
import { loadInstalledLesson, isLessonInstalled } from '../../src/packs/installed.ts';
import {
  deleteDownload,
  downloadPack,
  type ManagerDeps,
  type NetworkState,
} from '../../src/packs/manager.ts';
import { setSetting } from '../../src/settings/store.ts';
import {
  loadAttempt,
  readProgress,
  recordCompletion,
  saveAttempt,
} from '../../src/sync/local-progress.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import {
  buildLessonPack,
  fakeRemote,
  fixtureOutline,
  memoryStagingStore,
  readFixture,
  testKey,
} from '../helpers/packs.ts';

const fx = readFixture('yo-from-en-dev');
const key = testKey();
const v1 = buildLessonPack(fx, 'l1', key);
const target = (p = v1) => ({
  packId: p.packId,
  packVersion: p.packVersion,
  totalBytes: [...p.files.values()].reduce((n, b) => n + b.length, 0),
});
const wifi: NetworkState = { connected: true, type: 'wifi' };
const cellular: NetworkState = { connected: true, type: 'cellular' };
const servedBytes = (served: { bytes: number }[]) => served.reduce((n, s) => n + s.bytes, 0);

async function setup(
  opts: {
    network?: NetworkState;
    store?: ReturnType<typeof memoryStagingStore>;
    packs?: (typeof v1)[];
  } = {},
) {
  const db = memoryDb();
  await migrate(db);
  const store = opts.store ?? memoryStagingStore();
  const remote = fakeRemote(opts.packs ?? [v1]);
  const deps: ManagerDeps = {
    db,
    store,
    remote: remote.remote,
    network: async () => opts.network ?? wifi,
    trustedKeys: [key.trusted],
    chunkBytes: 4096,
  };
  return { db, store, remote, deps };
}

describe('downloadPack: staging, verify, rename, install (FR-038)', () => {
  it('installs a verified pack with one rename and records it', async () => {
    const { db, store, deps } = await setup();
    const r = await downloadPack(deps, target());
    expect(r).toEqual({ ok: true });
    expect(store.moves).toEqual([
      [`mem://packs/.staging/${v1.packId}@1`, `mem://packs/${v1.packId}@1`],
    ]);
    expect(store.dirs.has(`mem://packs/.staging/${v1.packId}@1`)).toBe(false);
    expect(await isLessonInstalled(db, 'l1')).toBe(true);
    const found = await loadInstalledLesson(
      { db, source: store, trustedKeys: [key.trusted] },
      'l1',
    );
    expect(found?.lesson.pack.manifest.packId).toBe(v1.packId);
  });

  it('a partial download is never visible as a lesson', async () => {
    const { db, store, remote, deps } = await setup();
    remote.state.budget = 10_000;
    const r = await downloadPack(deps, target());
    expect(r).toEqual({ ok: false, error: 'NETWORK' });
    expect(await isLessonInstalled(db, 'l1')).toBe(false);
    expect(store.dirs.has(`mem://packs/${v1.packId}@1`)).toBe(false);
    expect(store.dirs.has(`mem://packs/.staging/${v1.packId}@1`)).toBe(true);
  });

  it('a pack that fails verification is not installed and its staging is removed', async () => {
    const other = testKey('untrusted');
    const forged = buildLessonPack(fx, 'l1', other);
    const { db, store, deps } = await setup({ packs: [forged] });
    const r = await downloadPack(deps, target(forged));
    expect(r).toEqual({ ok: false, error: 'VERIFY_FAILED' });
    expect(await isLessonInstalled(db, 'l1')).toBe(false);
    expect([...store.dirs.keys()]).toEqual([]);
  });

  it('a file whose hash does not match is fetched again, and a second mismatch fails', async () => {
    const { db, remote, deps } = await setup();
    const bad = new Uint8Array(v1.files.get('lesson.json')!);
    bad[0] = bad[0]! ^ 1;
    remote.tampered.set(`${v1.packId}@1/lesson.json`, bad);
    expect(await downloadPack(deps, target())).toEqual({ ok: false, error: 'VERIFY_FAILED' });
    expect(remote.served.filter((s) => s.path === 'lesson.json' && s.start === 0)).toHaveLength(2);
    expect(await isLessonInstalled(db, 'l1')).toBe(false);
    remote.tampered.clear();
    expect(await downloadPack(deps, target())).toEqual({ ok: true });
  });

  it('a pack already moved into place but not recorded (app killed) is recorded on retry', async () => {
    const { db, store, remote, deps } = await setup();
    // Simulate a kill between the rename and the database write.
    const realMove = store.moveDir;
    store.moveDir = async (from, to) => {
      await realMove(from, to);
      throw new Error('killed');
    };
    await expect(downloadPack(deps, target())).rejects.toThrow('killed');
    expect(await isLessonInstalled(db, 'l1')).toBe(false);
    store.moveDir = realMove;
    const before = servedBytes(remote.served);
    expect(await downloadPack(deps, target())).toEqual({ ok: true });
    expect(servedBytes(remote.served)).toBe(before);
    expect(await isLessonInstalled(db, 'l1')).toBe(true);
  });
});

describe('resume (FR-060, SC-020)', () => {
  it('resumes after an interruption without fetching any byte twice', async () => {
    const { remote, deps } = await setup();
    const total = target().totalBytes;
    remote.state.budget = Math.floor(total / 2);
    expect(await downloadPack(deps, target())).toEqual({ ok: false, error: 'NETWORK' });
    remote.state.budget = Number.POSITIVE_INFINITY;
    expect(await downloadPack(deps, target())).toEqual({ ok: true });
    expect(servedBytes(remote.served)).toBe(total);
  });

  it('resumes across several interruptions', async () => {
    const { remote, deps } = await setup();
    for (let i = 0; i < 20; i++) {
      remote.state.budget = 5000;
      const r = await downloadPack(deps, target());
      if (r.ok) break;
    }
    remote.state.budget = Number.POSITIVE_INFINITY;
    expect(await downloadPack(deps, target())).toEqual({ ok: true });
    expect(servedBytes(remote.served)).toBe(target().totalBytes);
  });

  it('an update fetches only the files whose hash changed', async () => {
    const v2 = buildLessonPack(fx, 'l1', key, { packVersion: 2, courseVersion: '9.9.9' });
    const { db, store, remote, deps } = await setup({ packs: [v1, v2] });
    expect(await downloadPack(deps, target(v1))).toEqual({ ok: true });
    remote.served.length = 0;
    expect(await downloadPack(deps, target(v2))).toEqual({ ok: true });
    const fetched = new Set(remote.served.map((s) => s.path));
    expect(fetched).toEqual(new Set(['manifest.json', 'manifest.sig', 'course-config.json']));
    expect(store.dirs.has(`mem://packs/${v1.packId}@1`)).toBe(false);
    const found = await loadInstalledLesson(
      { db, source: store, trustedKeys: [key.trusted] },
      'l1',
    );
    expect(found?.course.outline.courseVersion).toBe(fixtureOutline(fx, '9.9.9').courseVersion);
  });

  it('an installed version is not downloaded again', async () => {
    const { remote, deps } = await setup();
    await downloadPack(deps, target());
    remote.served.length = 0;
    expect(await downloadPack(deps, target())).toEqual({ ok: true });
    expect(remote.served).toEqual([]);
  });
});

describe('storage full', () => {
  it('refuses before fetching when free space is below the pack size', async () => {
    const store = memoryStagingStore({ freeBytes: 100 });
    const { db, remote, deps } = await setup({ store });
    expect(await downloadPack(deps, target())).toEqual({ ok: false, error: 'STORAGE_FULL' });
    expect(remote.served).toEqual([]);
    expect([...store.dirs.keys()]).toEqual([]);
    expect(await isLessonInstalled(db, 'l1')).toBe(false);
  });

  it('a write that fails for lack of space leaves nothing behind', async () => {
    const store = memoryStagingStore({ failWritesAfterBytes: 6000 });
    const { db, deps } = await setup({ store });
    expect(await downloadPack(deps, target())).toEqual({ ok: false, error: 'STORAGE_FULL' });
    expect([...store.dirs.keys()]).toEqual([]);
    expect(await isLessonInstalled(db, 'l1')).toBe(false);
  });
});

describe('Wi-Fi only (FR-059)', () => {
  it('blocks a download on mobile data when Wi-Fi only is on, fetching nothing', async () => {
    const { db, remote, deps } = await setup({ network: cellular });
    await setSetting(db, 'wifiOnly', true);
    expect(await downloadPack(deps, target())).toEqual({ ok: false, error: 'WIFI_REQUIRED' });
    expect(remote.served).toEqual([]);
    expect(remote.signed).toEqual([]);
  });

  it('downloads on mobile data when Wi-Fi only is off, and on Wi-Fi when it is on', async () => {
    const a = await setup({ network: cellular });
    expect(await downloadPack(a.deps, target())).toEqual({ ok: true });
    const b = await setup({ network: wifi });
    await setSetting(b.db, 'wifiOnly', true);
    expect(await downloadPack(b.deps, target())).toEqual({ ok: true });
  });

  it('reports OFFLINE with no connection', async () => {
    const { deps } = await setup({ network: { connected: false, type: 'none' } });
    expect(await downloadPack(deps, target())).toEqual({ ok: false, error: 'OFFLINE' });
  });
});

describe('deleteDownload (FR-039)', () => {
  it('frees the pack and keeps completions, unlocks and the in-progress attempt', async () => {
    const { db, store, deps } = await setup();
    await downloadPack(deps, target());
    const outline = fixtureOutline(fx);
    await recordCompletion(db, outline, 'l1');
    await saveAttempt(db, 'l2', { session: { v: 1 }, answers: [] });
    const before = await readProgress(db);

    await deleteDownload(db, store, v1.packId);

    expect(await isLessonInstalled(db, 'l1')).toBe(false);
    expect(store.dirs.has(`mem://packs/${v1.packId}@1`)).toBe(false);
    expect(await readProgress(db)).toEqual(before);
    expect(await loadAttempt(db, 'l2')).toEqual({ session: { v: 1 }, answers: [] });
  });

  it('also removes a partial download in staging', async () => {
    const { store, remote, deps, db } = await setup();
    remote.state.budget = 5000;
    await downloadPack(deps, target());
    await deleteDownload(db, store, v1.packId);
    expect([...store.dirs.keys()]).toEqual([]);
  });
});

it('reports progress as bytes arrive', async () => {
  const { deps } = await setup();
  const seen: number[] = [];
  await downloadPack(deps, target(), { onProgress: (received) => seen.push(received) });
  expect(seen.length).toBeGreaterThan(1);
  expect(seen.at(-1)).toBe(target().totalBytes);
  expect([...seen].sort((a, b) => a - b)).toEqual(seen);
});
