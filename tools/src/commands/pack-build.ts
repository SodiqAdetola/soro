// `soro pack build --course <id>` (contracts/tools-cli.md; contracts/lesson-pack.md; T033).
//
// Builds one signed pack per lesson from approved items only, applying every build-time rule in
// contracts/lesson-pack.md. If any rule fails, nothing is written. Warnings (pack size above
// 2.5 MB, stage mix) do not fail the build.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  AUDIO_DEPENDENT_SPEAKING_TYPES,
  MAX_ANSWER_LENGTH,
  TYPED_TYPES,
  TTS_NO_PROVIDER,
  sentencesFileSchema,
  spineSchema,
  templatesFileSchema,
  wasSectionApproved,
  type Course,
  type Spine,
  answerLength,
  fitsAnswer,
  audioRequiredItemIds,
  checkAudioCoverage,
  PACK_FORMAT,
  TIP_EXPLANATION_MAX_GRAPHEMES,
  PACK_MAX_BYTES,
  PACK_WARN_BYTES,
  canonicalJson,
  checkCurriculum,
  contentItemSchema,
  courseConfigSchema,
  courseOutlineFrom,
  courseSchema,
  demandOf,
  exerciseItemRefs,
  exerciseSchema,
  isApprovalValid,
  isAudioDependent,
  isNfc,
  isSyntheticLanguageCode,
  learningItemSchema,
  lessonSchema,
  modalityOf,
  packLessonSchema,
  outlineFileSchema,
  packManifestSchema,
  policyEntryFor,
  publicKeyFor,
  signManifest,
  tipItemRefs,
  tipSchema,
  unitsInOrder,
  type ContentItem,
  type Exercise,
  type ExerciseType,
  type LanguageProfile,
  type Lesson,
  type PackManifest,
  type Tip,
  type ReleaseKeys,
} from '@soro/content-schema';
import { UsageError, failed, type Command } from '../lib/command.ts';
import { spineFile } from '../lib/content-roots.ts';
import { spotCheckRules } from '../lib/spot-check.ts';
import { generateCourse, loadGenerationInput } from './course-generate.ts';
import type { Issue, Where } from '../lib/issues.ts';
import { usesInsideForms } from '../lib/sentence-coverage.ts';
import { formatBundleError, loadBundle, type LoadedBundle } from '../lib/bundle.ts';
import { defaultRegistry, type AdapterRegistry } from '../validators/registry.ts';
import {
  contentRoot,
  coursesRoot,
  findCourseDir,
  packsOutDir,
  readReleaseKeys,
} from '../lib/paths.ts';
import { devSigningKey, releaseSigningKey } from '../lib/signing-key.ts';

export type BuildEnv = 'dev' | 'prod';

export type BuildOptions = {
  /** The course directory: course.json, lessons.json, exercises.json, items.json, media/, and
   * optionally learning-items.json and tips.json (a missing file means none). */
  courseDir: string;
  /** Packs are written to `<outDir>/<packId>@<packVersion>/`. */
  outDir: string;
  env: BuildEnv;
  signingKey: { keyId: string; secretKey: string };
  /** The content root whose `languages/` holds the language bundles (contracts/language-bundle.md).
   * Profiles and the speech setting come from the target and base bundles, through `loadBundle`. */
  contentRoot: string;
  /** The validator adapter registry; tests pass their own. */
  registry?: AdapterRegistry;
  /** Nothing under this directory may be built with `--env prod` (T036). */
  fixturesRoot: string;
  /** The curriculum spine (T263; contracts/tools-cli.md `--spine`). A course under `fixturesRoot`
   * uses `<fixturesRoot>/spine/spine.json` when none is given. A missing spine fails the build. */
  spineFile?: string | undefined;
  /** Required for `--env prod`: the signing key must be listed here as active. */
  releaseKeys?: ReleaseKeys;
  now?: () => Date;
};

export type BuiltPack = {
  packId: string;
  packVersion: number;
  lessonId: string;
  dir: string;
  totalBytes: number;
};

export type BuildResult = { ok: boolean; packs: BuiltPack[]; errors: Issue[]; warnings: Issue[] };

/** The reviewer ID used by dev and test fixtures; never valid in a production build. */
export const FIXTURE_REVIEWER = 'fixture-reviewer';

const VERSIONS_FILE = 'pack-versions.json';

/** A unit's scenario is at most 200 grapheme clusters (FR-088). */
export const SCENARIO_MAX_GRAPHEMES = 200;

const spinePathFor = (opts: BuildOptions) =>
  opts.spineFile ??
  (isInside(opts.courseDir, opts.fixturesRoot)
    ? path.join(opts.fixturesRoot, 'spine', 'spine.json')
    : undefined);

/** The build rules for generated exercises (T256; contracts/lesson-pack.md): TEMPLATE_NOT_APPROVED,
 * GENERATED_STALE, UNIT_HELD (a unit whose generated exercises use a withdrawn or unapproved item
 * keeps its released packs, with a warning; one never released fails), and, with --env prod,
 * DESIGN_NOT_APPROVED. Returns the held units and section pool lessons, which are not rebuilt. */
function generatedCourseRules(
  opts: BuildOptions,
  course: Pick<Course, 'courseId' | 'sections'>,
  exercises: readonly Raw[],
  items: ReadonlyMap<string, Raw>,
  spine: Spine | undefined,
  errors: Issue[],
  warnings: Issue[],
): Set<string> {
  const held = new Set<string>();
  const generated = exercises.filter((e) => e.generated && typeof e.generated === 'object');
  const planFile = path.join(opts.courseDir, 'plan.json');
  const hasPlan = existsSync(planFile);
  // A course with no plan.json is hand-made (dev fixtures and tests); designed courses always have
  // one, and only they are checked against their approved design.
  if (!generated.length && !(opts.env === 'prod' && hasPlan)) return held;

  // Approved template versions.
  const tplFile = path.join(opts.contentRoot, 'templates', 'templates.json');
  const tpl = templatesFileSchema.safeParse(
    existsSync(tplFile) ? JSON.parse(readFileSync(tplFile, 'utf8')) : { templates: [] },
  );
  const approvedTpl = new Set(
    (tpl.success ? tpl.data.templates : []).map((t) => `${t.templateId}@${t.version}`),
  );
  for (const e of generated) {
    const g = e.generated as { templateId?: string; templateVersion?: number };
    if (!approvedTpl.has(`${g.templateId}@${g.templateVersion}`)) {
      errors.push({
        code: 'TEMPLATE_NOT_APPROVED',
        exerciseId: String(e.exerciseId),
        message: `${g.templateId}@${g.templateVersion}`,
      });
    }
  }

  // Held units: a generated exercise uses an item that is withdrawn or no longer approved.
  const byId = new Map(exercises.map((e) => [String(e.exerciseId), e]));
  const usable = (id: string) => {
    const i = items.get(id);
    return !!i && i.withdrawn !== true && (i.approval as Raw | undefined)?.status === 'approved';
  };
  const versionsPath = path.join(opts.courseDir, VERSIONS_FILE);
  const released = existsSync(versionsPath)
    ? (JSON.parse(readFileSync(versionsPath, 'utf8')) as { packs: Record<string, unknown> }).packs
    : {};
  const lessonsOfUnit = new Map(unitsInOrder(course.sections).map((u) => [u.unitId, u.lessons]));
  // A section's pools are held like a unit (T272), keyed by their lesson ID.
  for (const s of course.sections) {
    for (const l of [s.reviewLessonId, s.jumpAheadLessonId]) {
      if (l) lessonsOfUnit.set(l, [l]);
    }
  }
  const sectionOf = new Map(
    course.sections.flatMap((s) =>
      [s.reviewLessonId, s.jumpAheadLessonId].flatMap((l) => (l ? [[l, s.sectionId]] : [])),
    ),
  );
  for (const [unitId, lessonIds] of lessonsOfUnit) {
    const unitExercises = exercises.filter((e) =>
      lessonIds.some((l) => String(e.exerciseId).startsWith(`${l}.`)),
    );
    const blocked = unitExercises.some(
      (e) =>
        e.generated &&
        ((e.dependsOnItemIds as string[] | undefined) ?? []).some((id) => !usable(id)),
    );
    if (!blocked) continue;
    held.add(unitId);
    const sectionId = sectionOf.get(unitId);
    const wasReleased = lessonIds.some((l) =>
      Object.hasOwn(released, `${course.courseId}.${sectionId ?? unitId}.${l}`),
    );
    (wasReleased ? warnings : errors).push({
      code: 'UNIT_HELD',
      ...(sectionId ? { sectionId, lessonId: unitId } : { unitId }),
      message: wasReleased
        ? 'its released packs are kept as they are'
        : 'it could not be regenerated and was never released',
    });
  }

  // Generation is up to date, and in prod every section's design is approved.
  const spinePath = spinePathFor(opts);
  if (hasPlan && spine && spinePath) {
    const input = loadGenerationInput(opts.courseDir, opts.contentRoot, spinePath);
    if (!('ok' in input)) {
      const out = generateCourse(input);
      const produced = new Map(
        out.exercises.filter((e) => e.generated).map((e) => [e.exerciseId, e]),
      );
      const heldLessons = new Set([...held].flatMap((u) => lessonsOfUnit.get(u) ?? []));
      const inHeld = (id: string) => [...heldLessons].some((l) => id.startsWith(`${l}.`));
      for (const e of generated) {
        const id = String(e.exerciseId);
        if (inHeld(id)) continue;
        const p = produced.get(id);
        if (!p || canonicalJson(p) !== canonicalJson(e)) {
          errors.push({ code: 'GENERATED_STALE', exerciseId: id });
        }
      }
      for (const id of produced.keys()) {
        if (!byId.has(id) && !inHeld(id)) errors.push({ code: 'GENERATED_STALE', exerciseId: id });
      }
      if (opts.env === 'prod') {
        const plan = input.plan;
        for (const s of course.sections) {
          const ps = plan.sections.find((x) => x.sectionId === s.sectionId);
          const ss = spine.sections.find((x) => x.spineSectionId === ps?.spineSectionId);
          const ok =
            !!ps &&
            !!ss &&
            typeof s.designHash === 'string' &&
            wasSectionApproved(ps, s.designHash) &&
            ss.approvals.length > 0 &&
            spine.settings.approvals.length > 0;
          if (!ok) errors.push({ code: 'DESIGN_NOT_APPROVED', sectionId: s.sectionId });
        }
      }
    }
  }
  return held;
}

/** Reads and parses the spine; a missing or invalid one is an error (T263). */
function readSpine(opts: BuildOptions, errors: Issue[]): Spine | undefined {
  const file =
    opts.spineFile ??
    (isInside(opts.courseDir, opts.fixturesRoot)
      ? path.join(opts.fixturesRoot, 'spine', 'spine.json')
      : undefined);
  if (!file || !existsSync(file)) {
    errors.push({
      code: 'SPINE_NOT_FOUND',
      message: file ? `no spine at ${file}` : 'give --spine',
    });
    return undefined;
  }
  const parsed = spineSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) {
    for (const i of parsed.error.issues) errors.push(schemaIssue(i, { path: file }));
    return undefined;
  }
  return parsed.data;
}

type Raw = Record<string, unknown>;
type PlannedPack = {
  packId: string;
  lessonId: string;
  files: Map<string, Uint8Array>;
  manifestBase: Omit<PackManifest, 'packVersion' | 'builtAt' | 'releaseKeyId'>;
  contentHash: string;
};

export async function buildPacks(opts: BuildOptions): Promise<BuildResult> {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const done = (): BuildResult => ({ ok: false, packs: [], errors, warnings });

  if (opts.env === 'prod') {
    if (isInside(opts.courseDir, opts.fixturesRoot)) {
      errors.push({
        code: 'FIXTURE_IN_PROD',
        path: opts.courseDir,
        message: 'fixtures are never built for production',
      });
      return done();
    }
    const key = opts.releaseKeys?.keys.find((k) => k.keyId === opts.signingKey.keyId);
    if (
      !key ||
      key.status !== 'active' ||
      key.publicKey !== publicKeyFor(opts.signingKey.secretKey)
    ) {
      errors.push({
        code: 'SIGNING_KEY_NOT_ACTIVE',
        message: `key ${opts.signingKey.keyId} is not an active release key`,
      });
    }
  }

  const read = (name: string): unknown => {
    try {
      return JSON.parse(readFileSync(path.join(opts.courseDir, name), 'utf8'));
    } catch (e) {
      errors.push({ code: 'COURSE_FILE_INVALID', path: name, message: (e as Error).message });
      return undefined;
    }
  };
  const courseRaw = read('course.json');
  const lessonsRaw = read('lessons.json');
  const exercisesRaw = read('exercises.json');
  const itemsRaw = read('items.json');
  const readOptional = (name: string): unknown =>
    existsSync(path.join(opts.courseDir, name)) ? read(name) : [];
  const learningItemsRaw = readOptional('learning-items.json');
  const tipsRaw = readOptional('tips.json');
  // Sentences (FR-090; T252) and the spine are required (T263): the build-only curriculum codes
  // need both, and a missing one is an error, never a skipped check.
  const hasSentences = existsSync(path.join(opts.courseDir, 'sentences.json'));
  if (!hasSentences) {
    errors.push({ code: 'SENTENCES_MISSING', path: 'sentences.json', message: 'required' });
  }
  const sentencesRaw = readOptional('sentences.json');
  if (errors.some((e) => e.code === 'COURSE_FILE_INVALID')) return done();
  const sentences = sentencesFileSchema.safeParse(sentencesRaw);
  if (!sentences.success) {
    for (const i of sentences.error.issues) errors.push(schemaIssue(i, { path: 'sentences.json' }));
  }
  const spine = readSpine(opts, errors);
  const learningItems = parseList(
    learningItemsRaw,
    learningItemSchema,
    'learning-items.json',
    errors,
  );
  const tips = parseList(tipsRaw, tipSchema, 'tips.json', errors);

  const course = courseSchema.safeParse(courseRaw);
  if (!course.success) {
    for (const i of course.error.issues) errors.push(schemaIssue(i, { path: 'course.json' }));
    return done();
  }
  const { courseId, targetLanguage, baseLanguage, sections } = course.data;
  const units = unitsInOrder(sections);

  // Both profiles travel in the signed course-config.json: the target's to grade and display
  // target text, the base language's to grade typed base-language answers (decided 2026-11-28).
  // Every language used is read through its bundle, once (contracts/language-bundle.md). The
  // target and base languages also need a profile.
  const bundles = new Map<string, LoadedBundle | undefined>();
  const readBundle = (code: string, requireProfile = false): LoadedBundle | undefined => {
    if (bundles.has(code)) return bundles.get(code);
    const r = loadBundle(opts.contentRoot, code, {
      requireProfile,
      registry: opts.registry ?? defaultRegistry,
    });
    bundles.set(code, r.ok ? r.value : undefined);
    if (r.ok) return r.value;
    for (const e of r.error) errors.push({ code: e.code, message: formatBundleError(e) });
    return undefined;
  };
  const targetBundle = readBundle(targetLanguage, true);
  const baseBundle = readBundle(baseLanguage, true);
  const itemCheck: ItemCheck = { env: opts.env, bundleFor: (code) => readBundle(code) };
  const targetProfile: LanguageProfile | undefined = targetBundle?.profile;
  const baseProfile: LanguageProfile | undefined = baseBundle?.profile;
  const profileVersion = targetProfile?.version ?? '';

  const byId = (list: unknown, key: string) =>
    new Map((Array.isArray(list) ? (list as Raw[]) : []).map((x) => [String(x[key]), x]));
  const lessons = byId(lessonsRaw, 'lessonId');
  const exercises = byId(exercisesRaw, 'exerciseId');
  const items = byId(itemsRaw, 'itemId');

  // Each unit's can-do statement: an approved base-language text item, copied into the outline
  // and listed in every manifest so the one signature covers it (FR-069).
  const canDoItems: ContentItem[] = [];
  for (const unit of units) {
    const ctx = { unitId: unit.unitId, itemId: unit.canDoItemId };
    const item = checkItem(unit.canDoItemId, items, itemCheck, ctx, errors);
    if (!item) continue;
    if (item.kind !== 'text' || item.languageCode !== baseLanguage || !item.text) {
      errors.push({ code: 'CAN_DO_INVALID', ...ctx, message: 'must be base-language text' });
      continue;
    }
    canDoItems.push(item);
  }
  // Each unit's scenario (FR-088): an approved base-language text item of at most 200 grapheme
  // clusters, carried in the outline and the manifest like the can-do statement.
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const unit of units) {
    const ctx = { unitId: unit.unitId, itemId: unit.scenarioItemId };
    const item = checkItem(unit.scenarioItemId, items, itemCheck, ctx, errors);
    if (!item) continue;
    if (item.kind !== 'text' || item.languageCode !== baseLanguage || !item.text) {
      errors.push({ code: 'SCENARIO_INVALID', ...ctx, message: 'must be base-language text' });
      continue;
    }
    if ([...graphemes.segment(item.text)].length > SCENARIO_MAX_GRAPHEMES) {
      errors.push({
        code: 'SCENARIO_INVALID',
        ...ctx,
        message: `over ${SCENARIO_MAX_GRAPHEMES} grapheme clusters`,
      });
      continue;
    }
    canDoItems.push(item);
  }
  const canDoById = new Map(canDoItems.map((i) => [i.itemId, i]));
  // Units whose can-do or scenario item failed get a placeholder; the build has already failed.
  const outline = courseOutlineFrom(
    course.data,
    (id) => {
      const i = canDoById.get(id);
      return i ? { version: i.version, text: i.text! } : undefined;
    },
    spine,
  );

  // Teach before test (FR-071), over every exercise and lesson that parses; problems with the
  // rest are reported by the per-lesson checks below.
  const parsedExercises = [...exercises.values()].flatMap((e) => {
    const r = exerciseSchema.safeParse(e);
    return r.success ? [r.data] : [];
  });
  const parsedLessons = [...lessons.values()].flatMap((l) => {
    const r = lessonSchema.safeParse(l);
    return r.success ? [r.data] : [];
  });
  const textOf = (id: string) => {
    const t = items.get(id)?.text;
    return typeof t === 'string' ? t : undefined;
  };
  // The build always passes sentences and the spine, so the build-only codes run (T263).
  for (const v of checkCurriculum(
    course.data,
    parsedLessons,
    parsedExercises,
    learningItems,
    tips,
    {
      sentences: sentences.success ? sentences.data : [],
      ...(spine ? { spine } : {}),
      ...(targetProfile && sentences.success
        ? { alsoUses: usesInsideForms(sentences.data, learningItems, textOf, targetProfile) }
        : {}),
    },
  )) {
    // A lesson under the recycling share warns; everything else fails the build (FR-104).
    const { severity, ...issue } = v;
    (severity === 'warning' ? warnings : errors).push(issue);
  }
  checkTips(tips, items, { opts, targetLanguage, baseLanguage }, errors);

  // The resolved speech setting from the target bundle's speech.json (default: none).
  const speech = targetBundle?.speech;
  const speechRoute = {
    source: speech?.source ?? 'none',
    ...(speech?.locale ? { locale: speech.locale } : {}),
    ...(speech?.onDeviceOnly !== undefined ? { onDeviceOnly: speech.onDeviceOnly } : {}),
  };
  // Without both profiles the build has already failed; the other rules still run so every
  // problem is reported at once, and nothing is written.
  // A language whose tts.json provider is "none" has no audio (T234): no listening exercises,
  // no audio items, no audio-coverage rule, and the app starts every lesson with listening skipped.
  const hasAudio = targetBundle?.tts.provider !== TTS_NO_PROVIDER;
  const courseConfigBytes =
    targetProfile && baseProfile
      ? json(
          courseConfigSchema.parse({
            courseId,
            language: {
              profile: targetProfile,
              speech: speechRoute,
              audio: hasAudio,
            },
            baseLanguage: { profile: baseProfile },
            outline,
          }),
        )
      : new Uint8Array();

  // Generated courses (T256): approved templates, up-to-date generation, held units, and in prod
  // an approved design for every section.
  const held = generatedCourseRules(
    opts,
    course.data,
    [...exercises.values()],
    items,
    spine,
    errors,
    warnings,
  );

  // Every pack, in course order: each unit's lessons (its review node last), then the section's
  // review node and jump-ahead test (T271). Section packs carry no Tips and no key phrases.
  const planned: PlannedPack[] = [];
  const unitTypes = new Map<string, ExerciseType[]>(units.map((u) => [u.unitId, []]));
  const targets: { scope: PackScope; lessonId: string }[] = [];
  for (const section of [...course.data.sections].sort((a, b) => a.order - b.order)) {
    for (const unit of [...section.units].sort((a, b) => a.order - b.order)) {
      if (held.has(unit.unitId)) continue;
      const scope = { unitId: unit.unitId, tipIds: unit.tipIds, keyPhraseIds: unit.keyPhraseIds };
      for (const lessonId of unit.lessons) targets.push({ scope, lessonId });
    }
    const scope = { sectionId: section.sectionId, tipIds: [], keyPhraseIds: [] };
    for (const [lessonId, kind] of [
      [section.reviewLessonId, 'sectionReview'],
      [section.jumpAheadLessonId, 'jumpAhead'],
    ] as const) {
      if (lessonId) targets.push({ scope: { ...scope, kind }, lessonId });
    }
  }
  for (const { scope, lessonId } of targets) {
    if (scope.sectionId && held.has(lessonId)) continue;
    {
      const ctx = scope.unitId
        ? { unitId: scope.unitId, lessonId }
        : { sectionId: scope.sectionId!, lessonId };
      const lessonRaw = lessons.get(lessonId);
      if (!lessonRaw) {
        errors.push({ code: 'LESSON_NOT_FOUND', ...ctx });
        continue;
      }
      const lesson = checkLesson(lessonRaw, scope, ctx, errors);
      if (!lesson) continue;

      // The lesson's exercises plus every replacement they point to.
      const exerciseList: Exercise[] = [];
      const queue = [...lesson.exerciseIds];
      const seen = new Set<string>();
      while (queue.length) {
        const exerciseId = queue.shift()!;
        if (seen.has(exerciseId)) continue;
        seen.add(exerciseId);
        const ex = checkExercise(exerciseId, exercises, { ...ctx, exerciseId }, errors);
        if (!ex) continue;
        exerciseList.push(ex);
        if (lesson.kind === 'core' && lesson.exerciseIds.includes(exerciseId)) {
          unitTypes.get(scope.unitId!)?.push(ex.type);
        }
        if (ex.replacementExerciseId) queue.push(ex.replacementExerciseId);
      }

      // The learning items the exercises practise, and the unit's Tips (FR-071, FR-072).
      const learningById = new Map(learningItems.map((l) => [l.learningItemId, l]));
      // A unit's packs also carry its key phrases, so the guidebook works offline (FR-094).
      const practised = new Set([
        ...exerciseList.flatMap((e) => e.practises),
        ...scope.keyPhraseIds,
      ]);
      const lessonLearningItems = learningItems.filter((l) => practised.has(l.learningItemId));
      const tipById = new Map(tips.map((t) => [t.tipId, t]));
      const lessonTips = scope.tipIds.flatMap((id) => (tipById.has(id) ? [tipById.get(id)!] : []));
      checkPool(lesson, exerciseList, spine, ctx, errors);
      for (const e of exerciseList) {
        for (const id of e.introduces) {
          const meaning = learningById.get(id)?.meaningItemId;
          if (meaning && !e.dependsOnItemIds.includes(meaning)) {
            errors.push({
              code: 'DEPENDS_ON_INCOMPLETE',
              ...ctx,
              exerciseId: e.exerciseId,
              itemId: meaning,
              message: 'an introducing exercise depends on the meaning it shows',
            });
          }
        }
      }
      const itemIds = new Set([
        ...exerciseList.flatMap((e) => [...e.dependsOnItemIds, ...exerciseItemRefs(e)]),
        ...lessonLearningItems.flatMap((l) => [l.meaningItemId, ...l.formItemIds]),
      ]);
      const tipItemIds = new Map<string, string>(); // itemId → tipId, for error context
      for (const t of lessonTips)
        for (const id of tipItemRefs(t)) {
          if (!itemIds.has(id) && !tipItemIds.has(id)) tipItemIds.set(id, t.tipId);
        }
      // Each packed text item's clip travels with it (FR-082; T236): one per form, reused.
      const clipFor = new Map<string, string>(); // audio itemId → the text item that uses it
      for (const id of [...itemIds, ...tipItemIds.keys()]) {
        const clip = items.get(id)?.audioItemId;
        if (typeof clip === 'string' && !itemIds.has(clip) && !tipItemIds.has(clip)) {
          if (!clipFor.has(clip)) clipFor.set(clip, id);
        }
      }
      const files = new Map<string, Uint8Array>();
      const packItems: ContentItem[] = [];
      for (const itemId of [...itemIds, ...tipItemIds.keys(), ...clipFor.keys()].sort()) {
        const tipId = tipItemIds.get(itemId);
        const usedBy = clipFor.get(itemId);
        const where = {
          ...ctx,
          itemId,
          ...(tipId ? { tipId } : {}),
          ...(usedBy ? { message: `the clip of ${usedBy}` } : {}),
        };
        const item = checkItem(itemId, items, itemCheck, where, errors);
        if (!item) continue;
        if (item.kind === 'text') {
          packItems.push(item);
          continue;
        }
        const media = readMedia(opts.courseDir, item, where, errors);
        if (!media) continue;
        const packPath = `media/${item.sha256}${path.extname(item.mediaPath!)}`;
        files.set(packPath, media);
        packItems.push({ ...item, mediaPath: packPath });
      }

      // Audio coverage (FR-082; T236), for a language with a text-to-speech provider. One with
      // none (T234) is exempt, and may have no listening exercise and no audio item.
      const packed = new Map(packItems.map((i) => [i.itemId, i]));
      if (!hasAudio) {
        for (const e of exerciseList) {
          if (e.modality === 'listening') {
            errors.push({ code: 'LISTENING_WITHOUT_TTS', ...ctx, exerciseId: e.exerciseId });
          }
        }
        for (const i of packItems) {
          if (i.kind === 'audio')
            errors.push({ code: 'AUDIO_WITHOUT_TTS', ...ctx, itemId: i.itemId });
        }
      }
      const blockClips = new Map(
        lessonTips.flatMap((t) =>
          t.blocks.flatMap((b) => (b.audioItemId ? [[b.itemId, b.audioItemId] as const] : [])),
        ),
      );
      if (hasAudio && packItems.length === itemIds.size + tipItemIds.size + clipFor.size) {
        const required = audioRequiredItemIds(
          { exercises: exerciseList, learningItems: lessonLearningItems, tips: lessonTips },
          packed,
          targetLanguage,
        );
        for (const issue of checkAudioCoverage(packed, required, blockClips)) {
          errors.push({
            code: issue.code,
            ...ctx,
            itemId: issue.itemId,
            ...(issue.audioItemId || issue.message
              ? { message: [issue.audioItemId, issue.message].filter(Boolean).join(': ') }
              : {}),
          });
        }
      }

      const packLesson = packLessonSchema.safeParse({
        lesson,
        exercises: exerciseList,
        items: packItems,
        learningItems: lessonLearningItems,
        tips: lessonTips,
      });
      if (!packLesson.success) {
        if (!errors.some((e) => e.lessonId === lessonId)) {
          for (const i of packLesson.error.issues) errors.push(schemaIssue(i, ctx));
        }
        continue;
      }
      files.set('lesson.json', json(packLesson.data));
      files.set('course-config.json', courseConfigBytes);

      const fileEntries = [...files]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([p, bytes]) => ({ path: p, sha256: sha256(bytes), bytes: bytes.length }));
      const totalBytes = fileEntries.reduce((n, f) => n + f.bytes, 0);
      const packId = `${courseId}.${scope.unitId ?? scope.sectionId}.${lessonId}`;
      if (totalBytes > PACK_MAX_BYTES) {
        errors.push({
          code: 'PACK_TOO_LARGE',
          ...ctx,
          packId,
          message: `${totalBytes} bytes > ${PACK_MAX_BYTES}`,
        });
      } else if (totalBytes > PACK_WARN_BYTES) {
        warnings.push({
          code: 'PACK_LARGE',
          ...ctx,
          packId,
          message: `${totalBytes} bytes > ${PACK_WARN_BYTES}`,
        });
      }

      const manifestBase = {
        packFormat: PACK_FORMAT,
        packId,
        courseId,
        lessonId,
        profile: { languageCode: targetLanguage, version: profileVersion },
        totalBytes,
        files: fileEntries,
        // Every item the lesson uses, plus every unit's can-do item (the outline's text).
        items: [
          ...packItems,
          ...canDoItems.filter((c) => !packItems.some((p) => p.itemId === c.itemId)),
        ].map((i) => ({
          itemId: i.itemId,
          version: i.version,
          status: 'approved' as const,
          origin: i.provenance.origin,
          policy: {
            policyId: i.approval.policy!.policyId,
            policyVersion: i.approval.policy!.policyVersion,
          },
        })),
      } satisfies PlannedPack['manifestBase'];
      planned.push({
        packId,
        lessonId,
        files,
        manifestBase,
        contentHash: sha256(canonicalJson(manifestBase)),
      });
    }
  }
  for (const unit of units) {
    if (!held.has(unit.unitId)) {
      stageMixWarning(unit.unitId, unit.stage, unitTypes.get(unit.unitId)!, warnings);
    }
  }

  if (opts.env === 'prod') {
    prodBundleRules(bundles, opts.registry ?? defaultRegistry, errors);
    // Every unit has a spot check covering what it has now (FR-097; T278).
    spotCheckRules(opts.courseDir, errors, warnings);
  }
  if (errors.length) return done();
  const packs = writePacks(opts, planned);
  writeOutline(opts, courseId, outline, canDoItems);
  return { ok: true, packs, errors, warnings };
}

/** Where a pack's lesson belongs: a unit (core lessons and the review node) or a section (its
 * review node or jump-ahead test, `kind`). */
type PackScope = {
  unitId?: string;
  sectionId?: string;
  kind?: 'sectionReview' | 'jumpAhead';
  tipIds: readonly string[];
  keyPhraseIds: readonly string[];
};

/** A section pool presents the spine's count (FR-102, FR-103), and holds at least that many
 * exercises it can present without speaking (a section review) or with reading and writing only
 * (a jump-ahead test, so it never depends on audio or speech). */
function checkPool(
  lesson: Lesson,
  exercises: readonly Exercise[],
  spine: Spine | undefined,
  ctx: Where,
  errors: Issue[],
): void {
  if (lesson.kind !== 'sectionReview' && lesson.kind !== 'jumpAhead') return;
  const own = exercises.filter((e) => lesson.exerciseIds.includes(e.exerciseId));
  const [want, usable, rule] =
    lesson.kind === 'sectionReview'
      ? [
          spine?.settings.sectionReview.questions,
          own.filter((e) => e.modality !== 'speaking'),
          'not speaking',
        ]
      : [
          spine?.settings.jumpAhead.questions,
          own.filter((e) => e.modality === 'readWrite'),
          'reading/writing',
        ];
  if (want !== undefined && lesson.presentCount !== want) {
    errors.push({
      code: 'POOL_INVALID',
      ...ctx,
      message: `presents ${lesson.presentCount}; the spine says ${want}`,
    });
  }
  if (usable.length < (lesson.presentCount ?? 0)) {
    errors.push({
      code: 'POOL_INVALID',
      ...ctx,
      message: `${usable.length} exercises ${rule}; it presents ${lesson.presentCount}`,
    });
  }
}

function checkLesson(raw: Raw, scope: PackScope, ctx: Where, errors: Issue[]): Lesson | undefined {
  const ids = raw.exerciseIds;
  const core = raw.kind === undefined || raw.kind === 'core';
  if (core && Array.isArray(ids) && (ids.length < 10 || ids.length > 15)) {
    errors.push({
      code: 'EXERCISE_COUNT',
      ...ctx,
      message: `${ids.length} exercises; a lesson needs 10–15`,
    });
    return undefined;
  }
  const parsed = lessonSchema.safeParse(raw);
  if (!parsed.success) {
    for (const i of parsed.error.issues) errors.push(schemaIssue(i, ctx));
    return undefined;
  }
  const l = parsed.data;
  const placed = scope.unitId
    ? l.unitId === scope.unitId && (l.kind === 'core' || l.kind === 'review')
    : l.sectionId === scope.sectionId && l.kind === scope.kind;
  if (!placed) {
    errors.push({ code: 'LESSON_UNIT_MISMATCH', ...ctx });
    return undefined;
  }
  return parsed.data;
}

function checkExercise(
  exerciseId: string,
  exercises: Map<string, Raw>,
  ctx: Where,
  errors: Issue[],
): Exercise | undefined {
  const raw = exercises.get(exerciseId);
  if (!raw) {
    errors.push({ code: 'EXERCISE_NOT_FOUND', ...ctx });
    return undefined;
  }
  const before = errors.length;
  const type = raw.type as ExerciseType;
  if (typeof type === 'string' && modalityOf(type) === 'listening' && !raw.accessibleAlternative) {
    errors.push({ code: 'NO_ACCESSIBLE_ALTERNATIVE', ...ctx });
  }
  if ((AUDIO_DEPENDENT_SPEAKING_TYPES as readonly string[]).includes(type)) {
    const repId = raw.replacementExerciseId;
    if (typeof repId !== 'string') {
      errors.push({ code: 'NO_REPLACEMENT', ...ctx });
    } else {
      const rep = exercises.get(repId);
      if (!rep) errors.push({ code: 'REPLACEMENT_NOT_FOUND', ...ctx, message: repId });
      else if (isAudioDependent(rep.type as ExerciseType)) {
        errors.push({
          code: 'REPLACEMENT_NEEDS_AUDIO',
          ...ctx,
          message: `${repId} (${String(rep.type)})`,
        });
      }
    }
  }
  const accepted = Array.isArray(raw.accepted) ? (raw.accepted as Raw[]) : [];
  if (accepted.some((a) => typeof a.text === 'string' && !isNfc(a.text))) {
    errors.push({ code: 'TEXT_NOT_NFC', ...ctx, message: 'accepted answer' });
  }
  // The answer field takes at most 200 characters, so no typed exercise may expect more (FR-098).
  if ((TYPED_TYPES as readonly string[]).includes(type)) {
    const long = accepted.find((a) => typeof a.text === 'string' && !fitsAnswer(a.text));
    if (long) {
      errors.push({
        code: 'ANSWER_TOO_LONG',
        ...ctx,
        message: `accepted answer of ${answerLength(String(long.text))} characters (at most ${MAX_ANSWER_LENGTH})`,
      });
    }
  }

  const parsed = exerciseSchema.safeParse(raw);
  if (!parsed.success) {
    const covered = new Set(['notNfc', 'accessibleAlternativeRequired', 'replacementRequired']);
    for (const i of parsed.error.issues)
      if (!covered.has(i.message)) errors.push(schemaIssue(i, ctx));
    return undefined;
  }
  return errors.length === before ? parsed.data : undefined;
}

type ItemCheck = { env: BuildEnv; bundleFor: (languageCode: string) => LoadedBundle | undefined };

const RECORD_FIELDS = ['approver', 'policy', 'approvedAt', 'validation'] as const;

function checkItem(
  itemId: string,
  items: Map<string, Raw>,
  check: ItemCheck,
  ctx: Where,
  errors: Issue[],
): ContentItem | undefined {
  const { env } = check;
  const raw = items.get(itemId);
  if (!raw) {
    errors.push({ code: 'ITEM_NOT_FOUND', ...ctx });
    return undefined;
  }
  const before = errors.length;
  const approval = (raw.approval ?? {}) as Raw;
  if (!raw.provenance) errors.push({ code: 'NO_PROVENANCE', ...ctx });
  if (raw.withdrawn === true || approval.status === 'withdrawn')
    errors.push({ code: 'ITEM_WITHDRAWN', ...ctx });
  else if (approval.status !== 'approved') {
    errors.push({ code: 'ITEM_NOT_APPROVED', ...ctx, message: String(approval.status) });
  } else if (RECORD_FIELDS.some((f) => approval[f] === undefined)) {
    // Approved, but without the record of who or what approved it, and under which policy.
    const missing = RECORD_FIELDS.filter((f) => approval[f] === undefined);
    errors.push({ code: 'APPROVAL_RECORD_MISSING', ...ctx, message: missing.join(', ') });
  }
  if (typeof raw.text === 'string' && !isNfc(raw.text))
    errors.push({ code: 'TEXT_NOT_NFC', ...ctx });
  const approver = (approval.approver ?? {}) as Raw;
  if (env === 'prod' && approver.reviewerId === FIXTURE_REVIEWER) {
    errors.push({ code: 'FIXTURE_IN_PROD', ...ctx, message: 'approved by the fixture reviewer' });
  }

  const parsed = contentItemSchema.safeParse(raw);
  if (!parsed.success) {
    const covered = (i: { message: string; path: PropertyKey[] }) =>
      i.message === 'notNfc' ||
      i.path[0] === 'provenance' ||
      i.message === 'withdrawnFlagRequired' ||
      i.message === 'approvalIncomplete';
    for (const i of parsed.error.issues) if (!covered(i)) errors.push(schemaIssue(i, ctx));
    return undefined;
  }
  if (errors.length !== before) return undefined;

  // The approval must be valid under the policy in force when it was approved (FR-064). The
  // builder checks validity only: nothing below depends on who approved.
  const item = parsed.data;
  const bundle = check.bundleFor(item.languageCode);
  if (!bundle) return undefined; // the bundle's own errors are already reported
  const entry = policyEntryFor(item, bundle.approvalPolicy);
  if (!entry.ok) {
    errors.push({ code: entry.code, ...ctx, message: entry.contentType });
    return undefined;
  }
  const validity = isApprovalValid(item.approval, bundle.history);
  if (!validity.valid) {
    errors.push({ code: 'APPROVAL_INVALID', ...ctx, message: validity.reason });
    return undefined;
  }
  return item;
}

/** Production builds use only real languages and real validators: no synthetic (`zz-*`)
 * language, no `testOnly` adapter, and no validator that relies on a resource not cleared for
 * validation (FR-068). */
function prodBundleRules(
  bundles: ReadonlyMap<string, LoadedBundle | undefined>,
  registry: AdapterRegistry,
  errors: Issue[],
): void {
  for (const [code, bundle] of bundles) {
    if (isSyntheticLanguageCode(code)) {
      errors.push({ code: 'SYNTHETIC_IN_PROD', message: `${code} is a synthetic test language` });
    }
    if (!bundle) continue;
    const resources = new Map(bundle.resources.resources.map((r) => [r.id, r]));
    for (const v of bundle.validators.validators) {
      if (registry.lookup(v.adapter)?.testOnly) {
        errors.push({ code: 'TEST_ONLY_VALIDATOR', message: `${code}: ${v.id} (${v.adapter})` });
      }
      for (const id of v.resources) {
        const r = resources.get(id);
        if (r?.audit.status !== 'cleared' || !r.allowedUses.includes('validation')) {
          errors.push({ code: 'RESOURCE_NOT_CLEARED', message: `${code}: ${v.id} uses ${id}` });
        }
      }
    }
  }
}

function readMedia(
  courseDir: string,
  item: ContentItem,
  ctx: Where,
  errors: Issue[],
): Uint8Array | undefined {
  const file = path.resolve(courseDir, item.mediaPath!);
  if (!isInside(file, courseDir)) {
    errors.push({ code: 'MEDIA_PATH_UNSAFE', ...ctx, path: item.mediaPath });
    return undefined;
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(file));
  } catch {
    errors.push({ code: 'MEDIA_NOT_FOUND', ...ctx, path: item.mediaPath });
    return undefined;
  }
  if (sha256(bytes) !== item.sha256 || bytes.length !== item.bytes) {
    errors.push({ code: 'MEDIA_HASH_MISMATCH', ...ctx, path: item.mediaPath });
    return undefined;
  }
  return bytes;
}

/** Parses a list file entry by entry, reporting each invalid entry with its index. */
function parseList<T>(
  raw: unknown,
  schema: {
    safeParse(
      v: unknown,
    ):
      | { success: true; data: T }
      | { success: false; error: { issues: { message: string; path: PropertyKey[] }[] } };
  },
  file: string,
  errors: Issue[],
): T[] {
  if (!Array.isArray(raw)) {
    errors.push({ code: 'COURSE_FILE_INVALID', path: file, message: 'expected an array' });
    return [];
  }
  return raw.flatMap((entry, i) => {
    const r = schema.safeParse(entry);
    if (r.success) return [r.data];
    for (const issue of r.error.issues)
      errors.push(schemaIssue({ ...issue, path: [i, ...issue.path] }, { path: file }));
    return [];
  });
}

/** Tip content rules that need item text (FR-072): titles and explanations are base-language
 * text, examples are target-language text, audio is audio, and an explanation is at most 400
 * grapheme clusters, counted with Intl.Segmenter (tools/ only, never on the device). Approval
 * of these items is checked when they are packed. */
function checkTips(
  tips: Tip[],
  items: Map<string, Raw>,
  langs: { opts: BuildOptions; targetLanguage: string; baseLanguage: string },
  errors: Issue[],
): void {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const t of tips) {
    const invalid = (itemId: string, message: string) =>
      errors.push({ code: 'TIP_INVALID', unitId: t.unitId, tipId: t.tipId, itemId, message });
    const text = (id: string, lang: string, role: string) => {
      const raw = items.get(id);
      if (!raw) return undefined; // ITEM_NOT_FOUND is reported when packed
      if (raw.kind !== 'text' || raw.languageCode !== lang || typeof raw.text !== 'string') {
        invalid(id, `${role} must be ${lang} text`);
        return undefined;
      }
      return raw.text;
    };
    text(t.titleItemId, langs.baseLanguage, 'title');
    for (const b of t.blocks) {
      if (b.kind === 'explanation') {
        const body = text(b.itemId, langs.baseLanguage, 'explanation');
        const n = body === undefined ? 0 : [...segmenter.segment(body)].length;
        if (n > TIP_EXPLANATION_MAX_GRAPHEMES) {
          invalid(b.itemId, `${n} grapheme clusters > ${TIP_EXPLANATION_MAX_GRAPHEMES}`);
        }
      } else {
        text(b.itemId, langs.targetLanguage, 'example');
        if (b.audioItemId) {
          const audio = items.get(b.audioItemId);
          if (audio && audio.kind !== 'audio')
            invalid(b.audioItemId, 'audio must be an audio item');
        }
      }
    }
  }
}

/** FR-004: warn when a unit's exercise mix doesn't follow its stage. */
function stageMixWarning(
  unitId: string,
  stage: string,
  types: ExerciseType[],
  warnings: Issue[],
): void {
  if (!types.length || stage === 'mixed') return;
  const recognitionShare = types.filter((t) => demandOf(t) === 'recognition').length / types.length;
  if (stage === 'recognition' && recognitionShare < 0.5) {
    warnings.push({
      code: 'STAGE_MIX',
      unitId,
      message: `recognition unit, but ${pct(1 - recognitionShare)} of exercises are recall or production`,
    });
  }
  if (stage === 'production' && recognitionShare > 0.5) {
    warnings.push({
      code: 'STAGE_MIX',
      unitId,
      message: `production unit, but ${pct(recognitionShare)} of exercises are recognition`,
    });
  }
}

/** Assigns versions (unchanged content keeps its version), signs and writes every pack. Each
 * pack is written to a staging directory and renamed into place. */
function writePacks(opts: BuildOptions, planned: PlannedPack[]): BuiltPack[] {
  const versionsPath = path.join(opts.courseDir, VERSIONS_FILE);
  const versions: { packs: Record<string, { version: number; contentHash: string }> } = existsSync(
    versionsPath,
  )
    ? JSON.parse(readFileSync(versionsPath, 'utf8'))
    : { packs: {} };
  const builtAt = (opts.now ?? (() => new Date()))()
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');

  mkdirSync(opts.outDir, { recursive: true });
  const built = planned.map((p) => {
    const prev = versions.packs[p.packId];
    const packVersion =
      prev?.contentHash === p.contentHash ? prev.version : (prev?.version ?? 0) + 1;
    versions.packs[p.packId] = { version: packVersion, contentHash: p.contentHash };

    const manifest = packManifestSchema.parse({
      ...p.manifestBase,
      packVersion,
      builtAt,
      releaseKeyId: opts.signingKey.keyId,
    });
    const name = `${p.packId}@${packVersion}`;
    const staging = path.join(opts.outDir, `.staging-${name}-${randomUUID()}`);
    for (const [rel, bytes] of p.files) {
      mkdirSync(path.dirname(path.join(staging, rel)), { recursive: true });
      writeFileSync(path.join(staging, rel), bytes);
    }
    writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    writeFileSync(
      path.join(staging, 'manifest.sig'),
      signManifest(manifest, opts.signingKey.secretKey),
    );
    const dir = path.join(opts.outDir, name);
    rmSync(dir, { recursive: true, force: true });
    renameSync(staging, dir);
    return {
      packId: p.packId,
      packVersion,
      lessonId: p.lessonId,
      dir,
      totalBytes: manifest.totalBytes,
    };
  });
  writeFileSync(versionsPath, JSON.stringify(versions, null, 2) + '\n');
  return built;
}

/** Writes the standalone signed outline (T190; contracts/lesson-pack.md "Course outline file") to
 * `<outDir>/outlines/<courseId>@<courseVersion>/`: the same outline the packs carry in
 * course-config.json, signed with the same key, published with the packs. */
function writeOutline(
  opts: BuildOptions,
  courseId: string,
  outline: ReturnType<typeof courseOutlineFrom>,
  canDoItems: readonly ContentItem[],
): void {
  const builtAt = (opts.now ?? (() => new Date()))()
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
  const file = outlineFileSchema.parse({
    outlineFormat: 1,
    courseId,
    releaseKeyId: opts.signingKey.keyId,
    builtAt,
    outline,
    items: canDoItems.map((i) => ({ itemId: i.itemId, version: i.version, status: 'approved' })),
  });
  const name = `${courseId}@${outline.courseVersion}`;
  const root = path.join(opts.outDir, 'outlines');
  const staging = path.join(root, `.staging-${name}-${randomUUID()}`);
  mkdirSync(staging, { recursive: true });
  writeFileSync(path.join(staging, 'outline.json'), JSON.stringify(file, null, 2) + '\n');
  writeFileSync(path.join(staging, 'outline.sig'), signManifest(file, opts.signingKey.secretKey));
  const dir = path.join(root, name);
  rmSync(dir, { recursive: true, force: true });
  renameSync(staging, dir);
}

function schemaIssue(i: { message: string; path: PropertyKey[] }, ctx: Where): Issue {
  return {
    code: 'SCHEMA_INVALID',
    ...ctx,
    message: `${i.path.map(String).join('.')}: ${i.message}`,
  };
}

const json = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const pct = (x: number) => `${Math.round(x * 100)}%`;

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export const packBuildCommand: Command = {
  name: 'pack build',
  summary: 'Build signed lesson packs from approved items only.',
  usage:
    'soro pack build --course <id> [--env dev|prod] [--spine <file>] [--out <dir>] [--content <dir>] [--courses <dir>]',
  options: {
    course: { type: 'string' },
    spine: { type: 'string' },
    env: { type: 'string', default: 'dev' },
    out: { type: 'string' },
    content: { type: 'string' },
    courses: { type: 'string' },
  },
  async run(values, ctx) {
    const env = values.env;
    if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
    if (typeof values.course !== 'string') throw new UsageError('--course is required');
    const root = contentRoot(values, ctx);
    const courseDir = findCourseDir(root, values.course, coursesRoot(values, ctx));
    if (!courseDir) return failed('COURSE_NOT_FOUND', `no course ${values.course} under ${root}`);
    const spine = spineFile(values, ctx, courseDir);

    const signingKey = env === 'prod' ? releaseSigningKey(ctx) : devSigningKey(ctx, true);
    if (!signingKey) {
      return failed('SIGNING_KEY_MISSING', 'set SORO_RELEASE_SIGNING_KEY and SORO_RELEASE_KEY_ID');
    }
    const result = await buildPacks({
      courseDir,
      outDir: packsOutDir(values, ctx, env),
      env,
      signingKey,
      contentRoot: root,
      fixturesRoot: path.join(root, 'fixtures'),
      ...(spine.ok ? { spineFile: spine.file } : {}),
      ...(env === 'prod' ? { releaseKeys: readReleaseKeys(root) } : {}),
    });
    return {
      ok: result.ok,
      data: { packs: result.packs.map((p) => ({ ...p, dir: path.relative(ctx.repoRoot, p.dir) })) },
      errors: result.errors,
      warnings: result.warnings,
    };
  },
};
