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
import { lessonSchema } from './course.ts';
import { exerciseSchema } from './exercise.ts';
import { contentItemSchema } from './item.ts';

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

/** `course-config.json`, copied from `ai/config/routing.json` at build time and signed as a pack
 * file, so the app knows the speech source offline (research A11). */
export const courseConfigSchema = z.strictObject({
  courseId: idSchema,
  speech: z.record(languageCodeSchema, speechRouteSchema),
});
export type CourseConfig = z.infer<typeof courseConfigSchema>;
