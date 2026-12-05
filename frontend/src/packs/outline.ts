// The latest course outline (T190; decided 2026-11-28; contracts/lesson-pack.md "Course outline
// file"). When online, the app asks `latest_outline(courseId)`; if that version is newer than what
// it has, it fetches `outline.json` and `outline.sig` through `pack-download-url`, verifies them
// with the release keys (the same rule as pack manifests), and stores them in `fetched_outlines`.
// `loadInstalledCourses` re-verifies the stored file on every read and uses it when it is newer
// than the outline inside the installed packs, so newly added lessons appear before they are
// downloaded. Offline, or when anything fails, the pack outline is used (Phase 3, T059).
import { verifyOutlineFile, type OutlineFile, type TrustedKey } from '@soro/content-schema';
import type { Db } from '../db/index.ts';

export interface OutlineRemote {
  latestOutline(courseId: string): Promise<{ courseId: string; courseVersion: string } | null>;
  signUrls(
    target: { courseId: string; courseVersion: string },
    paths: readonly string[],
  ): Promise<Record<string, string>>;
  fetchText(url: string): Promise<string>;
}

export type OutlineDeps = { db: Db; trustedKeys: readonly TrustedKey[] };

const semver = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number);
/** Whether version `a` is newer than `b` (major.minor.patch, numerically). */
export function isNewerVersion(a: string, b: string): boolean {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** The stored outline for a course, if it still verifies with today's trusted keys. */
export async function storedOutline(
  deps: OutlineDeps,
  courseId: string,
): Promise<OutlineFile | undefined> {
  const row = await deps.db.getFirstAsync<{ file: string; sig: string }>(
    'SELECT file, sig FROM fetched_outlines WHERE course_id = ?',
    courseId,
  );
  if (!row) return undefined;
  try {
    const r = verifyOutlineFile(JSON.parse(row.file), row.sig, deps.trustedKeys);
    return r.ok && r.value.courseId === courseId ? r.value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Fetches the course's latest outline if it is newer than both `installedVersion` (the outline in
 * use, from the installed packs or an earlier fetch) and anything stored.
 * Returns `updated`, `current` (nothing newer), `refused` (did not verify; nothing stored) or
 * `offline` (the backend could not be reached).
 */
export async function refreshOutline(
  deps: OutlineDeps,
  remote: OutlineRemote,
  courseId: string,
  installedVersion: string,
): Promise<'updated' | 'current' | 'refused' | 'offline'> {
  let latest: { courseVersion: string } | null;
  try {
    latest = await remote.latestOutline(courseId);
  } catch {
    return 'offline';
  }
  if (!latest) return 'current';
  const stored = await storedOutline(deps, courseId);
  const have = [installedVersion, stored?.outline.courseVersion].filter((v): v is string => !!v);
  if (have.some((v) => !isNewerVersion(latest.courseVersion, v))) return 'current';

  let json: string;
  let sig: string;
  try {
    const target = { courseId, courseVersion: latest.courseVersion };
    const urls = await remote.signUrls(target, ['outline.json', 'outline.sig']);
    [json, sig] = await Promise.all([
      remote.fetchText(urls['outline.json']!),
      remote.fetchText(urls['outline.sig']!),
    ]);
  } catch {
    return 'offline';
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return 'refused';
  }
  const r = verifyOutlineFile(parsed, sig, deps.trustedKeys);
  if (
    !r.ok ||
    r.value.courseId !== courseId ||
    r.value.outline.courseVersion !== latest.courseVersion
  ) {
    return 'refused';
  }
  await deps.db.runAsync(
    'INSERT INTO fetched_outlines (course_id, course_version, file, sig) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT (course_id) DO UPDATE SET course_version = excluded.course_version, ' +
      'file = excluded.file, sig = excluded.sig',
    courseId,
    latest.courseVersion,
    json,
    sig,
  );
  return 'updated';
}
