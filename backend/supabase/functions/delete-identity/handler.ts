// delete-identity (T098; contracts/backend-api.md `delete_my_identity`; FR-048, FR-049). Deletes
// the caller's identity (an account or an anonymous identity) and everything it owns, after an
// explicit `{confirm: true}`. `delete_identity` does it in one transaction, including the
// auth.users row, and records the deletion; if any step fails nothing is deleted. Learners store
// no files, so there is no Storage cleanup. Offline, the app shows OFFLINE_REQUIRED and never
// calls this.
import { z } from 'zod';
import { callerFromRequest, requireRole } from '../_shared/auth.ts';
import { json, withErrors } from '../_shared/errors.ts';
import { parseJsonBody } from '../_shared/validate.ts';

export type DeleteIdentityDeps = {
  deleteIdentity(identityId: string, source: 'app' | 'web'): Promise<void>;
};

const bodySchema = z.strictObject({ confirm: z.literal(true) });

export function createDeleteIdentity(deps: DeleteIdentityDeps) {
  return withErrors(async (req) => {
    const caller = callerFromRequest(req);
    requireRole(caller, 'learner', 'reviewer', 'admin');
    await parseJsonBody(req, bodySchema);
    await deps.deleteIdentity(caller.userId, 'app');
    return json({ deleted: true });
  });
}
