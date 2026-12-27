// pack-download-url (T076; contracts/backend-api.md "Content delivery"; contracts/lesson-pack.md
// "Delivery endpoints"). Returns short-lived signed URLs for the requested files of one released
// pack, or of one course outline (T190). The device asks for `manifest.json` and `manifest.sig`
// first, compares hashes with what it already has, then asks only for the changed files
// (FR-060). Signed Storage URLs honour HTTP Range requests, so a download resumes where it
// stopped (spikes/r06-resumable-download). Any signed-in learner may call it, anonymous ones
// included.
import { z } from 'zod';
import { callerFromRequest, requireRole } from '../_shared/auth.ts';
import { HttpError, json, withErrors } from '../_shared/errors.ts';
import { parseJsonBody } from '../_shared/validate.ts';

export const SIGNED_URL_TTL_SECONDS = 300;

export type PackDownloadDeps = {
  findPack(packId: string, packVersion: number): Promise<{ storagePath: string } | null>;
  findOutline(courseId: string, courseVersion: string): Promise<{ storagePath: string } | null>;
  /** Signed URLs for objects in the `packs` bucket, in the same order as `paths`. */
  signUrls(paths: string[], ttlSeconds: number): Promise<string[]>;
};

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,191}$/);
// Relative file paths inside a pack: segments of safe characters, no `.` or `..` segments.
const relPath = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/)
  .refine((p) => !p.split('/').some((s) => s === '.' || s === '..'));
const paths = z.array(relPath).min(1).max(64);

const bodySchema = z.union([
  z.strictObject({ packId: id, packVersion: z.number().int().min(1), paths }),
  z.strictObject({ courseId: id, courseVersion: z.string().regex(/^\d+\.\d+\.\d+$/), paths }),
]);

export function createPackDownloadUrl(deps: PackDownloadDeps) {
  return withErrors(async (req) => {
    const caller = callerFromRequest(req);
    requireRole(caller, 'learner', 'reviewer', 'admin');
    const body = await parseJsonBody(req, bodySchema);
    const found =
      'packId' in body
        ? await deps.findPack(body.packId, body.packVersion)
        : await deps.findOutline(body.courseId, body.courseVersion);
    if (!found) throw new HttpError('NOT_FOUND');
    const unique = [...new Set(body.paths)];
    const signed = await deps.signUrls(
      unique.map((p) => `${found.storagePath}/${p}`),
      SIGNED_URL_TTL_SECONDS,
    );
    return json({
      urls: Object.fromEntries(unique.map((p, i) => [p, signed[i]])),
      expiresInSeconds: SIGNED_URL_TTL_SECONDS,
    });
  });
}
