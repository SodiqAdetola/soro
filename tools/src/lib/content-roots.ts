// Where the private content is (contracts/tools-cli.md "Private content"; T157, T261). The courses
// root and drafts root are in paths.ts; this adds the spine. The real spine lives in the private
// content repository, beside `courses/`; fixture courses always use the fixture spine.
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Context, Values } from './command.ts';
import { coursesRoot, isInside } from './paths.ts';

export { coursesRoot } from './paths.ts';

export type SpineFile =
  { ok: true; file: string } | { ok: false; code: 'SPINE_NOT_FOUND'; message: string };

/** The fixture spine, used by every course under `content/fixtures/`. */
export const fixtureSpineFile = (ctx: Context) =>
  path.join(path.resolve(ctx.repoRoot), 'content/fixtures/spine/spine.json');

/** The spine file: `--spine`, else `SORO_SPINE_FILE`, else `../spine/spine.json` beside the courses
 * root (`--courses` / `SORO_COURSES_ROOT`). A course under `content/fixtures/` always uses the
 * fixture spine. A spine that is not found is an error, never a skipped check. */
export function spineFile(values: Values, ctx: Context, courseDir?: string): SpineFile {
  const fixtures = path.join(path.resolve(ctx.repoRoot), 'content', 'fixtures');
  let file: string | undefined;
  if (courseDir && isInside(path.resolve(courseDir), fixtures)) file = fixtureSpineFile(ctx);
  else if (typeof values.spine === 'string') file = path.resolve(values.spine);
  else if (ctx.env.SORO_SPINE_FILE) file = path.resolve(ctx.env.SORO_SPINE_FILE);
  else {
    const courses = coursesRoot(values, ctx);
    if (courses) file = path.resolve(courses, '..', 'spine', 'spine.json');
  }
  if (!file || !existsSync(file)) {
    return {
      ok: false,
      code: 'SPINE_NOT_FOUND',
      message: file
        ? `no spine at ${file}`
        : 'give --spine, SORO_SPINE_FILE or a courses root (the spine lives in soro-content)',
    };
  }
  return { ok: true, file };
}
