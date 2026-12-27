// `soro course init <courseId> [--target <code>] [--base <code>]` (T303; contracts/tools-cli.md;
// FR-087). Writes the seed `course.json` for a course whose plan is approved, so the commands that
// find a course by its course.json (`draft`, `course generate`, `status`, the review console) can
// work on it before anything is generated. The seed holds the course ID, target and base
// languages, the first version and the plan's spine, and no sections: `soro course generate` adds
// those from the approved plan once there are approved items and sentences.
//
// It adds no content and no approval, never overwrites an existing course.json, and refuses to
// write inside this public repository. The languages come from the course ID
// (`<target>-from-<base>`, as `yo-from-en`), or from --target and --base, and each must have a
// language bundle. No AI and no network.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  checkPlan,
  coursePlanSchema,
  isSectionApproved,
  spineSchema,
  type CoursePlan,
  type Spine,
} from '@soro/content-schema';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import { loadBundle } from '../lib/bundle.ts';
import { spineFile } from '../lib/content-roots.ts';
import { contentRoot, coursesRoot, isPublicLocation } from '../lib/paths.ts';

/** A new course's first version; releases move it on. */
export const FIRST_COURSE_VERSION = '0.1.0';

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

/** The directory holding the course's plan: in the private courses root first, then under
 * `<content>/courses/` and `<content>/fixtures/`, as `findCourseDir` looks for a course. */
function planDir(content: string, courseId: string, courses?: string): string | undefined {
  return [
    ...(courses ? [path.join(courses, courseId)] : []),
    ...['courses', 'fixtures'].map((d) => path.join(content, d, courseId)),
  ].find((d) => existsSync(path.join(d, 'plan.json')));
}

/** The target and base languages a course ID names (`<target>-from-<base>[-<suffix>]`): the base
 * is the longest leading part of what follows `-from-` that has a bundle, else its first subtag. */
function languagesFromId(
  courseId: string,
  hasBundle: (code: string) => boolean,
): { target: string; base: string } | undefined {
  const at = courseId.indexOf('-from-');
  if (at <= 0) return undefined;
  const target = courseId.slice(0, at);
  const parts = courseId.slice(at + '-from-'.length).split('-');
  if (!parts[0]) return undefined;
  for (let n = parts.length; n > 1; n--) {
    const code = parts.slice(0, n).join('-');
    if (hasBundle(code)) return { target, base: code };
  }
  return { target, base: parts[0] };
}

/** True when the spine settings and at least one plan section (with its spine section) are
 * approved as they stand: drafting needs an approved section (`soro draft`). */
function hasApprovedSection(plan: CoursePlan, spine: Spine): boolean {
  if (!isSectionApproved(spine.settings)) return false;
  return plan.sections.some((section) => {
    const spineSection = spine.sections.find((s) => s.spineSectionId === section.spineSectionId);
    return (
      !!spineSection && isSectionApproved(spineSection) && isSectionApproved(section, spineSection)
    );
  });
}

export const courseInitCommand: Command = {
  name: 'course init',
  summary:
    'Write the seed course.json for a course with an approved plan (no content, no approvals).',
  usage:
    'soro course init <courseId> [--target <code>] [--base <code>] [--spine <file>] [--courses <dir>] [--content <dir>]',
  positionals: ['courseId'],
  options: {
    target: { type: 'string' },
    base: { type: 'string' },
    spine: { type: 'string' },
    courses: { type: 'string' },
    content: { type: 'string' },
  },
  async run(values, ctx): Promise<Outcome> {
    const courseId = values.courseId;
    if (typeof courseId !== 'string')
      throw new UsageError('give the course ID: soro course init <courseId>');
    if (!ID.test(courseId)) return failed('COURSE_ID_INVALID', courseId);
    const content = contentRoot(values, ctx);
    const dir = planDir(content, courseId, coursesRoot(values, ctx));
    if (!dir) return failed('PLAN_NOT_FOUND', `no plan.json for ${courseId}`);
    if (isPublicLocation(dir, ctx)) {
      return failed('PUBLIC_REPOSITORY', `${dir} is inside this public repository`);
    }
    const courseFile = path.join(dir, 'course.json');
    if (existsSync(courseFile)) return failed('COURSE_EXISTS', `${courseFile} already exists`);

    const plan = coursePlanSchema.safeParse(readJson(path.join(dir, 'plan.json')));
    if (!plan.success) return failed('PLAN_SCHEMA', plan.error.issues[0]?.message ?? 'invalid');
    if (plan.data.courseId !== courseId) {
      return failed('PLAN_COURSE_MISMATCH', `the plan is for ${plan.data.courseId}`);
    }

    const hasBundle = (code: string) => loadBundle(content, code, { requireProfile: true }).ok;
    const fromId = languagesFromId(courseId, hasBundle);
    const target = typeof values.target === 'string' ? values.target : fromId?.target;
    const base = typeof values.base === 'string' ? values.base : fromId?.base;
    if (!target || !base) {
      return failed(
        'LANGUAGE_REQUIRED',
        'the course ID does not name its languages (<target>-from-<base>): give --target and --base',
      );
    }
    for (const code of [target, base]) {
      if (!hasBundle(code)) return failed('LANGUAGE_UNKNOWN', `no language bundle for ${code}`);
    }

    const found = spineFile(values, ctx, dir);
    if (!found.ok) return failed(found.code, found.message);
    const spine = spineSchema.safeParse(readJson(found.file));
    if (!spine.success) return failed('SPINE_SCHEMA', spine.error.issues[0]?.message ?? 'invalid');
    if (plan.data.spineId !== spine.data.spineId) {
      return failed('PLAN_SPINE_MISMATCH', `the plan follows ${plan.data.spineId}`);
    }
    const issues = checkPlan(plan.data, spine.data).map((v) => ({
      code: v.code,
      ...(v.sectionId ? { sectionId: v.sectionId } : {}),
      ...(v.unitId ? { unitId: v.unitId } : {}),
    }));
    if (issues.length) return { ok: false, errors: issues, warnings: [] };
    if (!hasApprovedSection(plan.data, spine.data)) {
      return failed(
        'PLAN_NOT_APPROVED',
        'no plan section is approved as it stands with its spine section and the spine settings',
      );
    }

    const course = {
      courseId,
      targetLanguage: target,
      baseLanguage: base,
      version: FIRST_COURSE_VERSION,
      spineId: plan.data.spineId,
      sections: [],
    };
    writeFileSync(courseFile, JSON.stringify(course, null, 2) + '\n');
    return { ok: true, data: { file: courseFile }, errors: [], warnings: [] };
  },
};
