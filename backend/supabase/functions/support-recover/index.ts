// support-recover Edge Function entry point (T100). The admin's JWT is verified by the Edge
// runtime; the role is checked by the handler.
import { adminClient, rpc } from '../_shared/db.ts';
import { createSupportRecover } from './handler.ts';

const admin = adminClient();

Deno.serve(
  createSupportRecover({
    async findRequest(requestId) {
      const { data, error } = await admin
        .from('support_recovery_requests')
        .select('status')
        .eq('id', requestId)
        .maybeSingle();
      if (error) throw error;
      return data ? { status: data.status as string } : null;
    },
    async setEmail(identityId, email) {
      const { data, error } = await admin.auth.admin.updateUserById(identityId, {
        email,
        email_confirm: true,
      });
      if (error) {
        if (error.status === 404) return false;
        throw error;
      }
      return !!data.user;
    },
    resolve: async (requestId, identityId, verifiedBy) => {
      await rpc('support_recovery_resolve', {
        request_id: requestId,
        identity_id: identityId,
        verified_by: verifiedBy,
      });
    },
  }),
);
