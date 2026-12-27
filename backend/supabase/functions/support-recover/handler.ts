// support-recover (T100; contracts/backend-api.md `support_recover_account`; FR-043, US5
// scenario 8). Admin only. Once support has verified, outside the app, that a learner owns an
// account they can no longer sign in to, this moves the account to the learner's new email
// address (confirmed, so the next sign-in code goes there) and records the outcome in
// `support_recovery_requests`. The account keeps its ID, so all its progress stays with it.
import { z } from 'zod';
import { callerFromRequest, requireRole } from '../_shared/auth.ts';
import { emailSchema } from '../_shared/email.ts';
import { HttpError, json, withErrors } from '../_shared/errors.ts';
import { parseJsonBody } from '../_shared/validate.ts';

export type SupportRecoverDeps = {
  findRequest(requestId: string): Promise<{ status: string } | null>;
  /** Sets and confirms the account's email. False when there is no such account. */
  setEmail(identityId: string, email: string): Promise<boolean>;
  resolve(requestId: string, identityId: string, verifiedBy: string): Promise<void>;
};

const bodySchema = z.strictObject({
  requestId: z.uuid(),
  verifiedIdentityId: z.uuid(),
  newEmail: emailSchema,
});

export function createSupportRecover(deps: SupportRecoverDeps) {
  return withErrors(async (req) => {
    const caller = callerFromRequest(req);
    requireRole(caller, 'admin');
    const body = await parseJsonBody(req, bodySchema);
    const request = await deps.findRequest(body.requestId);
    if (!request) throw new HttpError('NOT_FOUND');
    if (request.status !== 'open') throw new HttpError('CONFLICT');
    if (!(await deps.setEmail(body.verifiedIdentityId, body.newEmail))) {
      throw new HttpError('NOT_FOUND');
    }
    await deps.resolve(body.requestId, body.verifiedIdentityId, caller.userId);
    return json({ ok: true });
  });
}
