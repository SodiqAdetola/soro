// The reviewer's Supabase session in the browser (spec 002 T032; research D4): email code only
// (never anonymous), kept in sessionStorage, so closing the browser ends it; refreshed by
// supabase-js. Only the methods the console uses are named here, so tests can stand in a fake.
import { createClient } from '@supabase/supabase-js';
import type { PublicConfig } from '../gateway/types.ts';

export type AuthClient = {
  accessToken(): Promise<string | undefined>;
  sendCode(email: string): Promise<{ ok: true } | { ok: false; code: string }>;
  verifyCode(email: string, code: string): Promise<{ ok: true } | { ok: false; code: string }>;
  signOut(): Promise<void>;
};

export function supabaseAuthClient(config: PublicConfig): AuthClient {
  const supabase = createClient(config.backendUrl, config.publishableKey, {
    auth: {
      storage: window.sessionStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  const fail = (e: { code?: string; message?: string } | null) => ({
    ok: false as const,
    code: e?.code ?? e?.message ?? 'SIGN_IN_FAILED',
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
      return error ? fail(error) : { ok: true };
    },
    async verifyCode(email, code) {
      const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
      return error ? fail(error) : { ok: true };
    },
    async signOut() {
      await supabase.auth.signOut();
    },
  };
}
