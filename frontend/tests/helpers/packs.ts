// Builds signed lesson packs in memory from a real dev fixture course (content/fixtures/), with
// both profiles and the course outline in course-config.json, the way `soro pack build` does.
// Also an in-memory PackStore. Keys are generated per test run.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  generateSecretKey,
  publicKeyFor,
  signManifest,
  type ContentItem,
  type Course,
  type Exercise,
  type Lesson,
  type TrustedKey,
} from '@soro/content-schema';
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
};

export function readFixture(courseId = 'yo-from-en-dev'): Fixture {
  const dir = `content/fixtures/${courseId}`;
  return {
    dir,
    course: json(`${dir}/course.json`) as Course,
    lessons: json(`${dir}/lessons.json`) as Lesson[],
    exercises: json(`${dir}/exercises.json`) as Exercise[],
    items: json(`${dir}/items.json`) as ContentItem[],
  };
}

export const profileJson = (code: string) =>
  json(`content/profiles/${code}.json`) as { version: string };

export function testKey(keyId = 'test-key') {
  const secretKey = generateSecretKey();
  const trusted: TrustedKey = { keyId, publicKey: publicKeyFor(secretKey) };
  return { keyId, secretKey, trusted };
}

export type BuiltPack = { packId: string; packVersion: number; files: Map<string, Uint8Array> };

export function buildLessonPack(
  fx: Fixture,
  lessonId: string,
  key: { keyId: string; secretKey: string },
  opts: { packVersion?: number; courseVersion?: string } = {},
): BuiltPack {
  const lesson = fx.lessons.find((l) => l.lessonId === lessonId)!;
  const ids = new Set(lesson.exerciseIds);
  for (const e of fx.exercises)
    if (ids.has(e.exerciseId) && e.replacementExerciseId) ids.add(e.replacementExerciseId);
  const exercises = fx.exercises.filter((e) => ids.has(e.exerciseId));
  const used = new Set(exercises.flatMap((e) => e.dependsOnItemIds));
  const items = fx.items.filter((i) => used.has(i.itemId));
  const { course } = fx;
  const packId = `${course.courseId}.${lesson.unitId}.${lesson.lessonId}`;
  const files = new Map<string, Uint8Array>([
    ['lesson.json', utf8(JSON.stringify({ lesson, exercises, items }))],
    [
      'course-config.json',
      utf8(
        JSON.stringify({
          courseId: course.courseId,
          language: { profile: profileJson(course.targetLanguage), speech: { source: 'none' } },
          baseLanguage: { profile: profileJson(course.baseLanguage) },
          outline: { courseVersion: opts.courseVersion ?? course.version, units: course.units },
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
    items: items.map((i) => ({
      itemId: i.itemId,
      version: i.version,
      status: 'approved',
      origin: i.provenance.origin,
    })),
  };
  files.set('manifest.json', utf8(JSON.stringify(manifest)));
  files.set('manifest.sig', utf8(signManifest(manifest, key.secretKey)));
  return { packId, packVersion: manifest.packVersion, files };
}

/** A PackStore over a Map, rooted at `mem://packs/`. */
export function memoryStore(): PackStore & { dirs: Map<string, Map<string, Uint8Array>> } {
  const dirs = new Map<string, Map<string, Uint8Array>>();
  return {
    dirs,
    packDir: (name) => `mem://packs/${name}`,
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
