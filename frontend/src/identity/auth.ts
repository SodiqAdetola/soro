// Supabase Auth for the app (T092 to T094; research A9, R-02, R-07). The session (which holds the
// refresh credential) is stored only in expo-secure-store: the iOS Keychain, which normally
// survives an uninstall and reinstall (R-07), or the Android Keystore, which does not. Secure
// store values should stay under 2 KB, and a session is larger, so it is stored in chunks.
//
// Only this module and the root layout import Supabase; screens use the AuthApi interface.
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import type { BackendConfig } from '../api/client.ts';
import { oauthSession, type OAuthClient, type ProviderSession } from './oauth.ts';
import type { AuthApi, AuthSession } from './session.ts';

const CHUNK = 1800;
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

/** A secure-store adapter for supabase-js, in chunks: `<key>.n` holds the count. */
export const chunkedSecureStorage = {
  async getItem(key: string): Promise<string | null> {
    const n = Number(await SecureStore.getItemAsync(`${key}.n`, OPTIONS));
    if (!Number.isInteger(n) || n <= 0) return null;
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const part = await SecureStore.getItemAsync(`${key}.${i}`, OPTIONS);
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join('');
  },
  async setItem(key: string, value: string): Promise<void> {
    const old = Number(await SecureStore.getItemAsync(`${key}.n`, OPTIONS)) || 0;
    const n = Math.max(1, Math.ceil(value.length / CHUNK));
    for (let i = 0; i < n; i++) {
      await SecureStore.setItemAsync(
        `${key}.${i}`,
        value.slice(i * CHUNK, (i + 1) * CHUNK),
        OPTIONS,
      );
    }
    await SecureStore.setItemAsync(`${key}.n`, String(n), OPTIONS);
    for (let i = n; i < old; i++) await SecureStore.deleteItemAsync(`${key}.${i}`, OPTIONS);
  },
  async removeItem(key: string): Promise<void> {
    const n = Number(await SecureStore.getItemAsync(`${key}.n`, OPTIONS)) || 0;
    await SecureStore.deleteItemAsync(`${key}.n`, OPTIONS);
    for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(`${key}.${i}`, OPTIONS);
  },
};

export const toAuthSession = (s: Session | ProviderSession): AuthSession => ({
  accessToken: s.access_token,
  refreshToken: s.refresh_token,
  userId: s.user.id,
  isAnonymous: s.user.is_anonymous === true,
  email: s.user.email || null,
});

export const OAUTH_REDIRECT_PATH = 'auth-callback';

export function createSupabaseAuth(config: BackendConfig): {
  client: SupabaseClient;
  api: AuthApi;
} {
  const client = createClient(config.url, config.publishableKey, {
    auth: {
      storage: chunkedSecureStorage,
      storageKey: 'soro.auth',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });

  const must = (r: { data: { session: Session | null }; error: unknown }) => {
    if (r.error || !r.data.session) throw r.error ?? new Error('no session');
    return toAuthSession(r.data.session);
  };

  const api: AuthApi = {
    async currentSession() {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session) return null;
      return toAuthSession(data.session);
    },
    async signInAnonymously() {
      return must(await client.auth.signInAnonymously());
    },
    async setSession(accessToken, refreshToken) {
      return must(
        await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken }),
      );
    },
    async signOutLocal() {
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      await chunkedSecureStorage.removeItem('soro.auth');
    },
    async oauth(provider, mode) {
      const outcome = await oauthSession(
        {
          client: client.auth as unknown as OAuthClient,
          openAuthSession: (url, redirectTo) => WebBrowser.openAuthSessionAsync(url, redirectTo),
          appleSignIn: async (hashedNonce) => {
            try {
              const c = await AppleAuthentication.signInAsync({
                requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
                nonce: hashedNonce,
              });
              return { identityToken: c.identityToken };
            } catch (e) {
              if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return 'cancelled';
              throw e;
            }
          },
          randomNonce: () => Crypto.randomUUID(),
          sha256Hex: (s) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, s),
          redirectTo: Linking.createURL(OAUTH_REDIRECT_PATH),
        },
        provider,
        mode,
      );
      if (outcome === null || outcome === 'exists') return outcome;
      // linkIdentity and the code exchange store the session themselves; read it back.
      return toAuthSession(outcome);
    },
  };
  return { client, api };
}
