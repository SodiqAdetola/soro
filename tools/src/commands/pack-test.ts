// `soro pack test --course <id> --unit <id>` (spec 002 FR-046; research D21): packs of one finished
// unit, and the units before it, to play on your own phone before the rest of the plan is ready.
//
// It is not a release and cannot become one. `pack build --env prod` still needs every unit of the
// plan, an approved design, spot checks and the release key; these packs are signed with the local
// dev key, which only dev builds of the app trust, so `pack publish` and `content verify` refuse
// them.
//
// The course itself is only read. Everything happens on a temporary copy cut down to those units.
// The section's review and jump-ahead test need every unit of their section, so the copy has its
// own, over the units it holds. Everything else a learner sees is the unit exactly as made and
// checked: its lessons must be up to date, or it is refused.
//
// Pack versions are kept apart from the course's (`~/.soro/test-builds/<course>.json`), because the
// course's say what has been released. They go up when the content changes, so the phone replaces
// the packs of an earlier test build.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Exercise, Lesson } from '@soro/content-schema';
import { assembleJumpAhead, assembleSectionReview, type PlanUnitRef } from '@soro/engine';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import { spineFile } from '../lib/content-roots.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot, coursesRoot, findCourseDir, isPublicLocation } from '../lib/paths.ts';
import { devSigningKey } from '../lib/signing-key.ts';
import { spotCheckRules } from '../lib/spot-check.ts';
import { trustedKeysForEnv, verifyPacks } from './content-verify.ts';
import {
  generateCourse,
  generationSources,
  loadGenerationInput,
  type CourseFilesIn,
} from './course-generate.ts';
import { buildPacks, type BuiltPack } from './pack-build.ts';

type Json = Record<string, unknown>;
const VERSIONS_FILE = 'pack-versions.json';
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const write = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n');

type CourseUnit = Json & { unitId: string; lessons: string[] };
type CourseSection = Json & { sectionId: string; order: number; units: CourseUnit[] };

export type TestCourse = {
  course: Json;
  lessons: Json[];
  exercises: Exercise[];
  unitIds: string[];
};

const ownExercises = (all: readonly Exercise[], lessonIds: readonly string[]) =>
  all.filter((e) => lessonIds.some((l) => e.exerciseId.startsWith(`${l}.`)));

/** The course cut down to a unit and those before it in the plan, with section pools over just
 * those units; or why that unit is not ready to be tried. */
export function testCourse(
  input: CourseFilesIn,
  unitId: string,
): { ok: true; value: TestCourse } | { ok: false; errors: Issue[] } {
  const planSections = [...input.plan.sections]
    .sort((a, b) => a.order - b.order)
    .map((s) => ({ ...s, units: [...s.units].sort((a, b) => a.order - b.order) }));
  const inPlan = planSections.flatMap((s) => s.units.map((u) => u.unitId));
  const last = inPlan.indexOf(unitId);
  if (last < 0) return { ok: false, errors: [{ code: 'UNIT_NOT_IN_PLAN', unitId }] };
  const unitIds = inPlan.slice(0, last + 1);

  const sections = (input.course.sections as CourseSection[] | undefined) ?? [];
  const made = new Map(sections.flatMap((s) => s.units).map((u) => [u.unitId, u]));
  const errors: Issue[] = [];
  for (const id of unitIds) {
    const unit = made.get(id);
    if (!unit?.lessons?.length) {
      errors.push({
        code: 'LESSONS_NOT_MADE',
        unitId: id,
        message: `${id}: make its lessons first`,
      });
      continue;
    }
    // The lessons to be played are the ones its approved content makes today.
    const now = generateCourse({ ...input, onlyUnit: id });
    const wrong = now.errors.filter((e) => e.unitId === id);
    errors.push(...wrong);
    const lessonsOf = (list: readonly Json[]) =>
      unit.lessons.map((l) => list.find((x) => x.lessonId === l));
    const byId = (list: Exercise[]) =>
      [...list].sort((a, b) => (a.exerciseId < b.exerciseId ? -1 : 1));
    if (
      !wrong.length &&
      (!same(lessonsOf(now.lessons), lessonsOf(input.lessons)) ||
        !same(
          byId(ownExercises(now.exercises, unit.lessons)),
          byId(ownExercises(input.exercises, unit.lessons)),
        ))
    ) {
      errors.push({
        code: 'GENERATED_STALE',
        unitId: id,
        message: `${id}: its content has changed, so make its lessons again`,
      });
    }
  }
  if (errors.length) return { ok: false, errors };

  const lessonIds = unitIds.flatMap((id) => made.get(id)!.lessons);
  const lessons = input.lessons.filter((l) => lessonIds.includes(l.lessonId as string));
  const exercises = ownExercises(input.exercises, lessonIds);
  const sources = generationSources(input);
  const poolArgs = {
    learningItems: sources.pool,
    sentences: input.sentences,
    templates: input.templates,
    ...sources,
    profiles: input.profiles,
    audio: input.audio,
  };
  const earlier: PlanUnitRef[] = [];
  const out: Json[] = [];
  const add = (r: ReturnType<typeof assembleSectionReview>): string | undefined => {
    if (!r.ok) {
      errors.push(...r.error.map((e) => ({ ...e })));
      return undefined;
    }
    lessons.push(r.value.lesson as Lesson & Json);
    exercises.push(...r.value.exercises);
    return r.value.lesson.lessonId;
  };
  for (const ps of planSections) {
    const units = ps.units.filter((u) => unitIds.includes(u.unitId));
    if (!units.length) continue;
    const section = sections.find((s) => s.sectionId === ps.sectionId)!;
    const refs = units.map((u) => ({
      unitId: u.unitId,
      targetItems: u.targetItems.map((t) => t.learningItemId),
    }));
    const args = { ...poolArgs, section: { sectionId: ps.sectionId } };
    const { settings } = input.spine;
    const jump = earlier.length
      ? add(
          assembleJumpAhead({
            ...args,
            earlierUnits: [...earlier],
            questions: settings.jumpAhead.questions,
          }),
        )
      : undefined;
    const review = add(
      assembleSectionReview({ ...args, units: refs, questions: settings.sectionReview.questions }),
    );
    const { jumpAheadLessonId: _j, reviewLessonId: _r, ...rest } = section;
    out.push({
      ...rest,
      ...(jump ? { jumpAheadLessonId: jump } : {}),
      reviewLessonId: review,
      units: units.map((u) => made.get(u.unitId)!),
    });
    earlier.push(...refs);
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: { course: { ...input.course, sections: out }, lessons, exercises, unitIds },
  };
}

export const packTestCommand: Command = {
  name: 'pack test',
  summary:
    'Build packs of one finished unit (and those before it) to try on your own phone. Never a release.',
  usage:
    'soro pack test --course <id> --unit <id> --out <dir> [--spine <file>] [--content <dir>] [--courses <dir>]',
  options: {
    course: { type: 'string' },
    unit: { type: 'string' },
    out: { type: 'string' },
    spine: { type: 'string' },
    content: { type: 'string' },
    courses: { type: 'string' },
  },
  async run(values, ctx): Promise<Outcome> {
    const { course: courseId, unit: unitId, out } = values;
    if (typeof courseId !== 'string') throw new UsageError('--course is required');
    if (typeof unitId !== 'string') throw new UsageError('--unit is required');
    if (typeof out !== 'string') throw new UsageError('--out is required');
    const outDir = path.resolve(out);
    if (isPublicLocation(outDir, ctx)) {
      return failed('PUBLIC_REPOSITORY', `${outDir} is inside this public repository`);
    }
    const root = contentRoot(values, ctx);
    const courseDir = findCourseDir(root, courseId, coursesRoot(values, ctx));
    if (!courseDir) return failed('COURSE_NOT_FOUND', courseId);
    const spine = spineFile(values, ctx, courseDir);
    if (!spine.ok) return failed(spine.code, spine.message);
    const input = loadGenerationInput(courseDir, root, spine.file);
    if ('ok' in input) return input;
    const cut = testCourse(input, unitId);
    if (!cut.ok) return { ok: false, errors: cut.errors, warnings: [] };
    const { course, lessons, exercises, unitIds } = cut.value;

    const base = mkdtempSync(path.join(tmpdir(), 'soro-pack-test-'));
    try {
      const copy = path.join(base, courseId);
      cpSync(courseDir, copy, { recursive: true });
      // Without its plan the copy is a hand-made course to `pack build`: the plan's own check, that
      // the lessons are what the approved content makes, was made above for these units.
      for (const f of ['plan.json', VERSIONS_FILE]) rmSync(path.join(copy, f), { force: true });
      write(path.join(copy, 'course.json'), course);
      write(path.join(copy, 'lessons.json'), lessons);
      write(path.join(copy, 'exercises.json'), exercises);
      for (const f of ['learning-items.json', 'sentences.json', 'tips.json']) {
        const file = path.join(copy, f);
        if (!existsSync(file)) continue;
        const list = JSON.parse(readFileSync(file, 'utf8')) as { unitId?: string }[];
        write(
          file,
          list.filter((x) => unitIds.includes(String(x.unitId))),
        );
      }
      const versions = path.join(ctx.homeDir, '.soro', 'test-builds', `${courseId}.json`);
      if (existsSync(versions)) cpSync(versions, path.join(copy, VERSIONS_FILE));

      const built = await buildPacks({
        courseDir: copy,
        outDir,
        env: 'dev',
        signingKey: devSigningKey(ctx, true)!,
        contentRoot: root,
        fixturesRoot: path.join(root, 'fixtures'),
        spineFile: spine.file,
      });
      if (!built.ok) return { ok: false, errors: built.errors, warnings: built.warnings };
      const { trusted, revoked } = trustedKeysForEnv(root, 'dev', ctx);
      const verified = verifyPacks({
        packsDir: outDir,
        contentRoot: root,
        trustedKeys: trusted,
        revokedKeyIds: revoked,
      });
      if (!verified.ok) return verified;
      mkdirSync(path.dirname(versions), { recursive: true });
      cpSync(path.join(copy, VERSIONS_FILE), versions);
      // A release needs a spot check; trying the unit on a phone may come before it.
      const spot: Issue[] = [];
      spotCheckRules(copy, spot, []);
      return {
        ok: true,
        data: { units: unitIds, packs: built.packs.map((p: BuiltPack) => ({ ...p })) },
        errors: [],
        warnings: [...built.warnings, ...verified.warnings, ...spot],
      };
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  },
};
