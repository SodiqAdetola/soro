// The installed course, read from verified packs (T059, T061). Every pack is read through
// verifyPack (reader.ts), and anything that fails is left out. The course outline and the
// profiles come from the signed course-config.json; with several packs of a course installed,
// the outline with the newest course version wins, and a verified outline fetched when online
// (T190, outline.ts) wins when it is newer still.
import type { CourseOutline, SpeechRoute, TrustedKey, VerifiedPack } from '@soro/content-schema';
import { loadProfile, type LanguageProfile } from '@soro/engine';
import type { Db } from '../db/index.ts';
import { resolvePackDir, type DocumentsFolder } from './locations.ts';
import { isNewerVersion as newer, storedOutline } from './outline.ts';
import { readInstalledPack, type PackFileSource } from './reader.ts';
import { appTrustedKeys } from './trusted-keys.ts';

export type InstalledLesson = { pack: VerifiedPack; dir: string };

/** Resolves a media item's file inside an installed pack directory. */
export const mediaUriIn =
  (dir: string) =>
  (item: { mediaPath?: string | undefined }): string | undefined =>
    item.mediaPath ? `${dir.replace(/\/$/, '')}/${item.mediaPath}` : undefined;

export type InstalledCourse = {
  courseId: string;
  outline: CourseOutline;
  /** The target language's profile, from course-config.json. */
  profile: LanguageProfile;
  /** The base language's profile, for typed base-language answers. */
  baseProfile: LanguageProfile;
  speech: SpeechRoute;
  /** False when the language has no text-to-speech provider (T234): lessons start with
   * listening skipped, and the listening setting is hidden. */
  audio: boolean;
  /** Installed and verified lessons, by lesson ID. */
  lessons: ReadonlyMap<string, InstalledLesson>;
  /** The device's withdrawn items (FR-013): never presented, including outline can-do text. */
  withdrawn: ReadonlySet<string>;
};

export type ContentDeps = {
  db: Db;
  /** Reads pack files; recorded locations are resolved against its documents folder (T302). */
  source: PackFileSource & DocumentsFolder;
  trustedKeys?: readonly TrustedKey[];
};

type PackRow = { pack_id: string; path: string };

/** Reads and verifies every installed pack. The course screen uses this; verifying every pack on
 * each visit is fine for the dev seed, and the pack manager (T077) should keep it fast. */
export async function loadInstalledCourses(deps: ContentDeps): Promise<InstalledCourse[]> {
  const rows = await deps.db.getAllAsync<PackRow>(
    'SELECT pack_id, path FROM packs ORDER BY pack_id',
  );
  return coursesFrom(deps, rows);
}

async function coursesFrom(deps: ContentDeps, rows: PackRow[]): Promise<InstalledCourse[]> {
  const withdrawn = new Set(
    (await deps.db.getAllAsync<{ item_id: string }>('SELECT item_id FROM withdrawn_items')).map(
      (w) => w.item_id,
    ),
  );
  const trustedKeys = deps.trustedKeys ?? appTrustedKeys();
  const courses = new Map<string, InstalledCourse & { lessons: Map<string, InstalledLesson> }>();
  for (const row of rows) {
    const dir = resolvePackDir(deps.source, row.path);
    const r = await readInstalledPack(dir, {
      source: deps.source,
      withdrawnItemIds: withdrawn,
      trustedKeys,
    });
    if (!r.ok || !r.pack.courseConfig) continue;
    const config = r.pack.courseConfig;
    const profile = loadProfile(config.language.profile);
    const baseProfile = loadProfile(config.baseLanguage.profile);
    if (!profile.ok || !baseProfile.ok) continue;
    const lesson: InstalledLesson = { pack: r.pack, dir };
    const existing = courses.get(config.courseId);
    if (!existing) {
      courses.set(config.courseId, {
        courseId: config.courseId,
        outline: config.outline,
        profile: profile.value,
        baseProfile: baseProfile.value,
        speech: config.language.speech,
        audio: config.language.audio !== false,
        lessons: new Map([[r.pack.lesson.lesson.lessonId, lesson]]),
        withdrawn,
      });
      continue;
    }
    existing.lessons.set(r.pack.lesson.lesson.lessonId, lesson);
    if (newer(config.outline.courseVersion, existing.outline.courseVersion)) {
      Object.assign(existing, {
        outline: config.outline,
        profile: profile.value,
        baseProfile: baseProfile.value,
        speech: config.language.speech,
        audio: config.language.audio !== false,
      });
    }
  }
  for (const course of courses.values()) {
    const fetched = await storedOutline({ db: deps.db, trustedKeys }, course.courseId);
    if (fetched && newer(fetched.outline.courseVersion, course.outline.courseVersion)) {
      course.outline = fetched.outline;
    }
  }
  return [...courses.values()];
}

export async function loadInstalledLesson(
  deps: ContentDeps,
  lessonId: string,
): Promise<{ course: InstalledCourse; lesson: InstalledLesson } | undefined> {
  // packId is `<courseId>.<unitId>.<lessonId>`: only packs ending in the lesson ID can hold it.
  const rows = (
    await deps.db.getAllAsync<PackRow>('SELECT pack_id, path FROM packs ORDER BY pack_id')
  ).filter((r) => r.pack_id.endsWith(`.${lessonId}`));
  for (const course of await coursesFrom(deps, rows)) {
    const lesson = course.lessons.get(lessonId);
    if (lesson) return { course, lesson };
  }
  return undefined;
}

/** Whether a pack for the lesson is installed (the runner verifies it when it is opened). */
export async function isLessonInstalled(db: Db, lessonId: string): Promise<boolean> {
  const rows = await db.getAllAsync<PackRow>('SELECT pack_id, path FROM packs');
  return rows.some((r) => r.pack_id.endsWith(`.${lessonId}`));
}

/** Whether any installed course has audio (T234). With no course installed this is true, so the
 * listening setting is hidden only when every installed course is in a language with no
 * text-to-speech provider. */
export async function anyCourseHasAudio(deps: ContentDeps): Promise<boolean> {
  const courses = await loadInstalledCourses(deps);
  return courses.length === 0 || courses.some((c) => c.audio);
}
