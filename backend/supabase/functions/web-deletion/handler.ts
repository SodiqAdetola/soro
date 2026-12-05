// web-deletion (T099, R-17; contracts/backend-api.md `web_deletion_request`; FR-049, SC-018).
// The public endpoint behind the static deletion page (backend/deletion-page/), which Google Play
// requires. It needs no JWT (`verify_jwt = false`):
//   {email}        sends a sign-in code to the address if an account has it. The answer is the
//                  same either way, so the page never reveals whether an account exists;
//   {email, code}  checks the code (proving the learner owns the address), then runs the same
//                  deletion as the app (`delete_identity`, source `web`).
// Both are rate-limited per address with the email-code counters (5 codes per hour, 5 wrong
// attempts per code). Browsers may call it only from the deletion page's origin.
import { z } from 'zod';
import { codeSchema, emailSchema } from '../_shared/email.ts';
import { errorResponse, HttpError, json } from '../_shared/errors.ts';
import { parseJsonBody } from '../_shared/validate.ts';
import { invalidCode } from '../email-code/handler.ts';

export type WebDeletionDeps = {
  hashEmail(email: string): Promise<string>;
  takeRequest(hash: string): Promise<number | null>;
  locked(hash: string): Promise<number | null>;
  recordWrong(hash: string): Promise<void>;
  /** Sends a sign-in code to an existing account; never creates one. */
  sendCode(email: string): Promise<void>;
  /** The account the code signs in to, or null for a wrong, used or expired code. */
  verifyCode(email: string, code: string): Promise<{ id: string; email: string } | null>;
  deleteIdentity(identityId: string, source: 'web'): Promise<void>;
  /** The deletion page's origin, e.g. https://<owner>.github.io. */
  allowedOrigin: string;
};

const bodySchema = z.union([
  z.strictObject({ email: emailSchema }),
  z.strictObject({ email: emailSchema, code: codeSchema }),
]);

export function createWebDeletion(deps: WebDeletionDeps) {
  const cors = (req: Request, res: Response) => {
    if (req.headers.get('origin') === deps.allowedOrigin) {
      res.headers.set('access-control-allow-origin', deps.allowedOrigin);
      res.headers.set('vary', 'origin');
    }
    return res;
  };

  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') {
      const res = new Response(null, { status: 204 });
      if (req.headers.get('origin') === deps.allowedOrigin) {
        res.headers.set('access-control-allow-methods', 'POST');
        res.headers.set('access-control-allow-headers', 'content-type');
        res.headers.set('access-control-max-age', '600');
      }
      return cors(req, res);
    }
    try {
      if (req.method !== 'POST') throw new HttpError('NOT_FOUND');
      const body = await parseJsonBody(req, bodySchema);
      const hash = await deps.hashEmail(body.email);

      if (!('code' in body)) {
        const wait = await deps.takeRequest(hash);
        if (wait !== null) throw new HttpError('RATE_LIMITED', { retryAfterSeconds: wait });
        // An unknown address, or any failure to send, looks the same as success.
        await deps.sendCode(body.email).catch(() => {});
        return cors(req, json({ sent: true }));
      }

      const lockedFor = await deps.locked(hash);
      if (lockedFor !== null) throw new HttpError('RATE_LIMITED', { retryAfterSeconds: lockedFor });
      const account = await deps.verifyCode(body.email, body.code);
      if (!account) {
        await deps.recordWrong(hash);
        throw invalidCode();
      }
      await deps.deleteIdentity(account.id, 'web');
      return cors(req, json({ deleted: true }));
    } catch (e) {
      if (e instanceof HttpError) return cors(req, errorResponse(e.code, e.options));
      throw e;
    }
  };
}
