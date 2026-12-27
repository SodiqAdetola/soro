// The identity's session and the auth operations the app needs (T092 to T094). The Supabase
// implementation is in auth.ts; tests use a fake. Nothing here imports Supabase, so screens and
// their tests do not either.

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  userId: string;
  isAnonymous: boolean;
  email: string | null;
};

export type OAuthProvider = 'google' | 'apple';

export interface AuthApi {
  /** The stored session (refreshed if needed), or null. Survives reinstall where the platform
   * keeps secure storage (R-07). */
  currentSession(): Promise<AuthSession | null>;
  signInAnonymously(): Promise<AuthSession>;
  /** Replaces the stored session with one obtained elsewhere (an email code, OAuth). */
  setSession(accessToken: string, refreshToken: string): Promise<AuthSession>;
  /** Forgets the session on this device only. */
  signOutLocal(): Promise<void>;
  /** Google or Apple (T094). `link` adds the provider to the signed-in anonymous user (same ID);
   * otherwise it signs in to the provider's account. Null if the learner cancelled. 'exists'
   * when linking finds the provider already belongs to another account. */
  oauth(provider: OAuthProvider, mode: 'link' | 'signIn'): Promise<AuthSession | null | 'exists'>;
}
