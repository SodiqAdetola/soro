// T303: `soro course init <courseId>` writes the seed course.json for a course whose plan is
// approved: its ID, target and base languages, first version and spine, and no sections. It adds
// no content and no approval, never overwrites a course, and never writes inside this repository.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CoursePlan } from '@soro/content-schema';
import { courseInitCommand } from '../src/commands/course-init.ts';
import { designCommands } from '../src/commands/design.ts';
import type { Command, Context } from '../src/lib/command.ts';
import { findCourseDir } from '../src/lib/paths.ts';
import { tempRepo } from './helpers/ai.ts';
import { planFixture, planSpine } from './helpers/design.ts';

const COURSE = 'yo-from-en-test';
const design = designCommands(() => new Date('2026-12-27T12:00:00Z'));
const cmd = (name: string) => design.find((c) => c.name === name) as Command;
const read = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

function setup() {
  const repo = tempRepo();
  const priv = mkdtempSync(path.join(tmpdir(), 'soro-content-'));
  const courses = path.join(priv, 'content/courses');
  const spineFile = path.join(priv, 'content/spine/spine.json');
  const planFile = path.join(courses, COURSE, 'plan.json');
  mkdirSync(path.dirname(spineFile), { recursive: true });
  mkdirSync(path.dirname(planFile), { recursive: true });
  writeFileSync(spineFile, JSON.stringify(planSpine('yo'), null, 2));
  writeFileSync(planFile, JSON.stringify(planFixture('yo'), null, 2));
  const ctx: Context = { repoRoot: repo, env: { SORO_COURSES_ROOT: courses }, homeDir: priv };
  const init = (values: Record<string, string | boolean> = {}, courseId = COURSE) =>
    courseInitCommand.run({ courseId, ...values }, ctx);
  /** Approves the spine and the first plan section as they stand, as the maintainer would. */
  const approve = async () => {
    const run = (name: string, values: Record<string, string | boolean>) =>
      cmd(name).run(values, ctx);
    const spine = read<{ sections: { spineSectionId: string }[] }>(spineFile);
    for (const s of spine.sections) {
      expect((await run('spine approve', { section: s.spineSectionId, by: 'rev-yo-01' })).ok).toBe(
        true,
      );
    }
    expect((await run('spine approve', { settings: true, by: 'rev-yo-01' })).ok).toBe(true);
    expect((await run('plan approve', { course: COURSE, section: 's1', by: 'rev-yo-01' })).ok).toBe(
      true,
    );
  };
  const courseFile = path.join(courses, COURSE, 'course.json');
  return { repo, courses, spineFile, planFile, courseFile, ctx, init, approve };
}

describe('soro course init', () => {
  it('writes the seed course.json from an approved plan, adding nothing else', async () => {
    const s = setup();
    await s.approve();
    const plan = readFileSync(s.planFile, 'utf8');
    const spine = readFileSync(s.spineFile, 'utf8');

    const r = await s.init();
    expect(r).toMatchObject({ ok: true, errors: [] });
    expect(read(s.courseFile)).toEqual({
      courseId: COURSE,
      targetLanguage: 'yo',
      baseLanguage: 'en',
      version: '0.1.0',
      spineId: read<CoursePlan>(s.planFile).spineId,
      sections: [],
    });
    // Two-space JSON with a final newline, as the other commands write.
    expect(readFileSync(s.courseFile, 'utf8').endsWith('\n  "sections": []\n}\n')).toBe(true);
    // No content, no approval: the plan and spine are byte for byte as they were.
    expect(readFileSync(s.planFile, 'utf8')).toBe(plan);
    expect(readFileSync(s.spineFile, 'utf8')).toBe(spine);
    expect(readdirSync(path.dirname(s.courseFile)).sort()).toEqual(['course.json', 'plan.json']);
    // The other commands now find the course.
    expect(findCourseDir(path.join(s.repo, 'content'), COURSE, s.courses)).toBe(
      path.dirname(s.courseFile),
    );
  });

  it('refuses a plan with no section approved as it stands, writing nothing', async () => {
    const s = setup();
    const r = await s.init();
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.code)).toContain('PLAN_NOT_APPROVED');
    expect(readdirSync(path.dirname(s.courseFile))).toEqual(['plan.json']);
  });

  it('never overwrites an existing course', async () => {
    const s = setup();
    await s.approve();
    writeFileSync(s.courseFile, '{"courseId":"kept"}\n');
    const r = await s.init();
    expect(r.errors.map((e) => e.code)).toEqual(['COURSE_EXISTS']);
    expect(readFileSync(s.courseFile, 'utf8')).toBe('{"courseId":"kept"}\n');
  });

  it('refuses a course with no plan', async () => {
    const s = setup();
    const r = await s.init({}, 'xx-from-en');
    expect(r.errors.map((e) => e.code)).toEqual(['PLAN_NOT_FOUND']);
  });

  it('takes the languages from --target and --base, and refuses a language with no bundle', async () => {
    const s = setup();
    await s.approve();
    const unknown = await s.init({ target: 'qq', base: 'en' });
    expect(unknown.errors.map((e) => e.code)).toEqual(['LANGUAGE_UNKNOWN']);
    expect(readdirSync(path.dirname(s.courseFile))).toEqual(['plan.json']);

    expect((await s.init({ target: 'en', base: 'yo' })).ok).toBe(true);
    expect(read(s.courseFile)).toMatchObject({ targetLanguage: 'en', baseLanguage: 'yo' });
  });

  it('needs --target and --base when the course ID does not name its languages', async () => {
    const s = setup();
    const plan = read<CoursePlan>(s.planFile);
    const dir = path.join(s.courses, 'starter');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ ...plan, courseId: 'starter' }));
    const r = await s.init({}, 'starter');
    expect(r.errors.map((e) => e.code)).toEqual(['LANGUAGE_REQUIRED']);
  });

  it('refuses a plan whose courseId is not this course', async () => {
    const s = setup();
    await s.approve();
    const dir = path.join(s.courses, 'yo-from-en-other');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'plan.json'), readFileSync(s.planFile));
    const r = await s.init({}, 'yo-from-en-other');
    expect(r.errors.map((e) => e.code)).toEqual(['PLAN_COURSE_MISMATCH']);
  });

  it('refuses to write inside the public repository', async () => {
    const s = setup();
    await s.approve();
    const inside = path.join(s.repo, 'content/courses');
    mkdirSync(path.join(inside, COURSE), { recursive: true });
    writeFileSync(path.join(inside, COURSE, 'plan.json'), readFileSync(s.planFile));
    const r = await s.init({ courses: inside, spine: s.spineFile });
    expect(r.errors.map((e) => e.code)).toEqual(['PUBLIC_REPOSITORY']);
  });
});
