// T094: Google and Apple sign-in and linking, against a mocked Supabase client. NOT a check of
// the real providers: that is the R-02 `oauth-link` spike step, still to run (T094 stays open).
import {
  enabledProviders,
  oauthSession,
  type OAuthClient,
  type OAuthDeps,
  type ProviderSession,
} from '../../src/identity/oauth.ts';

const session: ProviderSession = {
  access_token: 'at',
  refresh_token: 'rt',
  user: { id: 'u1', is_anonymous: false, email: 'me@example.com' },
};
const REDIRECT = 'exp://192.168.1.2:8081/--/auth-callback';

function deps(over: Partial<OAuthDeps> = {}, client: Partial<OAuthClient> = {}) {
  const calls: string[] = [];
  const c: OAuthClient = {
    linkIdentity: (async (cred: { provider: string; token?: string; nonce?: string }) => {
      calls.push(
        `linkIdentity ${cred.provider}${cred.token ? ` ${cred.token} ${cred.nonce}` : ''}`,
      );
      return cred.provider === 'google'
        ? { data: { url: 'https://auth.example/authorize?link' }, error: null }
        : { data: { session }, error: null };
    }) as OAuthClient['linkIdentity'],
    signInWithOAuth: async () => {
      calls.push('signInWithOAuth google');
      return { data: { url: 'https://auth.example/authorize?signin' }, error: null };
    },
    exchangeCodeForSession: async (code) => {
      calls.push(`exchange ${code}`);
      return { data: { session }, error: null };
    },
    signInWithIdToken: async (cred) => {
      calls.push(`signInWithIdToken ${cred.provider} ${cred.token} ${cred.nonce}`);
      return { data: { session }, error: null };
    },
    ...client,
  };
  const d: OAuthDeps = {
    client: c,
    openAuthSession: async (url, redirectTo) => {
      calls.push(`browser ${url} -> ${redirectTo}`);
      return { type: 'success', url: `${redirectTo}?code=the-code` };
    },
    appleSignIn: async (hashed) => {
      calls.push(`apple ${hashed}`);
      return { identityToken: 'apple-id-token' };
    },
    randomNonce: () => 'raw-nonce',
    sha256Hex: async (s) => `sha256(${s})`,
    redirectTo: REDIRECT,
    ...over,
  };
  return { d, calls };
}

describe('Google (browser OAuth, PKCE; runs in Expo Go)', () => {
  it('links Google to the anonymous learner: same user, code exchanged for a session', async () => {
    const { d, calls } = deps();
    expect(await oauthSession(d, 'google', 'link')).toBe(session);
    expect(calls).toEqual([
      'linkIdentity google',
      `browser https://auth.example/authorize?link -> ${REDIRECT}`,
      'exchange the-code',
    ]);
  });

  it('signs in to an existing account with signInWithOAuth', async () => {
    const { d, calls } = deps();
    expect(await oauthSession(d, 'google', 'signIn')).toBe(session);
    expect(calls[0]).toBe('signInWithOAuth google');
  });

  it('returns null when the learner closes the browser', async () => {
    const { d } = deps({ openAuthSession: async () => ({ type: 'cancel' }) });
    expect(await oauthSession(d, 'google', 'link')).toBeNull();
  });

  it("returns 'exists' when Google already belongs to another account", async () => {
    const viaRedirect = deps({
      openAuthSession: async (_u, r) => ({
        type: 'success',
        url: `${r}#error=server_error&error_code=identity_already_exists`,
      }),
    });
    expect(await oauthSession(viaRedirect.d, 'google', 'link')).toBe('exists');
    const viaStart = deps(
      {},
      {
        linkIdentity: (async () => ({
          data: null,
          error: { code: 'identity_already_exists', status: 422 },
        })) as OAuthClient['linkIdentity'],
      },
    );
    expect(await oauthSession(viaStart.d, 'google', 'link')).toBe('exists');
  });

  it('throws on any other failure, without leaking provider text', async () => {
    const { d } = deps({
      openAuthSession: async (_u, r) => ({ type: 'success', url: `${r}?error=access_denied` }),
    });
    await expect(oauthSession(d, 'google', 'signIn')).rejects.toThrow(
      'oauth failed: access_denied',
    );
  });
});

describe('Apple (native sheet, ID token, iOS)', () => {
  it('hashes the nonce for Apple and sends it raw to Supabase when linking', async () => {
    const { d, calls } = deps();
    expect(await oauthSession(d, 'apple', 'link')).toBe(session);
    expect(calls).toEqual([
      'apple sha256(raw-nonce)',
      'linkIdentity apple apple-id-token raw-nonce',
    ]);
  });

  it('signs in with signInWithIdToken', async () => {
    const { d, calls } = deps();
    await oauthSession(d, 'apple', 'signIn');
    expect(calls[1]).toBe('signInWithIdToken apple apple-id-token raw-nonce');
  });

  it('returns null when the learner cancels the sheet', async () => {
    const { d, calls } = deps({ appleSignIn: async () => 'cancelled' });
    expect(await oauthSession(d, 'apple', 'link')).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('enabledProviders', () => {
  it('is empty by default, and offers Apple on iOS only', () => {
    expect(enabledProviders('', 'ios')).toEqual([]);
    expect(enabledProviders('google,apple', 'ios')).toEqual(['google', 'apple']);
    expect(enabledProviders('google, apple', 'android')).toEqual(['google']);
    expect(enabledProviders('facebook', 'ios')).toEqual([]);
  });
});
