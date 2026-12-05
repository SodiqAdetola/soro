// merge-anonymous Edge Function entry point (T095). The caller's JWT is verified by the Edge
// runtime (`verify_jwt`); the anonymous proof is checked with Supabase Auth.
import { rpc } from '../_shared/db.ts';
import { gotrueFromEnv } from '../_shared/gotrue.ts';
import { createMergeAnonymous } from './handler.ts';

const auth = gotrueFromEnv();

Deno.serve(
  createMergeAnonymous({
    userFromToken: (token) => auth.getUser(token),
    merge: async (anon, target, ops) => {
      await rpc('merge_identity', { anon, target, ops });
    },
  }),
);
