// `GET /session` and `GET /courses` (spec 002 T028; contracts/local-api.md "Session and
// dashboard"). The session is the caller's own (data-model.md `Session`); courses are those on
// disk in the courses root whose target language is one of the caller's (FR-002).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { operation } from '../operation.ts';

export type CourseSummary = {
  courseId: string;
  targetLanguage: string;
  baseLanguage: string;
  version: string;
};

/** Every course in the courses root (one directory with a course.json each). */
export function coursesOnDisk(courses: string | undefined): CourseSummary[] {
  if (!courses || !existsSync(courses)) return [];
  const out: CourseSummary[] = [];
  for (const e of readdirSync(courses, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const file = path.join(courses, e.name, 'course.json');
    if (!existsSync(file)) continue;
    try {
      const c = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      if (
        typeof c.courseId === 'string' &&
        typeof c.targetLanguage === 'string' &&
        typeof c.baseLanguage === 'string'
      ) {
        out.push({
          courseId: c.courseId,
          targetLanguage: c.targetLanguage,
          baseLanguage: c.baseLanguage,
          version: typeof c.version === 'string' ? c.version : '',
        });
      }
    } catch {
      // not a course
    }
  }
  return out.sort((a, b) => a.courseId.localeCompare(b.courseId));
}

export const sessionOperations = [
  operation({
    method: 'GET',
    path: '/session',
    gateway: 'R',
    handle: async ({ session }) => ({ ok: true, data: session, errors: [], warnings: [] }),
  }),
  operation({
    method: 'GET',
    path: '/courses',
    gateway: 'R',
    handle: async ({ session, config }) => ({
      ok: true,
      data: coursesOnDisk(config.roots.courses).filter((c) =>
        session.languages.includes(c.targetLanguage),
      ),
      errors: [],
      warnings: [],
    }),
  }),
];
