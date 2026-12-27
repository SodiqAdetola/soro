import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { releaseKeysSchema, type ReleaseKeys } from '@soro/content-schema';
import type { Context, Values } from './command.ts';

/** The content root (T157: approved courses may live in a separate checkout). */
export const contentRoot = (values: Values, ctx: Context) =>
  path.resolve(
    typeof values.content === 'string' ? values.content : path.join(ctx.repoRoot, 'content'),
  );

export const packsOutDir = (values: Values, ctx: Context, env: string) =>
  path.resolve(
    typeof values.out === 'string' ? values.out : path.join(ctx.repoRoot, 'build/packs', env),
  );

export function readReleaseKeys(root: string): ReleaseKeys {
  return releaseKeysSchema.parse(
    JSON.parse(readFileSync(path.join(root, 'keys/release-keys.json'), 'utf8')),
  );
}

/** Where approved courses live (T157): the private content repository's `content/courses/`,
 * given by `--courses <dir>` or `SORO_COURSES_ROOT`. This public repository never holds them;
 * it keeps bundles, policy, keys and dev fixtures. */
export const coursesRoot = (values: Values, ctx: Context): string | undefined => {
  const v = typeof values.courses === 'string' ? values.courses : ctx.env.SORO_COURSES_ROOT;
  return v ? path.resolve(v) : undefined;
};

/** Finds a course by ID: in the private courses root first, then under `<content>/courses/`
 * (a local checkout laid out the same way) and `<content>/fixtures/`. */
export function findCourseDir(
  root: string,
  courseId: string,
  courses?: string,
): string | undefined {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(courseId)) return undefined;
  return [
    ...(courses ? [path.join(courses, courseId)] : []),
    ...['courses', 'fixtures'].map((d) => path.join(root, d, courseId)),
  ].find((d) => existsSync(path.join(d, 'course.json')));
}

export type DraftsRoot =
  | { ok: true; dir: string }
  | { ok: false; code: 'DRAFTS_ROOT_REQUIRED' | 'PUBLIC_REPOSITORY'; message: string };

export const isInside = (dir: string, parent: string) => {
  const rel = path.relative(parent, dir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/** Where drafts go (T290; contracts/tools-cli.md "Private content"): `--drafts <dir>`, else
 * `SORO_DRAFTS_ROOT`, else `../drafts/` beside the courses root. Drafts are private, so any
 * directory inside this public repository is refused, except under `content/fixtures/` (tests
 * and dev fixtures). */
export function draftsRoot(values: Values, ctx: Context): DraftsRoot {
  const given =
    typeof values.drafts === 'string' ? values.drafts : ctx.env.SORO_DRAFTS_ROOT || undefined;
  const courses = coursesRoot(values, ctx);
  const dir = given
    ? path.resolve(given)
    : courses
      ? path.resolve(courses, '..', 'drafts')
      : undefined;
  if (!dir) {
    return {
      ok: false,
      code: 'DRAFTS_ROOT_REQUIRED',
      message: 'give --drafts, SORO_DRAFTS_ROOT or a courses root (drafts live in soro-content)',
    };
  }
  const repo = path.resolve(ctx.repoRoot);
  if (isInside(dir, repo) && !isInside(dir, path.join(repo, 'content', 'fixtures'))) {
    return {
      ok: false,
      code: 'PUBLIC_REPOSITORY',
      message: `${dir} is inside this public repository; drafts are private`,
    };
  }
  return { ok: true, dir };
}

/** Whether `dir` is in this public repository outside `content/fixtures/`, where private content
 * (courses, plans, the spine, drafts) must never be written (T157, T258, T290). */
export const isPublicLocation = (dir: string, ctx: Context): boolean => {
  const repo = path.resolve(ctx.repoRoot);
  const d = path.resolve(dir);
  return isInside(d, repo) && !isInside(d, path.join(repo, 'content', 'fixtures'));
};
