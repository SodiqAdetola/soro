// Checks shared by the bridge's operations.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { refuse, requireLanguage, type Refusal, type Session } from '../auth.ts';
import type { ApiResult } from '../server.ts';
import type { BridgeConfig } from '../operation.ts';

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const asResult = (r: Refusal): ApiResult => ({ status: r.status, body: r.outcome });

/** The course in the courses root, if the caller reviews its language (FR-002). */
export function courseFor(
  config: BridgeConfig,
  session: Session,
  courseId: string,
):
  | { ok: true; dir: string; targetLanguage: string; baseLanguage: string }
  | { ok: false; result: ApiResult } {
  const root = config.roots.courses;
  const file = root && ID.test(courseId) ? path.join(root, courseId, 'course.json') : undefined;
  if (!file || !existsSync(file)) {
    return { ok: false, result: asResult(refuse(404, 'COURSE_NOT_FOUND', courseId)) };
  }
  const course = JSON.parse(readFileSync(file, 'utf8')) as {
    targetLanguage?: string;
    baseLanguage?: string;
  };
  const refused = requireLanguage(session, course.targetLanguage ?? '');
  if (refused) return { ok: false, result: asResult(refused) };
  return {
    ok: true,
    dir: path.dirname(file),
    targetLanguage: course.targetLanguage!,
    baseLanguage: course.baseLanguage ?? '',
  };
}
