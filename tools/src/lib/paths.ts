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

/** Finds a course by ID under `<content>/courses/` or `<content>/fixtures/`. */
export function findCourseDir(root: string, courseId: string): string | undefined {
  return ['courses', 'fixtures']
    .map((d) => path.join(root, d, courseId))
    .find((d) => existsSync(path.join(d, 'course.json')));
}

export function readRouting(ctx: Context): { speech?: Record<string, unknown> } {
  const file = path.join(ctx.repoRoot, 'ai/config/routing.json');
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as { speech?: Record<string, unknown> })
    : {};
}
