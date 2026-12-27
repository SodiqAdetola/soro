// merge-anonymous (T095; FR-045; research R-02 "merge flow"). After a learner signs in to an
// existing account on a device that holds anonymous progress, the app calls this with its new
// account session, proof that it holds the anonymous identity (that identity's access token,
// checked with Supabase Auth), and any ops the anonymous identity had not synced. The SQL
// function `merge_identity` applies the anonymous identity's server rows and those ops to the
// account with the sync rules (the engine merge, checked for parity), then erases the anonymous
// identity, all in one transaction.
//
// The proof is an access token rather than a refresh token (contracts/backend-api.md amended
// 2026-11-29): checking a refresh token rotates it, which would strand the device's anonymous
// session if the merge then failed.
import { z } from 'zod';
import { callerFromRequest, requireRole } from '../_shared/auth.ts';
import { HttpError, json, withErrors } from '../_shared/errors.ts';
import { parseJsonBody } from '../_shared/validate.ts';

export type MergeAnonymousDeps = {
  userFromToken(token: string): Promise<{ id: string; isAnonymous: boolean } | null>;
  merge(anonId: string, targetId: string, ops: unknown[]): Promise<void>;
};

// Each op is validated by the SQL (sync_valid_op), like sync_push.
const bodySchema = z.strictObject({
  anonymousAccessToken: z.string().min(1).max(4096),
  ops: z.array(z.record(z.string(), z.unknown())).max(500),
});

export function createMergeAnonymous(deps: MergeAnonymousDeps) {
  return withErrors(async (req) => {
    const caller = callerFromRequest(req);
    requireRole(caller, 'learner', 'reviewer', 'admin');
    if (caller.isAnonymous) throw new HttpError('FORBIDDEN');
    const body = await parseJsonBody(req, bodySchema);
    const anon = await deps.userFromToken(body.anonymousAccessToken);
    if (!anon || !anon.isAnonymous || anon.id === caller.userId) throw new HttpError('FORBIDDEN');
    await deps.merge(anon.id, caller.userId, body.ops);
    return json({ merged: true });
  });
}
