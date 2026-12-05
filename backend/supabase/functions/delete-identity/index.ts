// delete-identity Edge Function entry point (T098). The JWT is verified by the Edge runtime.
import { rpc } from '../_shared/db.ts';
import { createDeleteIdentity } from './handler.ts';

Deno.serve(
  createDeleteIdentity({
    deleteIdentity: async (target, source) => {
      await rpc('delete_identity', { target, source });
    },
  }),
);
