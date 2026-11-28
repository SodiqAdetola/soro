// Lesson pack manifest, pack lesson file and course configuration (contracts/lesson-pack.md;
// data-model.md "LessonPack" and "Speech routing").
import { z } from 'zod';
import {
  idSchema,
  isoDateTimeSchema,
  languageCodeSchema,
  semverSchema,
  sha256HexSchema,
} from './common.ts';
import { lessonSchema, unitSchema } from './course.ts';
import { exerciseSchema } from './exercise.ts';
import { contentItemSchema } from './item.ts';
import { languageProfileSchema } from './profile.ts';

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
  origin: z.enum(['aiDrafted', 'humanAuthored']),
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

/** `lesson.json` inside a pack: the lesson, its exercises and the items they use. */
export const packLessonSchema = z.strictObject({
  lesson: lessonSchema,
  exercises: z.array(exerciseSchema).min(1),
  items: z.array(contentItemSchema),
});
export type PackLesson = z.infer<typeof packLessonSchema>;

export const speechSourceSchema = z.enum([
  'platform',
  'gatewayTranscribe',
  'gatewayVerify',
  'none',
]);
export type SpeechSourceKind = z.infer<typeof speechSourceSchema>;

export const speechRouteSchema = z.strictObject({
  source: speechSourceSchema,
  locale: z.string().min(1).optional(),
  onDeviceOnly: z.boolean().optional(),
});
export type SpeechRoute = z.infer<typeof speechRouteSchema>;

/** Units in order, each with its stage and lesson IDs in order (from course.json). */
export const courseOutlineSchema = z
  .strictObject({ courseVersion: semverSchema, units: z.array(unitSchema).min(1) })
  .refine((o) => new Set(o.units.map((u) => u.order)).size === o.units.length, {
    message: 'duplicateOrder',
    path: ['units'],
  })
  .refine((o) => new Set(o.units.map((u) => u.unitId)).size === o.units.length, {
    message: 'duplicateUnit',
    path: ['units'],
  });
export type CourseOutline = z.infer<typeof courseOutlineSchema>;

/** `course-config.json`, signed as a pack file so the app has everything it needs offline
 * (research A11; contracts/lesson-pack.md). It carries the target language's profile and speech
 * route, and the base language's profile, used to grade typed base-language answers (decided
 * 2026-11-28). The target profile must be the one `manifest.profile` names. */
export const courseConfigSchema = z.strictObject({
  courseId: idSchema,
  language: z.strictObject({ profile: languageProfileSchema, speech: speechRouteSchema }),
  baseLanguage: z.strictObject({ profile: languageProfileSchema }),
  /** The whole course outline, so the course screen works offline (FR-005; T059). When online,
   * a newer standalone outline may replace it (T190). */
  outline: courseOutlineSchema,
});
export type CourseConfig = z.infer<typeof courseConfigSchema>;
