// email-code Edge Function entry point (T089, T093). The JWT is verified by the Edge runtime
// before this runs (`verify_jwt`, the default).
import { emailHashKey, rpc } from '../_shared/db.ts';
import { hashEmail } from '../_shared/email.ts';
import { gotrueFromEnv } from '../_shared/gotrue.ts';
import { createEmailCode } from './handler.ts';

const auth = gotrueFromEnv();

Deno.serve(
  createEmailCode({
    hashEmail: (email) => hashEmail(email, emailHashKey()),
    takeRequest: (hash) => rpc<number | null>('email_code_take_request', { email_hash: hash }),
    releaseRequest: (hash) => rpc<void>('email_code_release_request', { email_hash: hash }),
    locked: (hash) => rpc<number | null>('email_code_locked', { email_hash: hash }),
    recordWrong: (hash) => rpc<void>('email_code_record_wrong', { email_hash: hash }),
    requestLink: (token, email) => auth.requestEmailChange(token, email),
    requestSignIn: async (email) => {
      const sent = await auth.sendOtp(email, true);
      if (sent === 'noUser') throw new Error('unreachable: createUser is true');
      return sent;
    },
    verify: (email, code, type, token) => auth.verify(email, code, type, token),
  }),
);
