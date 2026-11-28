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
  PACK_FORMAT,
  PACK_MAX_BYTES,
  PACK_WARN_BYTES,
  canonicalJson,
  contentItemSchema,
  courseConfigSchema,
  courseSchema,
  exerciseItemRefs,
  exerciseSchema,
  isAudioDependent,
  isNfc,
  isRecognition,
  languageProfileSchema,
  lessonSchema,
  modalityOf,
  packLessonSchema,
  packManifestSchema,
  publicKeyFor,
  signManifest,
  speechRouteSchema,
  type ContentItem,
  type Exercise,
  type ExerciseType,
  type LanguageProfile,
  type Lesson,
  type PackManifest,
  type ReleaseKeys,
} from '@soro/content-schema';
import { UsageError, failed, type Command } from '../lib/command.ts';
import type { Issue, Where } from '../lib/issues.ts';
import {
  contentRoot,
  findCourseDir,
  packsOutDir,
  readReleaseKeys,
  readRouting,
} from '../lib/paths.ts';
import { devSigningKey, releaseSigningKey } from '../lib/signing-key.ts';

export type BuildEnv = 'dev' | 'prod';

export type BuildOptions = {
  /** The course directory: course.json, lessons.json, exercises.json, items.json, media/. */
  courseDir: string;
  /** Packs are written to `<outDir>/<packId>@<packVersion>/`. */
  outDir: string;
  env: BuildEnv;
  signingKey: { keyId: string; secretKey: string };
  profilesDir: string;
  /** The parsed `ai/config/routing.json`; only `speech` is used (research A11). */
  routing: { speech?: Record<string, unknown> };
  /** Nothing under this directory may be built with `--env prod` (T036). */
  fixturesRoot: string;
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
  if (errors.some((e) => e.code === 'COURSE_FILE_INVALID')) return done();

  const course = courseSchema.safeParse(courseRaw);
  if (!course.success) {
    for (const i of course.error.issues) errors.push(schemaIssue(i, { path: 'course.json' }));
    return done();
  }
  const { courseId, targetLanguage, baseLanguage, units, version: courseVersion } = course.data;

  // Both profiles travel in the signed course-config.json: the target's to grade and display
  // target text, the base language's to grade typed base-language answers (decided 2026-11-28).
  const readProfile = (code: string): LanguageProfile | undefined => {
    try {
      return languageProfileSchema.parse(
        JSON.parse(readFileSync(path.join(opts.profilesDir, `${code}.json`), 'utf8')),
      );
    } catch {
      errors.push({ code: 'PROFILE_INVALID', message: `no valid profile for ${code}` });
      return undefined;
    }
  };
  const targetProfile = readProfile(targetLanguage);
  const baseProfile = readProfile(baseLanguage);
  const profileVersion = targetProfile?.version ?? '';

  const byId = (list: unknown, key: string) =>
    new Map((Array.isArray(list) ? (list as Raw[]) : []).map((x) => [String(x[key]), x]));
  const lessons = byId(lessonsRaw, 'lessonId');
  const exercises = byId(exercisesRaw, 'exerciseId');
  const items = byId(itemsRaw, 'itemId');

  const speechRoute = speechRouteSchema.safeParse(
    opts.routing.speech?.[targetLanguage] ?? { source: 'none' },
  );
  if (!speechRoute.success)
    errors.push({ code: 'ROUTING_INVALID', message: `speech.${targetLanguage}` });
  // Without both profiles the build has already failed; the other rules still run so every
  // problem is reported at once, and nothing is written.
  const courseConfigBytes =
    targetProfile && baseProfile
      ? json(
          courseConfigSchema.parse({
            courseId,
            language: {
              profile: targetProfile,
              speech: speechRoute.success ? speechRoute.data : { source: 'none' },
            },
            baseLanguage: { profile: baseProfile },
            outline: { courseVersion, units },
          }),
        )
      : new Uint8Array();

  const planned: PlannedPack[] = [];
  for (const unit of units) {
    const unitTypes: ExerciseType[] = [];
    for (const lessonId of unit.lessons) {
      const ctx = { unitId: unit.unitId, lessonId };
      const lessonRaw = lessons.get(lessonId);
      if (!lessonRaw) {
        errors.push({ code: 'LESSON_NOT_FOUND', ...ctx });
        continue;
      }
      const lesson = checkLesson(lessonRaw, unit.unitId, ctx, errors);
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
        if (lesson.exerciseIds.includes(exerciseId)) unitTypes.push(ex.type);
        if (ex.replacementExerciseId) queue.push(ex.replacementExerciseId);
      }

      const itemIds = new Set(
        exerciseList.flatMap((e) => [...e.dependsOnItemIds, ...exerciseItemRefs(e)]),
      );
      const files = new Map<string, Uint8Array>();
      const packItems: ContentItem[] = [];
      for (const itemId of [...itemIds].sort()) {
        const item = checkItem(itemId, items, opts.env, { ...ctx, itemId }, errors);
        if (!item) continue;
        if (item.kind === 'text') {
          packItems.push(item);
          continue;
        }
        const media = readMedia(opts.courseDir, item, { ...ctx, itemId }, errors);
        if (!media) continue;
        const packPath = `media/${item.sha256}${path.extname(item.mediaPath!)}`;
        files.set(packPath, media);
        packItems.push({ ...item, mediaPath: packPath });
      }

      const packLesson = packLessonSchema.safeParse({
        lesson,
        exercises: exerciseList,
        items: packItems,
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
      const packId = `${courseId}.${unit.unitId}.${lessonId}`;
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
        items: packItems.map((i) => ({
          itemId: i.itemId,
          version: i.version,
          status: 'approved' as const,
          origin: i.provenance.origin,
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
    stageMixWarning(unit.unitId, unit.stage, unitTypes, warnings);
  }

  if (errors.length) return done();
  return { ok: true, packs: writePacks(opts, planned), errors, warnings };
}

function checkLesson(raw: Raw, unitId: string, ctx: Where, errors: Issue[]): Lesson | undefined {
  const ids = raw.exerciseIds;
  if (Array.isArray(ids) && (ids.length < 10 || ids.length > 15)) {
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
  if (parsed.data.unitId !== unitId) {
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

  const parsed = exerciseSchema.safeParse(raw);
  if (!parsed.success) {
    const covered = new Set(['notNfc', 'accessibleAlternativeRequired', 'replacementRequired']);
    for (const i of parsed.error.issues)
      if (!covered.has(i.message)) errors.push(schemaIssue(i, ctx));
    return undefined;
  }
  return errors.length === before ? parsed.data : undefined;
}

function checkItem(
  itemId: string,
  items: Map<string, Raw>,
  env: BuildEnv,
  ctx: Where,
  errors: Issue[],
): ContentItem | undefined {
  const raw = items.get(itemId);
  if (!raw) {
    errors.push({ code: 'ITEM_NOT_FOUND', ...ctx });
    return undefined;
  }
  const before = errors.length;
  const review = (raw.review ?? {}) as Raw;
  if (!raw.provenance) errors.push({ code: 'NO_PROVENANCE', ...ctx });
  if (raw.withdrawn === true || review.status === 'withdrawn')
    errors.push({ code: 'ITEM_WITHDRAWN', ...ctx });
  else if (review.status !== 'approved') {
    errors.push({ code: 'ITEM_NOT_APPROVED', ...ctx, message: String(review.status) });
  }
  if (typeof raw.text === 'string' && !isNfc(raw.text))
    errors.push({ code: 'TEXT_NOT_NFC', ...ctx });
  if (env === 'prod' && review.reviewerId === FIXTURE_REVIEWER) {
    errors.push({ code: 'FIXTURE_IN_PROD', ...ctx, message: 'approved by the fixture reviewer' });
  }

  const parsed = contentItemSchema.safeParse(raw);
  if (!parsed.success) {
    const covered = (i: { message: string; path: PropertyKey[] }) =>
      i.message === 'notNfc' || i.path[0] === 'provenance' || i.message === 'withdrawnFlagRequired';
    for (const i of parsed.error.issues) if (!covered(i)) errors.push(schemaIssue(i, ctx));
    return undefined;
  }
  return errors.length === before ? parsed.data : undefined;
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

/** FR-004: warn when a unit's exercise mix doesn't follow its stage. */
function stageMixWarning(
  unitId: string,
  stage: string,
  types: ExerciseType[],
  warnings: Issue[],
): void {
  if (!types.length || stage === 'mixed') return;
  const recognitionShare = types.filter(isRecognition).length / types.length;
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
  usage: 'soro pack build --course <id> [--env dev|prod] [--out <dir>] [--content <dir>]',
  options: {
    course: { type: 'string' },
    env: { type: 'string', default: 'dev' },
    out: { type: 'string' },
    content: { type: 'string' },
  },
  async run(values, ctx) {
    const env = values.env;
    if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
    if (typeof values.course !== 'string') throw new UsageError('--course is required');
    const root = contentRoot(values, ctx);
    const courseDir = findCourseDir(root, values.course);
    if (!courseDir) return failed('COURSE_NOT_FOUND', `no course ${values.course} under ${root}`);

    const signingKey = env === 'prod' ? releaseSigningKey(ctx) : devSigningKey(ctx, true);
    if (!signingKey) {
      return failed('SIGNING_KEY_MISSING', 'set SORO_RELEASE_SIGNING_KEY and SORO_RELEASE_KEY_ID');
    }
    const result = await buildPacks({
      courseDir,
      outDir: packsOutDir(values, ctx, env),
      env,
      signingKey,
      profilesDir: path.join(root, 'profiles'),
      routing: readRouting(ctx),
      fixturesRoot: path.join(root, 'fixtures'),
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
