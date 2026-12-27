// T157: approved course content lives in a separate private repository. This public repository
// keeps bundles, policy, keys, drafts and dev fixtures; the tools find courses through a courses
// root given as a parameter (`--courses` or SORO_COURSES_ROOT), and CI checks the private
// courses out only when it has the read-only deploy key (never on pull requests from forks).
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { packBuildCommand } from '../src/commands/pack-build.ts';
import { coursesRoot, draftsRoot, findCourseDir } from '../src/lib/paths.ts';
import { repoRoot } from './helpers/bundle.ts';
import { captureIo } from './helpers/fake-backend.ts';

const content = path.join(repoRoot, 'content');

describe('the courses root', () => {
  it('comes from --courses, else SORO_COURSES_ROOT', () => {
    const ctx = { repoRoot, env: { SORO_COURSES_ROOT: '/a' }, homeDir: '/h' };
    expect(coursesRoot({ courses: '/b' }, ctx)).toBe('/b');
    expect(coursesRoot({}, ctx)).toBe('/a');
    expect(coursesRoot({}, { ...ctx, env: {} })).toBeUndefined();
  });

  it('is searched before the public content root', () => {
    const courses = mkdtempSync(path.join(tmpdir(), 'soro-courses-'));
    cpSync(
      path.join(content, 'fixtures/zz-synthetic-dev'),
      path.join(courses, 'zz-synthetic-dev'),
      {
        recursive: true,
      },
    );
    expect(findCourseDir(content, 'zz-synthetic-dev', courses)).toBe(
      path.join(courses, 'zz-synthetic-dev'),
    );
    expect(findCourseDir(content, 'zz-synthetic-dev')).toBe(
      path.join(content, 'fixtures/zz-synthetic-dev'),
    );
    expect(findCourseDir(content, '../fixtures/zz-synthetic-dev', courses)).toBeUndefined();
  });

  it('pack build reads a course from the private courses root', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'soro-private-'));
    const courses = path.join(tmp, 'courses');
    cpSync(
      path.join(content, 'fixtures/zz-synthetic-dev'),
      path.join(courses, 'zz-synthetic-dev'),
      {
        recursive: true,
      },
    );
    // The private spine sits beside the courses root (T263).
    cpSync(path.join(content, 'fixtures/spine'), path.join(tmp, 'spine'), { recursive: true });
    const ctx = { repoRoot, env: { SORO_DEV_KEY_FILE: path.join(tmp, 'key.json') }, homeDir: tmp };
    const cap = captureIo();
    const code = await main(
      [
        'pack',
        'build',
        '--course',
        'zz-synthetic-dev',
        '--courses',
        courses,
        '--out',
        path.join(tmp, 'out'),
        '--json',
      ],
      ctx,
      cap.io,
      [packBuildCommand],
    );
    expect(cap.last().errors).toEqual([]);
    expect(code).toBe(0);
    expect(readdirSync(path.join(tmp, 'out')).length).toBeGreaterThan(1);
  });
});

describe('this public repository', () => {
  it('holds no approved course content', () => {
    const dir = path.join(content, 'courses');
    const courses = existsSync(dir)
      ? readdirSync(dir).filter((d) => existsSync(path.join(dir, d, 'course.json')))
      : [];
    expect(courses, 'approved courses belong in the private content repository (T157)').toEqual([]);
    expect(readFileSync(path.join(repoRoot, '.gitignore'), 'utf8')).toMatch(
      /^content\/courses\/$/m,
    );
  });

  it('CI checks out the private courses only with the deploy key, and skips without it', () => {
    const ci = readFileSync(path.join(repoRoot, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toContain('SORO_CONTENT_DEPLOY_KEY');
    expect(ci).toMatch(/if: \$\{\{[^}]*env\.HAS_CONTENT_KEY == 'true'/);
    expect(ci).toContain('--courses');
  });
});

// T290: drafts are private (contracts/tools-cli.md "Private content").
describe('the drafts root', () => {
  const ctx = (env: Record<string, string> = {}) => ({ repoRoot, env, homeDir: '/h' });
  const outside = mkdtempSync(path.join(tmpdir(), 'soro-drafts-'));

  it('comes from --drafts, else SORO_DRAFTS_ROOT, else ../drafts beside the courses root', () => {
    expect(draftsRoot({ drafts: outside }, ctx())).toEqual({ ok: true, dir: outside });
    expect(draftsRoot({}, ctx({ SORO_DRAFTS_ROOT: outside }))).toEqual({ ok: true, dir: outside });
    const courses = path.join(outside, 'content', 'courses');
    expect(draftsRoot({ courses }, ctx())).toEqual({
      ok: true,
      dir: path.join(outside, 'content', 'drafts'),
    });
  });

  it('is required when nothing names it', () => {
    expect(draftsRoot({}, ctx())).toMatchObject({ ok: false, code: 'DRAFTS_ROOT_REQUIRED' });
  });

  it('refuses this repository, except under content/fixtures/', () => {
    for (const dir of [
      repoRoot,
      path.join(repoRoot, 'content/drafts'),
      path.join(repoRoot, 'content/fixturesX'),
    ]) {
      expect(draftsRoot({ drafts: dir }, ctx())).toMatchObject({
        ok: false,
        code: 'PUBLIC_REPOSITORY',
      });
    }
    const fixtures = path.join(repoRoot, 'content/fixtures/drafts');
    expect(draftsRoot({ drafts: fixtures }, ctx())).toEqual({ ok: true, dir: fixtures });
    // A courses root inside the repository does not make its drafts public.
    expect(draftsRoot({ courses: path.join(repoRoot, 'content/courses') }, ctx())).toMatchObject({
      ok: false,
      code: 'PUBLIC_REPOSITORY',
    });
  });
});
