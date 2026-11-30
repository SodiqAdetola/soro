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
