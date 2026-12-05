// Lesson pack manifest, pack lesson file and course configuration (contracts/lesson-pack.md;
// data-model.md "LessonPack" and "Speech routing").
import { z } from 'zod';
import {
  idSchema,
  isoDateTimeSchema,
  languageCodeSchema,
  nfcStringSchema,
  semverSchema,
  sha256HexSchema,
  speechSourceSchema,
} from './common.ts';
import {
  cefrLevelSchema,
  checkCourseIds,
  lessonSchema,
  unitStageSchema,
  type Course,
} from './course.ts';
import { exerciseSchema } from './exercise.ts';
import { contentItemSchema } from './item.ts';
import { learningItemSchema } from './learning-item.ts';
import { languageProfileSchema } from './profile.ts';
import {
  bandSchema,
  jumpAheadSettingsSchema,
  sectionReviewSettingsSchema,
  type Spine,
} from './spine.ts';
import { tipSchema } from './tip.ts';

export const PACK_FORMAT = 1;
export const PACK_MAX_BYTES = 3 * 1024 * 1024;
export const PACK_WARN_BYTES = 2.5 * 1024 * 1024;

/** A relative path inside a pack: no absolute paths, no `..`, no backslashes. */
export const packPathSchema = z
  .string()
  .min(1)
  .refine(
    (p) =>
      !p.startsWith('/') &&
      !p.includes('\\') &&
      !p.split('/').some((s) => s === '..' || s === '.' || s === ''),
    {
      message: 'unsafePath',
    },
  );

export const packFileSchema = z.strictObject({
  path: packPathSchema,
  sha256: sha256HexSchema,
  bytes: z.int().min(0),
});

export const packItemSchema = z.strictObject({
  itemId: idSchema,
  version: z.int().min(1),
  /** Only approved items can be in a pack (Principle IV). */
  status: z.literal('approved'),
  origin: z.enum(['aiDrafted', 'humanAuthored', 'aiSynthesized']),
  /** The policy version the item was approved under (FR-064). */
  policy: z.strictObject({ policyId: z.string().min(1), policyVersion: z.int().min(1) }),
});

export const packManifestSchema = z
  .strictObject({
    packFormat: z.literal(PACK_FORMAT),
    packId: idSchema,
    packVersion: z.int().min(1),
    courseId: idSchema,
    lessonId: idSchema,
    profile: z.strictObject({ languageCode: languageCodeSchema, version: semverSchema }),
    builtAt: isoDateTimeSchema,
    releaseKeyId: z.string().min(1),
    totalBytes: z.int().min(0),
    files: z.array(packFileSchema).min(1),
    items: z.array(packItemSchema),
  })
  .refine((m) => new Set(m.files.map((f) => f.path)).size === m.files.length, {
    message: 'duplicateFile',
    path: ['files'],
  })
  .refine((m) => m.files.some((f) => f.path === 'lesson.json'), {
    message: 'lessonFileMissing',
    path: ['files'],
  })
  .refine((m) => m.files.reduce((n, f) => n + f.bytes, 0) === m.totalBytes, {
    message: 'totalBytesMismatch',
    path: ['totalBytes'],
  });

export type PackManifest = z.infer<typeof packManifestSchema>;
export type PackFile = z.infer<typeof packFileSchema>;

/** `lesson.json` inside a pack: the lesson, its exercises (plus their replacements), the
 * learning items they practise, its unit's Tips, and every item all of these use. */
export const packLessonSchema = z.strictObject({
  lesson: lessonSchema,
  exercises: z.array(exerciseSchema).min(1),
  items: z.array(contentItemSchema),
  learningItems: z.array(learningItemSchema),
  tips: z.array(tipSchema),
});
export type PackLesson = z.infer<typeof packLessonSchema>;

export const speechRouteSchema = z.strictObject({
  source: speechSourceSchema,
  locale: z.string().min(1).optional(),
  onDeviceOnly: z.boolean().optional(),
});
export type SpeechRoute = z.infer<typeof speechRouteSchema>;

/** A unit's can-do statement, copied from its approved item; the item is listed in the
 * manifest so the one signature covers it (contracts/lesson-pack.md; amended 2026-11-29). */
export const outlineCanDoSchema = z.strictObject({
  itemId: idSchema,
  version: z.int().min(1),
  text: nfcStringSchema.min(1),
});

export const outlineUnitSchema = z.strictObject({
  unitId: idSchema,
  order: z.int().min(1),
  stage: unitStageSchema,
  canDo: outlineCanDoSchema,
  /** The unit's scenario, copied from its approved item like `canDo` (FR-088; T263). Absent in
   * outlines built before T263. */
  scenario: outlineCanDoSchema.optional(),
  /** The spine unit it teaches, and its points (FR-087, FR-100). Absent before T263. */
  spineUnitId: idSchema.optional(),
  points: z.int().min(1).optional(),
  /** The unit's Tips, so the course screen can offer them before any lesson is installed. */
  tipIds: z.array(idSchema),
  /** The guidebook's key phrases (FR-094), and the review node, which is the last of `lessons`
   * (FR-093). Absent in outlines built before T271. */
  keyPhraseIds: z.array(idSchema).optional(),
  reviewLessonId: idSchema.optional(),
  lessons: z.array(idSchema).min(1),
});

export const outlineSectionSchema = z
  .strictObject({
    sectionId: idSchema,
    order: z.int().min(1),
    cefrLevel: cefrLevelSchema,
    /** The jump-ahead test (FR-102) and the section review node (FR-103). Absent in outlines
     * built before T271. */
    jumpAheadLessonId: idSchema.optional(),
    reviewLessonId: idSchema.optional(),
    units: z.array(outlineUnitSchema).min(1),
  })
  .refine((s) => new Set(s.units.map((u) => u.order)).size === s.units.length, {
    message: 'duplicateOrder',
    path: ['units'],
  });

/** The whole course: sections in order with their level, units with their stage, can-do text,
 * Tips and lesson IDs in order (from course.json). `cefrRef` is never included. */
export const courseOutlineSchema = z
  .strictObject({
    courseVersion: semverSchema,
    sections: z.array(outlineSectionSchema).min(1),
    /** The spine's settings, so scores, milestones and tests work offline (FR-100 to FR-103;
     * T263). Absent in outlines built before T263. */
    spine: z
      .strictObject({
        bands: z.array(bandSchema).min(1),
        jumpAhead: jumpAheadSettingsSchema,
        sectionReview: sectionReviewSettingsSchema,
      })
      .optional(),
  })
  .superRefine((o, ctx) => checkCourseIds(o.sections, ctx));
export type CourseOutline = z.infer<typeof courseOutlineSchema>;

/** The standalone signed outline published with the packs (T190; contracts/lesson-pack.md
 * "Course outline file"): `outline.json`, signed in `outline.sig` like a manifest. When online the
 * app uses it if it is newer than the outline inside its installed packs. `items` lists every
 * can-do item the outline carries, at its version, as a manifest does. */
export const OUTLINE_FORMAT = 1;
export const outlineFileSchema = z.strictObject({
  outlineFormat: z.literal(OUTLINE_FORMAT),
  courseId: idSchema,
  releaseKeyId: z.string().min(1),
  builtAt: z.string(),
  outline: courseOutlineSchema,
  items: z.array(
    z.strictObject({ itemId: idSchema, version: z.int().min(1), status: z.literal('approved') }),
  ),
});
export type OutlineFile = z.infer<typeof outlineFileSchema>;
export type OutlineUnit = z.infer<typeof outlineUnitSchema>;
export type OutlineSection = z.infer<typeof outlineSectionSchema>;

/** The outline for a course: its sections and units in course.json order, with each unit's
 * can-do and scenario text copied from their items, its spine unit and points, and the spine's
 * settings. `cefrRef` is left out. Used by `soro pack build`. */
export function courseOutlineFrom(
  course: Pick<Course, 'version' | 'sections'>,
  canDo: (itemId: string) => { version: number; text: string } | undefined,
  spine?: Pick<Spine, 'sections' | 'settings'>,
): CourseOutline {
  const points = new Map(
    (spine?.sections ?? []).flatMap((s) => s.units.map((u) => [u.spineUnitId, u.points] as const)),
  );
  const copy = (itemId: string) => {
    const item = canDo(itemId);
    return { itemId, version: item?.version ?? 1, text: item?.text ?? '-' };
  };
  return {
    courseVersion: course.version,
    ...(spine
      ? {
          spine: {
            bands: spine.settings.bands,
            jumpAhead: spine.settings.jumpAhead,
            sectionReview: spine.settings.sectionReview,
          },
        }
      : {}),
    sections: course.sections.map((s) => ({
      sectionId: s.sectionId,
      order: s.order,
      cefrLevel: s.cefrLevel,
      ...(s.jumpAheadLessonId ? { jumpAheadLessonId: s.jumpAheadLessonId } : {}),
      reviewLessonId: s.reviewLessonId,
      units: s.units.map((u) => {
        const p = points.get(u.spineUnitId);
        return {
          unitId: u.unitId,
          order: u.order,
          stage: u.stage,
          canDo: copy(u.canDoItemId),
          scenario: copy(u.scenarioItemId),
          spineUnitId: u.spineUnitId,
          ...(p !== undefined ? { points: p } : {}),
          tipIds: u.tipIds,
          keyPhraseIds: u.keyPhraseIds,
          reviewLessonId: u.reviewLessonId,
          lessons: u.lessons,
        };
      }),
    })),
  };
}

/** `course-config.json`, signed as a pack file so the app has everything it needs offline
 * (research A11; contracts/lesson-pack.md). It carries the target language's profile and speech
 * route, and the base language's profile, used to grade typed base-language answers (decided
 * 2026-11-28). The target profile must be the one `manifest.profile` names. */
export const courseConfigSchema = z.strictObject({
  courseId: idSchema,
  language: z.strictObject({
    profile: languageProfileSchema,
    speech: speechRouteSchema,
    /** False when the bundle's `tts.json` provider is "none" (T234): the course has no audio, so
     * every lesson starts with listening skipped. Absent in older configs, which had audio. */
    audio: z.boolean().default(true),
  }),
  baseLanguage: z.strictObject({ profile: languageProfileSchema }),
  /** The whole course outline, so the course screen works offline (FR-005; T059). When online,
   * a newer standalone outline may replace it (T190). */
  outline: courseOutlineSchema,
});
export type CourseConfig = z.infer<typeof courseConfigSchema>;
