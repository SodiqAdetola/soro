// Builds signed lesson packs in memory from a real dev fixture course (content/fixtures/), with
// both profiles and the course outline in course-config.json, the way `soro pack build` does.
// Also an in-memory PackStore. Keys are generated per test run.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  courseOutlineFrom,
  generateSecretKey,
  publicKeyFor,
  signManifest,
  tipItemRefs,
  type ContentItem,
  type Course,
  type Exercise,
  type LearningItem,
  type Lesson,
  type SpeechRoute,
  type Spine,
  type Tip,
  type TrustedKey,
} from '@soro/content-schema';
import type { PackRemote, StagingStore } from '../../src/packs/manager.ts';
import type { PackStore } from '../../src/packs/store.ts';

const repo = path.resolve(__dirname, '../../..');
const json = (p: string): unknown => JSON.parse(readFileSync(path.join(repo, p), 'utf8'));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const utf8 = (s: string) => new TextEncoder().encode(s);

export type Fixture = {
  dir: string;
  course: Course;
  lessons: Lesson[];
  exercises: Exercise[];
  items: ContentItem[];
  learningItems: LearningItem[];
  tips: Tip[];
};

export function readFixture(courseId = 'yo-from-en-dev'): Fixture {
  const dir = `content/fixtures/${courseId}`;
  return {
    dir,
    course: json(`${dir}/course.json`) as Course,
    lessons: json(`${dir}/lessons.json`) as Lesson[],
    exercises: json(`${dir}/exercises.json`) as Exercise[],
    items: json(`${dir}/items.json`) as ContentItem[],
    learningItems: json(`${dir}/learning-items.json`) as LearningItem[],
    tips: json(`${dir}/tips.json`) as Tip[],
  };
}

/** The outline `soro pack build` writes for a fixture course. */
export function fixtureOutline(fx: Fixture, courseVersion = fx.course.version) {
  const byId = new Map(fx.items.map((i) => [i.itemId, i]));
  // With the fixture spine's points and settings, as `soro pack build` writes it (T263, T285).
  return courseOutlineFrom(
    { ...fx.course, version: courseVersion },
    (id) => {
      const i = byId.get(id);
      return i?.text ? { version: i.version, text: i.text } : undefined;
    },
    json('content/fixtures/spine/spine.json') as Spine,
  );
}

export const profileJson = (code: string) =>
  json(`content/languages/${code}/profile.json`) as { version: string };

export function testKey(keyId = 'test-key') {
  const secretKey = generateSecretKey();
  const trusted: TrustedKey = { keyId, publicKey: publicKeyFor(secretKey) };
  return { keyId, secretKey, trusted };
}

export type BuiltPack = { packId: string; packVersion: number; files: Map<string, Uint8Array> };

/** A lesson pack's `lesson.json` content for a fixture lesson, as `soro pack build` writes it. */
export function packLessonContent(fx: Fixture, lessonId: string) {
  const lesson = fx.lessons.find((l) => l.lessonId === lessonId)!;
  const ids = new Set(lesson.exerciseIds);
  for (const e of fx.exercises)
    if (ids.has(e.exerciseId) && e.replacementExerciseId) ids.add(e.replacementExerciseId);
  const exercises = fx.exercises.filter((e) => ids.has(e.exerciseId));
  const { course } = fx;
  // A unit's packs carry its Tips and key phrases; a section review node or jump-ahead test
  // carries neither (T271).
  const unit = course.sections.flatMap((s) => s.units).find((u) => u.unitId === lesson.unitId);
  const practised = new Set([
    ...exercises.flatMap((e) => e.practises ?? []),
    ...(unit?.keyPhraseIds ?? []),
  ]);
  const learningItems = fx.learningItems.filter((l) => practised.has(l.learningItemId));
  const tips = (unit?.tipIds ?? []).map((id) => fx.tips.find((t) => t.tipId === id)!);
  const used = new Set([
    ...exercises.flatMap((e) => e.dependsOnItemIds),
    ...learningItems.flatMap((l) => [l.meaningItemId, ...(l.formItemIds ?? [])]),
    ...tips.flatMap(tipItemRefs),
  ]);
  // Each text item's clip travels with it, as `soro pack build` packs it (FR-082; T236).
  for (const i of fx.items) if (used.has(i.itemId) && i.audioItemId) used.add(i.audioItemId);
  const items = fx.items.filter((i) => used.has(i.itemId));
  return { lesson, exercises, items, learningItems, tips };
}

export function buildLessonPack(
  fx: Fixture,
  lessonId: string,
  key: { keyId: string; secretKey: string },
  opts: {
    packVersion?: number;
    courseVersion?: string;
    speech?: SpeechRoute;
    audio?: boolean;
  } = {},
): BuiltPack {
  const { lesson, exercises, items, learningItems, tips } = packLessonContent(fx, lessonId);
  const { course } = fx;
  const used = new Set(items.map((i) => i.itemId));
  const byId = new Map(fx.items.map((i) => [i.itemId, i]));
  const outline = fixtureOutline(fx, opts.courseVersion);
  const canDoItems = outline.sections
    .flatMap((s) => s.units)
    .map((u) => byId.get(u.canDo.itemId)!)
    .filter((c) => !used.has(c.itemId));
  const packId = `${course.courseId}.${lesson.unitId ?? lesson.sectionId}.${lesson.lessonId}`;
  const files = new Map<string, Uint8Array>([
    ['lesson.json', utf8(JSON.stringify({ lesson, exercises, items, learningItems, tips }))],
    [
      'course-config.json',
      utf8(
        JSON.stringify({
          courseId: course.courseId,
          language: {
            profile: profileJson(course.targetLanguage),
            speech: opts.speech ?? { source: 'none' },
            ...(opts.audio !== undefined ? { audio: opts.audio } : {}),
          },
          baseLanguage: { profile: profileJson(course.baseLanguage) },
          outline,
        }),
      ),
    ],
  ]);
  for (const i of items) {
    if (i.mediaPath)
      files.set(i.mediaPath, new Uint8Array(readFileSync(path.join(repo, fx.dir, i.mediaPath))));
  }
  const entries = [...files].map(([p, b]) => ({ path: p, sha256: sha(b), bytes: b.length }));
  const manifest = {
    packFormat: 1,
    packId,
    packVersion: opts.packVersion ?? 1,
    courseId: course.courseId,
    lessonId,
    profile: {
      languageCode: course.targetLanguage,
      version: profileJson(course.targetLanguage).version,
    },
    builtAt: '2026-11-28T12:00:00Z',
    releaseKeyId: key.keyId,
    totalBytes: entries.reduce((n, e) => n + e.bytes, 0),
    files: entries,
    items: [...items, ...canDoItems].map((i) => ({
      itemId: i.itemId,
      version: i.version,
      status: 'approved',
      origin: i.provenance.origin,
      policy: {
        policyId: i.approval.policy!.policyId,
        policyVersion: i.approval.policy!.policyVersion,
      },
    })),
  };
  files.set('manifest.json', utf8(JSON.stringify(manifest)));
  files.set('manifest.sig', utf8(signManifest(manifest, key.secretKey)));
  return { packId, packVersion: manifest.packVersion, files };
}

/** A PackStore over a Map, rooted at `root` (the documents folder; default `mem://`). */
export function memoryStore(
  opts: { root?: string } = {},
): PackStore & { dirs: Map<string, Map<string, Uint8Array>> } {
  const root = opts.root ?? 'mem://';
  const dirs = new Map<string, Map<string, Uint8Array>>();
  return {
    dirs,
    documentsUri: () => root,
    packDir: (name) => `${root}packs/${name}`,
    async writeFile(dir, rel, bytes) {
      if (!dirs.has(dir)) dirs.set(dir, new Map());
      dirs.get(dir)!.set(rel, bytes);
    },
    async removeDir(dir) {
      dirs.delete(dir);
    },
    async listFiles(dir) {
      const d = dirs.get(dir);
      if (!d) throw new Error(`no directory ${dir}`);
      return [...d.keys()];
    },
    async readFile(dir, rel) {
      const b = dirs.get(dir)?.get(rel);
      if (!b) throw new Error(`no file ${dir}/${rel}`);
      return b;
    },
  };
}

export const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex');

/** An in-memory StagingStore (T070): staging directories, appends, an atomic move, free space,
 * and an optional "disk full" point after which writes fail. */
export function memoryStagingStore(
  opts: { freeBytes?: number; failWritesAfterBytes?: number; root?: string } = {},
) {
  const root = opts.root ?? 'mem://';
  const base = memoryStore({ root });
  let written = 0;
  const full = () => {
    const e = new Error('ENOSPC: no space left on device');
    (e as Error & { code?: string }).code = 'ENOSPC';
    return e;
  };
  const count = (n: number) => {
    if (opts.failWritesAfterBytes !== undefined && written + n > opts.failWritesAfterBytes)
      throw full();
    written += n;
  };
  const store: StagingStore & { dirs: typeof base.dirs; moves: [string, string][] } = {
    ...base,
    moves: [],
    stagingDir: (name) => `${root}packs/.staging/${name}`,
    async writeFile(dir, rel, bytes) {
      count(bytes.length);
      await base.writeFile(dir, rel, bytes);
    },
    async fileSize(dir, rel) {
      return base.dirs.get(dir)?.get(rel)?.length ?? null;
    },
    async appendFile(dir, rel, bytes) {
      count(bytes.length);
      if (!base.dirs.has(dir)) base.dirs.set(dir, new Map());
      const d = base.dirs.get(dir)!;
      const old = d.get(rel) ?? new Uint8Array();
      const next = new Uint8Array(old.length + bytes.length);
      next.set(old);
      next.set(bytes, old.length);
      d.set(rel, next);
    },
    async removeFile(dir, rel) {
      base.dirs.get(dir)?.delete(rel);
    },
    async dirExists(dir) {
      return base.dirs.has(dir);
    },
    async moveDir(from, to) {
      if (base.dirs.has(to)) throw new Error(`exists: ${to}`);
      const d = base.dirs.get(from);
      if (!d) throw new Error(`no directory ${from}`);
      base.dirs.delete(from);
      base.dirs.set(to, d);
      store.moves.push([from, to]);
    },
    async freeBytes() {
      return opts.freeBytes ?? null;
    },
    async stagingNames() {
      const prefix = `${root}packs/.staging/`;
      return [...base.dirs.keys()]
        .filter((d) => d.startsWith(prefix))
        .map((d) => d.slice(prefix.length));
    },
  };
  return store;
}

/** A fake delivery backend serving built packs over Range requests (T070). It counts every byte
 * it serves, per path, and can drop the connection after a byte budget or serve tampered bytes. */
export function fakeRemote(packs: BuiltPack[]) {
  const served: { pack: string; path: string; start: number; bytes: number }[] = [];
  const signed: { pack: string; paths: string[] }[] = [];
  const tampered = new Map<string, Uint8Array>();
  const state = { budget: Number.POSITIVE_INFINITY, offline: false };
  const find = (pack: string) => packs.find((p) => `${p.packId}@${p.packVersion}` === pack);
  const remote: PackRemote = {
    async signUrls(target, paths) {
      if (state.offline) throw new Error('offline');
      const pack = `${target.packId}@${target.packVersion}`;
      if (!find(pack)) throw new Error('NOT_FOUND');
      signed.push({ pack, paths: [...paths] });
      return Object.fromEntries(paths.map((p) => [p, `mem://remote/${pack}/${p}`]));
    },
    async fetchRange(url, start, end) {
      if (state.offline) throw new Error('offline');
      const m = /^mem:\/\/remote\/([^/]+)\/(.+)$/.exec(url)!;
      const pack = m[1]!;
      const path = m[2]!;
      const file = tampered.get(`${pack}/${path}`) ?? find(pack)?.files.get(path);
      if (!file) return { status: 404 };
      if (start >= file.length) return { status: 416 };
      const slice = file.slice(start, Math.min(end + 1, file.length));
      if (state.budget <= 0) throw new Error('connection lost');
      state.budget -= slice.length;
      served.push({ pack, path, start, bytes: slice.length });
      return { status: 206, bytes: slice, total: file.length };
    },
  };
  return { remote, served, signed, tampered, state };
}

/** What iOS does to an app's data when the app is updated: every directory keeps its place under
 * the documents folder, but the folder itself gets a new absolute path (`to`). */
export function moveDocumentsFolder(
  from: { documentsUri(): string; dirs: Map<string, Map<string, Uint8Array>> },
  to: { documentsUri(): string; dirs: Map<string, Map<string, Uint8Array>> },
): void {
  const a = from.documentsUri();
  for (const [dir, files] of from.dirs) {
    if (dir.startsWith(a)) to.dirs.set(to.documentsUri() + dir.slice(a.length), files);
  }
  from.dirs.clear();
}
