// Google and Apple sign-in and linking (T094; FR-043, FR-045; research R-02). NOT YET CHECKED
// against real providers: T094 stays open until the R-02 `oauth-link` spike step passes for
// Google, and for Apple once the Apple Developer membership exists. The providers are hidden in
// the app until then (`extra.oauthProviders`, empty by default).
//
// - Google: Supabase's browser OAuth flow (PKCE). `linkIdentity` adds Google to the signed-in
//   anonymous learner, keeping its ID and progress; `signInWithOAuth` signs in to an existing
//   account (the caller then merges, FR-045). The browser returns to `redirectTo` with a code,
//   exchanged for a session. This needs no native module, so it runs in Expo Go.
// - Apple: the native sheet (expo-apple-authentication, iOS only) gives an ID token, sent with
//   `linkIdentity` or `signInWithIdToken`. A random nonce is hashed for Apple and sent raw to
//   Supabase, so a token cannot be replayed.
//
// If linking finds the provider already belongs to another account, the result is 'exists' and
// the app offers to sign in to that account instead.
import type { OAuthProvider } from './session.ts';

export type ProviderSession = {
  access_token: string;
  refresh_token: string;
  user: { id: string; is_anonymous?: boolean; email?: string | null };
};

type AuthError = { code?: string; message?: string; status?: number } | null;
type SessionResult = Promise<{
  data: { session: ProviderSession | null } | null;
  error: AuthError;
}>;
type UrlResult = Promise<{ data: { url: string | null } | null; error: AuthError }>;

/** The parts of supabase-js `auth` used here. */
export type OAuthClient = {
  linkIdentity(
    c:
      | { provider: 'google'; options: { redirectTo: string; skipBrowserRedirect: true } }
      | { provider: 'apple'; token: string; nonce: string },
  ): UrlResult | SessionResult;
  signInWithOAuth(c: {
    provider: 'google';
    options: { redirectTo: string; skipBrowserRedirect: true };
  }): UrlResult;
  exchangeCodeForSession(code: string): SessionResult;
  signInWithIdToken(c: { provider: 'apple'; token: string; nonce: string }): SessionResult;
};

export type BrowserResult = { type: 'success'; url: string } | { type: string };

export type OAuthDeps = {
  client: OAuthClient;
  /** expo-web-browser openAuthSessionAsync. */
  openAuthSession(url: string, redirectTo: string): Promise<BrowserResult>;
  /** The native Apple sheet, given the hashed nonce. 'cancelled' if the learner closed it. */
  appleSignIn(hashedNonce: string): Promise<{ identityToken: string | null } | 'cancelled'>;
  randomNonce(): string;
  sha256Hex(s: string): Promise<string>;
  redirectTo: string;
};

export type OAuthOutcome = ProviderSession | null | 'exists';

const alreadyLinked = (e: AuthError, url?: string) =>
  e?.code === 'identity_already_exists' ||
  /identity_already_exists|already linked|already been linked/i.test(e?.message ?? '') ||
  (url !== undefined && /error_code=identity_already_exists/.test(url));

/** Reads `code`, or an error, from the URL the browser returned to. */
function codeFrom(url: string): { code?: string; error?: string } {
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  const hash = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
  const params = new URLSearchParams([q.split('#')[0], hash].filter(Boolean).join('&'));
  return {
    code: params.get('code') ?? undefined,
    error: params.get('error_code') ?? params.get('error') ?? undefined,
  };
}

async function google(deps: OAuthDeps, mode: 'link' | 'signIn'): Promise<OAuthOutcome> {
  const options = { redirectTo: deps.redirectTo, skipBrowserRedirect: true as const };
  const started =
    mode === 'link'
      ? await (deps.client.linkIdentity({ provider: 'google', options }) as UrlResult)
      : await deps.client.signInWithOAuth({ provider: 'google', options });
  if (started.error) {
    if (alreadyLinked(started.error)) return 'exists';
    throw new Error(`oauth start failed: ${started.error.code ?? started.error.status ?? ''}`);
  }
  const url = started.data?.url;
  if (!url) throw new Error('oauth start returned no URL');
  const result = await deps.openAuthSession(url, deps.redirectTo);
  if (result.type !== 'success' || !('url' in result)) return null;
  const { code, error } = codeFrom(result.url);
  if (error) {
    if (alreadyLinked(null, result.url)) return 'exists';
    throw new Error(`oauth failed: ${error}`);
  }
  if (!code) throw new Error('oauth returned no code');
  const exchanged = await deps.client.exchangeCodeForSession(code);
  if (exchanged.error || !exchanged.data?.session) throw new Error('oauth code exchange failed');
  return exchanged.data.session;
}

async function apple(deps: OAuthDeps, mode: 'link' | 'signIn'): Promise<OAuthOutcome> {
  const nonce = deps.randomNonce();
  const sheet = await deps.appleSignIn(await deps.sha256Hex(nonce));
  if (sheet === 'cancelled') return null;
  if (!sheet.identityToken) throw new Error('apple returned no identity token');
  const credentials = { provider: 'apple' as const, token: sheet.identityToken, nonce };
  const res =
    mode === 'link'
      ? await (deps.client.linkIdentity(credentials) as SessionResult)
      : await deps.client.signInWithIdToken(credentials);
  if (res.error) {
    if (alreadyLinked(res.error)) return 'exists';
    throw new Error(`apple sign-in failed: ${res.error.code ?? res.error.status ?? ''}`);
  }
  if (!res.data?.session) throw new Error('apple sign-in returned no session');
  return res.data.session;
}

export function oauthSession(
  deps: OAuthDeps,
  provider: OAuthProvider,
  mode: 'link' | 'signIn',
): Promise<OAuthOutcome> {
  return provider === 'google' ? google(deps, mode) : apple(deps, mode);
}

/** Providers switched on for this build (`extra.oauthProviders`, e.g. "google,apple"). Apple is
 * offered on iOS only. Empty until T094's spike passes. */
export function enabledProviders(configured: string, platform: string): OAuthProvider[] {
  return configured
    .split(',')
    .map((p) => p.trim())
    .filter((p): p is OAuthProvider => p === 'google' || (p === 'apple' && platform === 'ios'));
}
