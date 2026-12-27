// web-deletion Edge Function entry point (T099). Public: `verify_jwt = false` in config.jsonc.
// WEB_DELETION_ORIGIN is the deletion page's origin on GitHub Pages (research R-17).
import { emailHashKey, rpc } from '../_shared/db.ts';
import { hashEmail } from '../_shared/email.ts';
import { gotrueFromEnv } from '../_shared/gotrue.ts';
import { createWebDeletion } from './handler.ts';

const auth = gotrueFromEnv();

Deno.serve(
  createWebDeletion({
    hashEmail: (email) => hashEmail(email, emailHashKey()),
    takeRequest: (hash) => rpc<number | null>('email_code_take_request', { email_hash: hash }),
    locked: (hash) => rpc<number | null>('email_code_locked', { email_hash: hash }),
    recordWrong: (hash) => rpc<void>('email_code_record_wrong', { email_hash: hash }),
    sendCode: async (email) => {
      await auth.sendOtp(email, false);
    },
    verifyCode: async (email, code) => {
      const session = await auth.verify(email, code, 'email');
      if (!session) return null;
      const user = await auth.getUser(session.accessToken);
      return user && !user.isAnonymous ? { id: user.id, email } : null;
    },
    deleteIdentity: async (target, source) => {
      await rpc('delete_identity', { target, source });
    },
    allowedOrigin: Deno.env.get('WEB_DELETION_ORIGIN') ?? '',
  }),
);
