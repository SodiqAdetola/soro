// `soro course generate --course <id> [--unit <id>] [--check]` (T256; contracts/tools-cli.md;
// FR-087, FR-092). Generates core lessons and their exercises from the approved plan sections,
// approved items and sentences, and approved template versions. No AI and no network.
//
// - A section is generated from its current design only when it is approved as it stands (with its
//   spine section and the spine settings). A section being edited is generated from the approved
//   version its `designHash` names, read from the private repository's git history, as long as the
//   plan still records that approval (`wasSectionApproved`). Otherwise DESIGN_NOT_APPROVED.
// - A unit whose approved sources cannot fill it (NOT_ENOUGH_SOURCES, e.g. after a withdrawal) is
//   held: its last generated files are kept unchanged, the command exits non-zero, and the other
//   units are still written. It never writes a shorter unit.
// - Before generating, each unit's approved sentences are compared with the plan's sentence rules
//   (2026-12-28; lib/sentence-coverage.ts): a unit that is too thin is flagged (UNIT_TOO_THIN, a
//   warning), and --check, the dry run, reports the coverage of every item.
// - Hand-made exercises (no `generated`) are kept. `audio` is false for a language whose tts.json
//   provider is "none".
// Review nodes, section reviews, jump-ahead tests and planned-recycling placement arrive with later
// tasks (T271, T272, T295).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  coursePlanSchema,
  designHash,
  isSectionApproved,
  planUnitsInOrder,
  spineSchema,
  templatesFileSchema,
  TTS_NO_PROVIDER,
  wasSectionApproved,
  type ContentItem,
  type CoursePlan,
  type Exercise,
  type LearningItem,
  type PlanSection,
  type Sentence,
  type Spine,
  type TemplateId,
} from '@soro/content-schema';
import {
  assembleJumpAhead,
  assembleSectionReview,
  assembleUnit,
  type AssembleError,
  type PlanUnitRef,
  type SentenceCoverage,
} from '@soro/engine';
import { bundleInvalid, loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import { spineFile } from '../lib/content-roots.ts';
import type { Issue } from '../lib/issues.ts';
import { coverageShortfalls, unitCoverage } from '../lib/sentence-coverage.ts';
import { contentRoot, coursesRoot, findCourseDir, isPublicLocation } from '../lib/paths.ts';
import { unitTextIds } from '../lib/unit-texts.ts';

type Json = Record<string, unknown>;
const readJson = <T = unknown>(f: string, fallback?: T): T =>
  existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T) : (fallback as T);
const writeJson = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n');

/** The plan's earlier approved version of a section, from the course directory's git history: the
 * newest committed plan.json whose section `sectionId` hashes to `hash`. */
export function approvedDesignFromHistory(
  courseDir: string,
  sectionId: string,
  hash: string,
): PlanSection | undefined {
  let shas: string[];
  try {
    shas = execFileSync('git', ['-C', courseDir, 'log', '--format=%H', '--', 'plan.json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split('\n')
      .filter(Boolean);
  } catch {
    return undefined;
  }
  for (const sha of shas) {
    try {
      const text = execFileSync('git', ['-C', courseDir, 'show', `${sha}:./plan.json`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const plan = coursePlanSchema.safeParse(JSON.parse(text));
      const s = plan.success
        ? plan.data.sections.find((x) => x.sectionId === sectionId)
        : undefined;
      if (s && designHash(s) === hash) return s;
    } catch {
      // A commit where plan.json did not parse: keep looking.
    }
  }
  return undefined;
}

export type CourseFilesIn = {
  courseDir: string;
  plan: CoursePlan;
  spine: Spine;
  course: Json;
  lessons: Json[];
  exercises: Exercise[];
  items: ContentItem[];
  learningItems: LearningItem[];
  sentences: Sentence[];
  templates: { templateId: TemplateId; version: number }[];
  profiles: Parameters<typeof assembleUnit>[0]['profiles'];
  audio: boolean;
  onlyUnit?: string | undefined;
};

export type Generated = {
  course: Json;
  lessons: Json[];
  exercises: Exercise[];
  errors: Issue[];
  held: string[];
};

/** What exercises may be made from: the approved texts, each text's approved clip, and the learning
 * items whose every part is approved. */
export function generationSources(input: CourseFilesIn) {
  const approved = input.items.filter((i) => i.approval.status === 'approved' && !i.withdrawn);
  const texts = Object.fromEntries(
    approved
      .filter((i) => i.kind === 'text' && i.text !== undefined)
      .map((i) => [i.itemId, i.text!]),
  );
  const approvedIds = new Set(approved.map((i) => i.itemId));
  const clips = Object.fromEntries(
    approved.flatMap((i) =>
      i.kind === 'text' && i.audioItemId && approvedIds.has(i.audioItemId)
        ? [[i.itemId, i.audioItemId]]
        : [],
    ),
  );
  const pool = input.learningItems.filter(
    (li) => approvedIds.has(li.meaningItemId) && li.formItemIds.every((f) => approvedIds.has(f)),
  );
  return { texts, clips, pool };
}

/** Generation as a pure function of the course files (apart from reading git history). */
export function generateCourse(input: CourseFilesIn): Generated {
  const errors: Issue[] = [];
  const held: string[] = [];
  const { texts, clips, pool } = generationSources(input);

  const oldCourse = input.course;
  const oldSections = ((oldCourse.sections as Json[] | undefined) ?? []) as Json[];
  const oldUnits = new Map(
    oldSections.flatMap((s) =>
      ((s.units as Json[]) ?? []).map((u) => [u.unitId as string, u] as const),
    ),
  );
  const lessonsOut = new Map(input.lessons.map((l) => [l.lessonId as string, l]));
  const exercisesOut = new Map(input.exercises.map((e) => [e.exerciseId, e]));
  const spineSections = new Map(input.spine.sections.map((s) => [s.spineSectionId, s]));
  const settingsOk = isSectionApproved(input.spine.settings);
  const base = String(oldCourse.baseLanguage ?? '');

  const sectionsOut: Json[] = [];
  /** Units of the sections generated so far, for the next jump-ahead test (FR-102). */
  const earlierUnits: PlanUnitRef[] = [];
  /** Every plan unit before the one being generated, for planned recycling (FR-104; T295). */
  const unitsBefore: PlanUnitRef[] = [];
  /** Removes a lesson's generated exercises (and their replacements) and the lesson itself. */
  const dropLesson = (id: string) => {
    const lesson = lessonsOut.get(id);
    for (const eid of (lesson?.exerciseIds as string[] | undefined) ?? []) {
      const e = exercisesOut.get(eid);
      if (e?.generated) {
        exercisesOut.delete(eid);
        if (e.replacementExerciseId) exercisesOut.delete(e.replacementExerciseId);
      }
    }
    lessonsOut.delete(id);
  };
  for (const planSection of [...input.plan.sections].sort((a, b) => a.order - b.order)) {
    const spineSection = spineSections.get(planSection.spineSectionId);
    const old = oldSections.find((s) => s.sectionId === planSection.sectionId);
    let design: PlanSection | undefined;
    if (
      spineSection &&
      settingsOk &&
      isSectionApproved(spineSection) &&
      isSectionApproved(planSection, spineSection)
    ) {
      design = planSection;
    } else if (
      typeof old?.designHash === 'string' &&
      wasSectionApproved(planSection, old.designHash)
    ) {
      design = approvedDesignFromHistory(input.courseDir, planSection.sectionId, old.designHash);
    }
    if (!design || !spineSection) {
      errors.push({ code: 'DESIGN_NOT_APPROVED', sectionId: planSection.sectionId });
      if (old) sectionsOut.push(old);
      continue;
    }
    const units: Json[] = [];
    for (const pu of [...design.units].sort((a, b) => a.order - b.order)) {
      const before = [...unitsBefore];
      unitsBefore.push({
        unitId: pu.unitId,
        targetItems: pu.targetItems.map((t) => t.learningItemId),
      });
      const oldUnit = oldUnits.get(pu.unitId);
      const keep = () => {
        if (oldUnit) units.push(oldUnit);
      };
      if (input.onlyUnit && input.onlyUnit !== pu.unitId) {
        keep();
        continue;
      }
      const r = assembleUnit({
        unit: {
          unitId: pu.unitId,
          lessonCount: pu.lessonCount,
          targetItems: pu.targetItems.map((t) => t.learningItemId),
          recycledItems: pu.recycledItems,
        },
        earlierUnits: before,
        learningItems: pool,
        sentences: input.sentences.filter((s) => s.unitId === pu.unitId),
        templates: input.templates,
        pool,
        texts,
        clips,
        profiles: input.profiles,
        audio: input.audio,
      });
      if (!r.ok) {
        const notEnough = r.error.some((e: AssembleError) => e.code === 'NOT_ENOUGH_SOURCES');
        for (const e of r.error) {
          errors.push({
            code: e.code,
            unitId: pu.unitId,
            ...(e.lessonId ? { lessonId: e.lessonId } : {}),
            ...(e.learningItemId ? { learningItemId: e.learningItemId } : {}),
            ...(e.itemId ? { itemId: e.itemId } : {}),
          });
        }
        if (notEnough) {
          held.push(pu.unitId);
          errors.push({
            code: 'UNIT_HELD',
            unitId: pu.unitId,
            message: 'kept its last generated files',
          });
        }
        keep();
        continue;
      }
      // Replace the unit's generated lessons and exercises; hand-made ones stay.
      for (const id of (oldUnit?.lessons as string[] | undefined) ?? []) dropLesson(id);
      for (const l of r.value.lessons) lessonsOut.set(l.lessonId, l);
      for (const e of r.value.exercises) exercisesOut.set(e.exerciseId, e);
      units.push({
        unitId: pu.unitId,
        order: pu.order,
        stage: pu.stage,
        canDoItemId:
          (oldUnit?.canDoItemId as string | undefined) ?? unitTextIds(base, pu.unitId).goal,
        scenarioItemId:
          (oldUnit?.scenarioItemId as string | undefined) ?? unitTextIds(base, pu.unitId).scenario,
        spineUnitId: pu.spineUnitId,
        tipIds: pu.tips.map((t) => t.tipId),
        recycledItemIds: [...pu.recycledItems],
        keyPhraseIds: [...pu.keyPhraseIds],
        lessons: r.value.lessons.map((l) => l.lessonId),
        reviewLessonId: r.value.lessons.at(-1)!.lessonId,
      });
    }

    // The section's pools (T272): its review node over its units, and from the second section a
    // jump-ahead test over every earlier unit. One that cannot be made keeps its last generated
    // files, like a held unit.
    const sectionId = planSection.sectionId;
    const refs = [...design.units]
      .sort((a, b) => a.order - b.order)
      .map((u) => ({ unitId: u.unitId, targetItems: u.targetItems.map((t) => t.learningItemId) }));
    const poolArgs = {
      section: { sectionId },
      learningItems: pool,
      sentences: input.sentences,
      templates: input.templates,
      pool,
      texts,
      clips,
      profiles: input.profiles,
      audio: input.audio,
    };
    const pools: Json = {};
    const makePool = (
      field: 'reviewLessonId' | 'jumpAheadLessonId',
      make: () => ReturnType<typeof assembleSectionReview>,
    ) => {
      const r = make();
      const oldId = old?.[field] as string | undefined;
      if (!r.ok) {
        for (const e of r.error) {
          errors.push({
            code: e.code,
            sectionId,
            ...(e.lessonId ? { lessonId: e.lessonId } : {}),
            ...(e.learningItemId ? { learningItemId: e.learningItemId } : {}),
          });
        }
        if (oldId) pools[field] = oldId;
        return;
      }
      if (oldId) dropLesson(oldId);
      lessonsOut.set(r.value.lesson.lessonId, r.value.lesson);
      for (const e of r.value.exercises) exercisesOut.set(e.exerciseId, e);
      pools[field] = r.value.lesson.lessonId;
    };
    if (!input.onlyUnit || design.units.some((u) => u.unitId === input.onlyUnit)) {
      if (earlierUnits.length) {
        makePool('jumpAheadLessonId', () =>
          assembleJumpAhead({
            ...poolArgs,
            earlierUnits,
            questions: input.spine.settings.jumpAhead.questions,
          }),
        );
      }
      makePool('reviewLessonId', () =>
        assembleSectionReview({
          ...poolArgs,
          units: refs,
          questions: input.spine.settings.sectionReview.questions,
        }),
      );
    } else {
      for (const f of ['jumpAheadLessonId', 'reviewLessonId'] as const) {
        if (old?.[f]) pools[f] = old[f];
      }
    }
    earlierUnits.push(...refs);
    sectionsOut.push({
      sectionId,
      order: planSection.order,
      cefrLevel: spineSection.cefrLevel,
      designHash: designHash(design),
      ...(pools.jumpAheadLessonId ? { jumpAheadLessonId: pools.jumpAheadLessonId } : {}),
      reviewLessonId: pools.reviewLessonId,
      units,
    });
  }

  const course = {
    ...oldCourse,
    spineId: input.plan.spineId,
    sections: sectionsOut,
  };
  const ordered = sectionsOut.flatMap((s) => [
    ...(s.units as Json[]).flatMap((u) => u.lessons as string[]),
    ...[s.reviewLessonId, s.jumpAheadLessonId].filter((l): l is string => typeof l === 'string'),
  ]);
  const lessons = [
    ...ordered.flatMap((id) => (lessonsOut.has(id) ? [lessonsOut.get(id)!] : [])),
    ...[...lessonsOut.values()].filter((l) => !ordered.includes(l.lessonId as string)),
  ];
  const exercises = [...exercisesOut.values()].sort((a, b) =>
    a.exerciseId < b.exerciseId ? -1 : a.exerciseId > b.exerciseId ? 1 : 0,
  );
  return { course, lessons, exercises, errors, held };
}

/** What each plan unit's approved sentences cover, in course order: before generation, and with
 * nothing generated. */
export function courseCoverage(input: CourseFilesIn): (SentenceCoverage & { unitId: string })[] {
  const texts = new Map(
    input.items
      .filter((i) => i.approval.status === 'approved' && !i.withdrawn && i.text !== undefined)
      .map((i) => [i.itemId, i.text!]),
  );
  const learningItems = new Map(input.learningItems.map((li) => [li.learningItemId, li]));
  return planUnitsInOrder(input.plan)
    .filter((u) => !input.onlyUnit || input.onlyUnit === u.unitId)
    .map((unit) => ({
      unitId: unit.unitId,
      ...unitCoverage({
        plan: input.plan,
        unit,
        profile: input.profiles.target,
        learningItems,
        text: (id) => texts.get(id),
        sentences: input.sentences.flatMap((s) => {
          const text = texts.get(s.targetItemId);
          return s.unitId === unit.unitId && text !== undefined && texts.has(s.meaningItemId)
            ? [{ text, learningItemIds: s.learningItemIds }]
            : [];
        }),
      }),
    }));
}

/** Reads a course directory and everything generation needs. */
export function loadGenerationInput(
  courseDir: string,
  root: string,
  spineFilePath: string,
  onlyUnit?: string,
): CourseFilesIn | Outcome {
  const planFile = path.join(courseDir, 'plan.json');
  if (!existsSync(planFile)) return failed('PLAN_NOT_FOUND', planFile);
  const plan = coursePlanSchema.safeParse(readJson(planFile));
  if (!plan.success) return failed('PLAN_SCHEMA', plan.error.issues[0]?.message ?? 'invalid');
  const spine = spineSchema.safeParse(readJson(spineFilePath));
  if (!spine.success) return failed('SPINE_SCHEMA', spine.error.issues[0]?.message ?? 'invalid');
  const course = readJson<Json>(path.join(courseDir, 'course.json'));
  if (!course) return failed('COURSE_NOT_FOUND', courseDir);
  const templatesRaw = readJson(path.join(root, 'templates', 'templates.json'), { templates: [] });
  const templates = templatesFileSchema.safeParse(templatesRaw);
  if (!templates.success) return failed('TEMPLATES_INVALID', 'templates.json');
  const target = loadBundle(root, String(course.targetLanguage), { requireProfile: true });
  const baseB = loadBundle(root, String(course.baseLanguage), { requireProfile: true });
  if (!target.ok || !baseB.ok) return bundleInvalid(target, baseB);
  return {
    courseDir,
    plan: plan.data,
    spine: spine.data,
    course,
    lessons: readJson<Json[]>(path.join(courseDir, 'lessons.json'), []),
    exercises: readJson<Exercise[]>(path.join(courseDir, 'exercises.json'), []),
    items: readJson<ContentItem[]>(path.join(courseDir, 'items.json'), []),
    learningItems: readJson<LearningItem[]>(path.join(courseDir, 'learning-items.json'), []),
    sentences: readJson<Sentence[]>(path.join(courseDir, 'sentences.json'), []),
    templates: templates.data.templates.map((t) => ({
      templateId: t.templateId,
      version: t.version,
    })),
    profiles: { target: target.value.profile!, base: baseB.value.profile! },
    audio: target.value.tts.provider !== TTS_NO_PROVIDER,
    onlyUnit,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const courseGenerateCommand: Command = {
  name: 'course generate',
  summary:
    'Generate lessons and exercises from the approved plan, items, sentences and template versions. No AI.',
  usage:
    'soro course generate --course <id> [--unit <id>] [--check] [--spine <file>] [--courses <dir>] [--content <dir>]',
  options: {
    course: { type: 'string' },
    unit: { type: 'string' },
    check: { type: 'boolean' },
    spine: { type: 'string' },
    courses: { type: 'string' },
    content: { type: 'string' },
  },
  async run(values, ctx) {
    if (typeof values.course !== 'string') throw new UsageError('--course is required');
    const root = contentRoot(values, ctx);
    const courseDir = findCourseDir(root, values.course, coursesRoot(values, ctx));
    if (!courseDir) return failed('COURSE_NOT_FOUND', values.course);
    if (!values.check && isPublicLocation(courseDir, ctx)) {
      return failed('PUBLIC_REPOSITORY', `${courseDir} is inside this public repository`);
    }
    const spine = spineFile(values, ctx, courseDir);
    if (!spine.ok) return failed(spine.code, spine.message);
    const input = loadGenerationInput(
      courseDir,
      root,
      spine.file,
      typeof values.unit === 'string' ? values.unit : undefined,
    );
    if ('ok' in input) return input;
    const coverage = courseCoverage(input);
    const thin: Issue[] = coverage
      .filter((c) => c.gaps.length)
      .map((c) => ({
        code: 'UNIT_TOO_THIN',
        unitId: c.unitId,
        message: coverageShortfalls(c).join('; '),
      }));
    const out = generateCourse(input);
    if (values.check) {
      const stale =
        !same(out.course, input.course) ||
        !same(out.lessons, input.lessons) ||
        !same(out.exercises, input.exercises);
      const errors = [
        ...out.errors,
        ...(stale ? [{ code: 'GENERATED_STALE', message: 'run soro course generate' }] : []),
      ];
      return { ok: errors.length === 0, data: { coverage }, errors, warnings: thin };
    }
    writeJson(path.join(courseDir, 'course.json'), out.course);
    writeJson(path.join(courseDir, 'lessons.json'), out.lessons);
    writeJson(path.join(courseDir, 'exercises.json'), out.exercises);
    return {
      ok: out.errors.length === 0,
      data: { held: out.held },
      errors: out.errors,
      warnings: thin,
    };
  },
};
