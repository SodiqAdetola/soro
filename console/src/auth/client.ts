// The reviewer's Supabase session in the browser (spec 002 T032; research D4): email code only
// (never anonymous), kept in sessionStorage, so closing the browser ends it; refreshed by
// supabase-js. Only the methods the console uses are named here, so tests can stand in a fake.
import { createClient } from '@supabase/supabase-js';
import type { PublicConfig } from '../gateway/types.ts';

/** Why the auth server refused: its own code, and the wait it named, if it named one. */
export type SignInFailure = { ok: false; code: string; retryAfterSeconds?: number };
export type SignInResult = { ok: true } | SignInFailure;

export type AuthClient = {
  accessToken(): Promise<string | undefined>;
  sendCode(email: string): Promise<SignInResult>;
  verifyCode(email: string, code: string): Promise<SignInResult>;
  signOut(): Promise<void>;
};

type AuthErrorLike = { name?: string; code?: string; message?: string; status?: number };

/** The auth server names a wait only in its message ("… after 55 seconds"), not in a field. */
export function signInFailure(e: AuthErrorLike): SignInFailure {
  // supabase-js gives this error, with status 0, when no answer came at all.
  if (e.name === 'AuthRetryableFetchError' && !e.status) return { ok: false, code: 'UNREACHABLE' };
  const wait = /after (\d+) seconds?/.exec(e.message ?? '')?.[1];
  return {
    ok: false,
    code: e.code ?? (e.status ? `HTTP ${e.status}` : 'SIGN_IN_FAILED'),
    ...(wait ? { retryAfterSeconds: Number(wait) } : {}),
  };
}

export function supabaseAuthClient(config: PublicConfig): AuthClient {
  const supabase = createClient(config.backendUrl, config.publishableKey, {
    auth: {
      storage: window.sessionStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return {
    async accessToken() {
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token;
    },
    async sendCode(email) {
      // Reviewers already have accounts: a code never creates one.
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false },
      });
      return error ? signInFailure(error) : { ok: true };
    },
    async verifyCode(email, code) {
      const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
      return error ? signInFailure(error) : { ok: true };
    },
    async signOut() {
      await supabase.auth.signOut();
    },
  };
}
