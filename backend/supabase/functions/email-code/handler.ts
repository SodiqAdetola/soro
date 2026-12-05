// email-code (T089, T093; FR-043; spec Assumptions "Email codes"). The app asks for and checks
// email codes through this function rather than calling Supabase Auth directly, so the spec's
// limits hold per email address:
//   - at most 5 code requests per address per hour (RATE_LIMITED with the retry time);
//   - a code is locked after 5 wrong attempts, until a new one is requested.
// Counters are keyed by an HMAC of the address (decided 2026-11-29). Supabase Auth keeps its own
// limits too (one code per 60 s per user, project-wide email caps, per-IP verify limits).
//
// Purposes:
//   link    an anonymous learner adds an email: same user ID, progress kept (R-02);
//   signIn  sign in to an account (created if the address is new); the app then merges the
//           anonymous progress with merge-anonymous (FR-045).
import { z } from 'zod';
import { callerFromRequest } from '../_shared/auth.ts';
import { codeSchema, emailSchema } from '../_shared/email.ts';
import { HttpError, json, withErrors } from '../_shared/errors.ts';
import type { AuthSession, Sent } from '../_shared/gotrue.ts';
import { parseJsonBody } from '../_shared/validate.ts';

export type EmailCodeDeps = {
  hashEmail(email: string): Promise<string>;
  /** Null when allowed (and recorded), or the seconds to wait. */
  takeRequest(hash: string): Promise<number | null>;
  /** Undoes the latest takeRequest, when Supabase Auth refused to send the code. */
  releaseRequest(hash: string): Promise<void>;
  /** Null when the latest code may be tried, or the seconds until a new code may be requested. */
  locked(hash: string): Promise<number | null>;
  recordWrong(hash: string): Promise<void>;
  requestLink(userToken: string, email: string): Promise<Sent | 'exists'>;
  requestSignIn(email: string): Promise<Sent>;
  verify(
    email: string,
    code: string,
    type: 'email' | 'email_change',
    userToken: string,
  ): Promise<AuthSession | null>;
};

const purpose = z.enum(['link', 'signIn']);
const bodySchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('request'), purpose, email: emailSchema }),
  z.strictObject({ action: z.literal('verify'), purpose, email: emailSchema, code: codeSchema }),
]);

const rateLimited = (seconds: number) =>
  new HttpError('RATE_LIMITED', { retryAfterSeconds: Math.max(0, Math.ceil(seconds)) });

export const invalidCode = () =>
  new HttpError('VALIDATION', { details: [{ path: ['code'], code: 'invalid_code' }] });

export function createEmailCode(deps: EmailCodeDeps) {
  return withErrors(async (req) => {
    const caller = callerFromRequest(req);
    const userToken = req.headers.get('authorization')!.replace(/^Bearer\s+/i, '');
    const body = await parseJsonBody(req, bodySchema);
    if (body.purpose === 'link' && !caller.isAnonymous) throw new HttpError('FORBIDDEN');
    const hash = await deps.hashEmail(body.email);

    if (body.action === 'request') {
      const wait = await deps.takeRequest(hash);
      if (wait !== null) throw rateLimited(wait);
      const sent =
        body.purpose === 'link'
          ? await deps.requestLink(userToken, body.email)
          : await deps.requestSignIn(body.email);
      if (sent === 'exists') {
        await deps.releaseRequest(hash);
        throw new HttpError('CONFLICT');
      }
      if (sent !== 'sent') {
        await deps.releaseRequest(hash);
        throw rateLimited(sent.retryAfterSeconds);
      }
      return json({ sent: true });
    }

    const lockedFor = await deps.locked(hash);
    if (lockedFor !== null) throw rateLimited(lockedFor);
    const session = await deps.verify(
      body.email,
      body.code,
      body.purpose === 'link' ? 'email_change' : 'email',
      userToken,
    );
    if (!session) {
      await deps.recordWrong(hash);
      throw invalidCode();
    }
    return json({ session });
  });
}
