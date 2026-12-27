// `soro spine check|approve` and `soro plan check|approve` (T264; contracts/tools-cli.md; data-model.md
// "Spine", "CoursePlan", "DesignApproval"; FR-086, FR-087). The spine and plans live in the private
// content repository. Only `approve` adds an approval, to one section (or the spine settings), and
// only after the file passes its check. `--by` is a pseudonymous ID.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  checkPlan,
  checkSpine,
  coursePlanSchema,
  designHash,
  isSectionApproved,
  properNamesOf,
  pseudonymousIdSchema,
  spineSchema,
  type CoursePlan,
  type DesignApproval,
  type Spine,
} from '@soro/content-schema';
import {
  failed,
  UsageError,
  type Command,
  type Context,
  type Outcome,
  type Values,
} from '../lib/command.ts';
import { loadBundle } from '../lib/bundle.ts';
import { spineFile } from '../lib/content-roots.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot, coursesRoot, isPublicLocation } from '../lib/paths.ts';

type Loaded<T> = { ok: true; value: T; file: string } | { ok: false; outcome: Outcome };

const schemaIssues = (
  code: string,
  error: { issues: { path: PropertyKey[]; message: string }[] },
): Issue[] =>
  error.issues.map((i) => ({ code, path: i.path.map(String).join('.'), message: i.message }));

/** The names of every language with a bundle: each bundle's code (when longer than a bare subtag)
 * and its name in each bundle language, from data (Principle I). */
export function bundleLanguageNames(root: string): string[] {
  const dir = path.join(root, 'languages');
  if (!existsSync(dir)) return [];
  const codes = readdirSync(dir).filter((c) => existsSync(path.join(dir, c, 'profile.json')));
  const names = new Set<string>();
  for (const code of codes) {
    if (code.length > 3) names.add(code);
    // Its name in every bundle language (so in the base languages too), from Intl's data.
    for (const locale of codes) {
      try {
        const name = new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(
          code,
        );
        if (name && name !== code) names.add(name);
      } catch {
        // Not a code Intl knows (e.g. a synthetic language): the code itself is enough.
      }
    }
  }
  return [...names];
}

function loadSpine(values: Values, ctx: Context, courseDir?: string): Loaded<Spine> {
  const found = spineFile(values, ctx, courseDir);
  if (!found.ok) return { ok: false, outcome: failed(found.code, found.message) };
  const parsed = spineSchema.safeParse(JSON.parse(readFileSync(found.file, 'utf8')));
  if (!parsed.success) {
    return {
      ok: false,
      outcome: { ok: false, errors: schemaIssues('SPINE_SCHEMA', parsed.error), warnings: [] },
    };
  }
  return { ok: true, value: parsed.data, file: found.file };
}

function spineErrors(spine: Spine, values: Values, ctx: Context): Issue[] {
  let previous: Spine | undefined;
  if (typeof values.previous === 'string')
    previous = spineSchema.parse(JSON.parse(readFileSync(values.previous, 'utf8')));
  return checkSpine(spine, {
    languageNames: bundleLanguageNames(contentRoot(values, ctx)),
    previous,
  }).map((v) => ({
    code: v.code,
    ...(v.spineSectionId ? { sectionId: v.spineSectionId } : {}),
    ...(v.spineUnitId ? { unitId: v.spineUnitId } : {}),
    ...(v.field ? { path: v.field } : {}),
    ...(v.cefrLevel ? { message: v.cefrLevel } : {}),
  }));
}

/** A course's plan: `<courses root>/<id>/plan.json`, else `<content>/fixtures/<id>/plan.json`. */
function planFile(values: Values, ctx: Context, courseId: string): string | undefined {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(courseId)) return undefined;
  const courses = coursesRoot(values, ctx);
  return [
    ...(courses ? [path.join(courses, courseId, 'plan.json')] : []),
    path.join(contentRoot(values, ctx), 'fixtures', courseId, 'plan.json'),
  ].find((f) => existsSync(f));
}

function loadPlan(values: Values, ctx: Context): Loaded<CoursePlan> {
  if (typeof values.course !== 'string') throw new UsageError('--course is required');
  const file = planFile(values, ctx, values.course);
  if (!file)
    return { ok: false, outcome: failed('PLAN_NOT_FOUND', `no plan.json for ${values.course}`) };
  const parsed = coursePlanSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) {
    return {
      ok: false,
      outcome: { ok: false, errors: schemaIssues('PLAN_SCHEMA', parsed.error), warnings: [] },
    };
  }
  return { ok: true, value: parsed.data, file };
}

const planIssues = (plan: CoursePlan, spine: Spine, forApproval?: string): Issue[] =>
  checkPlan(plan, spine, forApproval ? { forApproval } : {}).map((v) => ({
    code: v.code,
    ...(v.sectionId ? { sectionId: v.sectionId } : {}),
    ...(v.unitId ? { unitId: v.unitId } : {}),
    ...(v.learningItemId ? { learningItemId: v.learningItemId } : {}),
  }));

/** The plan's personal names that are not the language's characters (the target profile's
 * properNames; decided 2026-12-27): names come only from the characters list, and a name is
 * added only with a new character. */
function nameIssues(plan: CoursePlan, planPath: string, values: Values, ctx: Context): Issue[] {
  const names = plan.personalNames?.names ?? [];
  if (!names.length) return [];
  const courseFile = path.join(path.dirname(planPath), 'course.json');
  const language = existsSync(courseFile)
    ? (JSON.parse(readFileSync(courseFile, 'utf8')) as { targetLanguage?: string }).targetLanguage
    : undefined;
  if (!language) return [{ code: 'COURSE_LANGUAGE_UNKNOWN', message: courseFile }];
  const bundle = loadBundle(contentRoot(values, ctx), language);
  const characters = new Set(
    properNamesOf(bundle.ok ? bundle.value.profile : undefined).map((n) => n.display),
  );
  return names
    .filter((n) => !characters.has(n.normalize('NFC')))
    .map((n) => ({ code: 'NAME_NOT_A_CHARACTER', message: n }));
}

const result = (errors: Issue[], data?: unknown): Outcome => ({
  ok: errors.length === 0,
  ...(data !== undefined ? { data } : {}),
  errors,
  warnings: [],
});

function approver(values: Values): string | Outcome {
  if (typeof values.by !== 'string') throw new UsageError('--by <pseudonymous id> is required');
  if (!pseudonymousIdSchema.safeParse(values.by).success) {
    return failed('APPROVER_INVALID', '--by must be a pseudonymous ID such as rev-yo-01');
  }
  return values.by;
}

/** Writes JSON in the repository's style: two-space indent and a final newline. */
const writeJson = (file: string, value: unknown) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

export function designCommands(now: () => Date = () => new Date()): Command[] {
  const approval = (part: object, by: string, spineSection?: object): DesignApproval => ({
    contentHash: designHash(part),
    ...(spineSection ? { spineSectionHash: designHash(spineSection) } : {}),
    approvedBy: by,
    approvedAt: now().toISOString(),
  });

  const spineCheck: Command = {
    name: 'spine check',
    summary: 'Check the curriculum spine (checkSpine), including SPINE_NAMES_LANGUAGE.',
    usage: 'soro spine check [--spine <file>] [--previous <released spine>] [--courses <dir>]',
    options: {
      spine: { type: 'string' },
      previous: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      const spine = loadSpine(values, ctx);
      if (!spine.ok) return spine.outcome;
      return result(spineErrors(spine.value, values, ctx), { file: spine.file });
    },
  };

  const spineApprove: Command = {
    name: 'spine approve',
    summary: 'Approve one spine section, or the spine settings, as they stand (maintainer only).',
    usage:
      'soro spine approve (--section <spineSectionId> | --settings) --by <id> [--spine <file>]',
    options: {
      section: { type: 'string' },
      settings: { type: 'boolean' },
      by: { type: 'string' },
      spine: { type: 'string' },
      previous: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      const hasSection = typeof values.section === 'string';
      if (hasSection === (values.settings === true)) {
        throw new UsageError('give exactly one of --section <id> and --settings');
      }
      const by = approver(values);
      if (typeof by !== 'string') return by;
      const spine = loadSpine(values, ctx);
      if (!spine.ok) return spine.outcome;
      if (isPublicLocation(path.dirname(spine.file), ctx)) {
        return failed('PUBLIC_REPOSITORY', `${spine.file} is inside this public repository`);
      }
      const errors = spineErrors(spine.value, values, ctx);
      if (errors.length) return result(errors);
      const s = spine.value;
      if (hasSection) {
        const section = s.sections.find((x) => x.spineSectionId === values.section);
        if (!section)
          return failed('SECTION_UNKNOWN', `no spine section ${String(values.section)}`);
        if (!isSectionApproved(section)) section.approvals.push(approval(section, by));
      } else if (!isSectionApproved(s.settings)) {
        s.settings.approvals.push(approval(s.settings, by));
      }
      writeJson(spine.file, s);
      return result([], { file: spine.file });
    },
  };

  const planCheck: Command = {
    name: 'plan check',
    summary: 'Check a course plan against the spine (checkPlan).',
    usage: 'soro plan check --course <id> [--spine <file>] [--courses <dir>]',
    options: {
      course: { type: 'string' },
      spine: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      const plan = loadPlan(values, ctx);
      if (!plan.ok) return plan.outcome;
      const spine = loadSpine(values, ctx, path.dirname(plan.file));
      if (!spine.ok) return spine.outcome;
      return result(
        [...planIssues(plan.value, spine.value), ...nameIssues(plan.value, plan.file, values, ctx)],
        { file: plan.file, spine: spine.file },
      );
    },
  };

  const planApprove: Command = {
    name: 'plan approve',
    summary:
      'Approve one plan section as it stands, bound to its approved spine section, or the personal names list (maintainer only).',
    usage:
      'soro plan approve --course <id> (--section <sectionId> | --names) --by <id> [--spine <file>] [--courses <dir>]',
    options: {
      course: { type: 'string' },
      section: { type: 'string' },
      names: { type: 'boolean' },
      by: { type: 'string' },
      spine: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      if ((typeof values.section === 'string') === (values.names === true)) {
        throw new UsageError('give exactly one of --section or --names');
      }
      const by = approver(values);
      if (typeof by !== 'string') return by;
      const plan = loadPlan(values, ctx);
      if (!plan.ok) return plan.outcome;
      if (isPublicLocation(path.dirname(plan.file), ctx)) {
        return failed('PUBLIC_REPOSITORY', `${plan.file} is inside this public repository`);
      }
      const spine = loadSpine(values, ctx, path.dirname(plan.file));
      if (!spine.ok) return spine.outcome;
      // --names (spec 002 T083; FR-030): the personal names list, approved as it stands, only
      // when the whole plan passes its check.
      if (values.names === true) {
        const names = plan.value.personalNames;
        if (!names) return failed('NAMES_NOT_FOUND', 'the plan has no personalNames list');
        const errors = [
          ...planIssues(plan.value, spine.value),
          ...nameIssues(plan.value, plan.file, values, ctx),
        ];
        if (errors.length) return result(errors);
        if (!isSectionApproved(names)) {
          names.approvals = [...(names.approvals ?? []), approval(names, by)];
        }
        writeJson(plan.file, plan.value);
        return result([], { file: plan.file });
      }
      const sectionId = String(values.section);
      const errors = planIssues(plan.value, spine.value, sectionId);
      const section = plan.value.sections.find((s) => s.sectionId === sectionId);
      const spineSection = spine.value.sections.find(
        (s) => s.spineSectionId === section?.spineSectionId,
      );
      if (section && (!spineSection || !isSectionApproved(spineSection))) {
        errors.push({
          code: 'SPINE_NOT_APPROVED',
          sectionId: section.spineSectionId,
          message: 'spine section',
        });
      }
      if (!isSectionApproved(spine.value.settings)) {
        errors.push({ code: 'SPINE_NOT_APPROVED', message: 'spine settings' });
      }
      if (errors.length || !section || !spineSection) return result(errors);
      if (!isSectionApproved(section, spineSection))
        section.approvals.push(approval(section, by, spineSection));
      writeJson(plan.file, plan.value);
      return result([], { file: plan.file });
    },
  };

  return [spineCheck, spineApprove, planCheck, planApprove];
}
