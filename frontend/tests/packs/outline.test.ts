// T190: the latest course outline when online. A newer, verified outline file replaces the outline
// inside installed packs, so new lessons appear before they are downloaded; a tampered one is
// refused; offline, the pack outline is used (contracts/lesson-pack.md "Course outline file").
import { signManifest, type CourseOutline } from '@soro/content-schema';
import { migrate } from '../../src/db/index.ts';
import { loadInstalledCourses } from '../../src/packs/installed.ts';
import { refreshOutline, type OutlineRemote } from '../../src/packs/outline.ts';
import { installPack } from '../../src/packs/store.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import {
  buildLessonPack,
  fixtureOutline,
  memoryStore,
  readFixture,
  testKey,
} from '../helpers/packs.ts';

const fx = readFixture('yo-from-en-dev');
const key = testKey();
const courseId = fx.course.courseId;

/** A newer outline with one more lesson in the first unit. */
function newerOutline(version = '9.0.0'): CourseOutline {
  const o = structuredClone(fixtureOutline(fx, version));
  o.sections[0]!.units[0]!.lessons.push('l-new');
  return o;
}

function outlineFile(outline: CourseOutline, signer = key) {
  const items = outline.sections
    .flatMap((s) => s.units)
    .map((u) => ({ itemId: u.canDo.itemId, version: u.canDo.version, status: 'approved' }));
  const file = {
    outlineFormat: 1,
    courseId,
    releaseKeyId: signer.keyId,
    builtAt: '2026-11-29T12:00:00Z',
    outline,
    items,
  };
  return { json: JSON.stringify(file), sig: signManifest(file, signer.secretKey) };
}

function remote(
  served: { courseVersion: string; json: string; sig: string } | null,
  opts: { offline?: boolean } = {},
): OutlineRemote & { fetched: string[] } {
  const fetched: string[] = [];
  return {
    fetched,
    async latestOutline(id) {
      if (opts.offline) throw new Error('offline');
      return served && id === courseId ? { courseId, courseVersion: served.courseVersion } : null;
    },
    async signUrls(target, paths) {
      return Object.fromEntries(paths.map((p) => [p, `mem://${target.courseVersion}/${p}`]));
    },
    async fetchText(url) {
      fetched.push(url);
      return url.endsWith('outline.json') ? served!.json : served!.sig;
    },
  };
}

async function setup() {
  const db = memoryDb();
  await migrate(db);
  const store = memoryStore();
  await installPack(db, store, buildLessonPack(fx, 'l1', key), [key.trusted]);
  const deps = { db, trustedKeys: [key.trusted] };
  const course = async () =>
    (await loadInstalledCourses({ db, source: store, trustedKeys: [key.trusted] }))[0]!;
  const refresh = async (r: OutlineRemote) =>
    refreshOutline(deps, r, courseId, (await course()).outline.courseVersion);
  return { db, store, deps, course, refresh };
}

it('a newer fetched outline wins over the pack outline', async () => {
  const { course, refresh } = await setup();
  const f = outlineFile(newerOutline());
  expect(await refresh(remote({ courseVersion: '9.0.0', ...f }))).toBe('updated');
  const c = await course();
  expect(c.outline.courseVersion).toBe('9.0.0');
  expect(c.outline.sections[0]!.units[0]!.lessons).toContain('l-new');
});

it('does not fetch when the installed outline is already the newest', async () => {
  const { course, refresh } = await setup();
  const current = (await course()).outline.courseVersion;
  const r = remote({ courseVersion: current, ...outlineFile(fixtureOutline(fx)) });
  expect(await refresh(r)).toBe('current');
  expect(r.fetched).toEqual([]);
});

it('a tampered outline is refused and the pack outline stays', async () => {
  const { course, refresh } = await setup();
  const before = (await course()).outline;
  const f = outlineFile(newerOutline());
  const tampered = f.json.replace('l-new', 'l-evil');
  expect(await refresh(remote({ courseVersion: '9.0.0', json: tampered, sig: f.sig }))).toBe(
    'refused',
  );
  expect((await course()).outline).toEqual(before);
});

it('an outline signed by an untrusted key is refused', async () => {
  const { refresh } = await setup();
  const f = outlineFile(newerOutline(), testKey('stranger'));
  expect(await refresh(remote({ courseVersion: '9.0.0', ...f }))).toBe('refused');
});

it('offline, the pack outline is used', async () => {
  const { course, refresh } = await setup();
  const before = (await course()).outline;
  expect(await refresh(remote(null, { offline: true }))).toBe('offline');
  expect((await course()).outline).toEqual(before);
});

it('a stored outline that no longer verifies is ignored', async () => {
  const { db, course, refresh } = await setup();
  await refresh(remote({ courseVersion: '9.0.0', ...outlineFile(newerOutline()) }));
  expect((await course()).outline.courseVersion).toBe('9.0.0');
  await db.runAsync('UPDATE fetched_outlines SET sig = ?', '00');
  expect((await course()).outline.courseVersion).not.toBe('9.0.0');
});
