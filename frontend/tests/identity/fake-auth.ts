// A fake AuthApi for identity tests: an in-memory "secure store" holding the session, which
// survives a simulated reinstall when `keepsStorage` is true (the iOS Keychain, R-07).
import type { AuthApi, AuthSession, OAuthProvider } from '../../src/identity/session.ts';

let n = 0;
export const session = (over: Partial<AuthSession> = {}): AuthSession => ({
  accessToken: `at-${++n}`,
  refreshToken: `rt-${n}`,
  userId: `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`,
  isAnonymous: true,
  email: null,
  ...over,
});

export type FakeAuth = AuthApi & {
  stored: AuthSession | null;
  online: boolean;
  calls: string[];
  oauthResult?: AuthSession | null | 'exists';
  /** What the next setSession stores (see expectSession). */
  pending?: AuthSession;
};

export function fakeAuth(stored: AuthSession | null = null): FakeAuth {
  const a: FakeAuth = {
    stored,
    online: true,
    calls: [],
    async currentSession() {
      a.calls.push('currentSession');
      return a.stored;
    },
    async signInAnonymously() {
      a.calls.push('signInAnonymously');
      if (!a.online) throw new Error('offline');
      a.stored = session();
      return a.stored;
    },
    async setSession(accessToken, refreshToken) {
      a.calls.push(`setSession ${accessToken}`);
      a.stored = { ...(a.pending ?? session()), accessToken, refreshToken };
      return a.stored;
    },
    async signOutLocal() {
      a.calls.push('signOutLocal');
      a.stored = null;
    },
    async oauth(provider: OAuthProvider, mode) {
      a.calls.push(`oauth ${provider} ${mode}`);
      const r = a.oauthResult ?? null;
      if (r && r !== 'exists') a.stored = r;
      return r;
    },
  } as FakeAuth;
  return a;
}

/** Sets what the next setSession stores (the session an email code returned). */
export function expectSession(a: FakeAuth, s: AuthSession) {
  a.pending = s;
}
