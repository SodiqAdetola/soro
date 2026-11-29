// The identity at app start (T088, T092, T097; FR-040, FR-041, FR-044; research A9, A10). Mounted
// by the root layout inside the database gate:
//   1. until the age screen has admitted the learner, it shows the age screen instead of the app
//      (a stored block is shown again on every launch);
//   2. once admitted, it runs the identity bootstrap: restore the stored session or sign in
//      anonymously, register, and write the device `identity` row. With no connection it retries
//      on reconnect; the learner can learn offline meanwhile;
//   3. it gives the account screens what they need (`useIdentity`).
// With no backend configured (`services` null) there is no identity, and the account screens say
// they need a connection; everything else works from installed packs.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';
import { AgeScreen } from '../../app/age-screen.tsx';
import {
  configFromExpo,
  createBackend,
  setAccessTokenProvider,
  type Backend,
} from '../api/client.ts';
import { useDb } from '../db/context.tsx';
import { currentNetwork, onReconnect } from '../net/network.ts';
import type { AccountDeps } from './account.ts';
import { deviceCountry, loadAgeResult } from './age.ts';
import {
  bootstrapIdentity,
  platformReinstallSafe,
  readIdentity,
  type IdentityRow,
  type RegisterIdentity,
} from './bootstrap.ts';
import type { AuthApi, OAuthProvider } from './session.ts';

export type IdentityServices = Omit<AccountDeps, 'db'> & {
  /** Google and Apple are shown only once their R-02 check has passed (T094). */
  oauthProviders: readonly OAuthProvider[];
  /** Where learners write for recovery (FR-043); null shows the generic wording. */
  supportEmail: string | null;
  /** Subscribes to reconnects, to retry a bootstrap that found no connection. */
  onReconnect(cb: () => void): () => void;
};

export type IdentityContextValue = {
  identity: IdentityRow | null;
  services: IdentityServices | null;
  /** The account operations, or null with no backend. */
  deps: AccountDeps | null;
  /** A backend client with the current session's token, or null without one. */
  sessionBackend(): Promise<Backend | null>;
  /** Re-reads the device identity row (after linking or signing in). */
  refresh(): Promise<void>;
  /** After signing out: start a new anonymous identity. */
  restart(): Promise<void>;
  /** After deleting: everything is gone, age screen included, so start again from it. */
  reset(): void;
};

const IdentityContext = createContext<IdentityContextValue | null>(null);

export function useIdentity(): IdentityContextValue {
  const v = useContext(IdentityContext);
  if (!v) throw new Error('useIdentity outside IdentityProvider');
  return v;
}

/** The identity, or null outside the provider (screens rendered on their own in tests). */
export function useOptionalIdentity(): IdentityContextValue | null {
  return useContext(IdentityContext);
}

/** The app's services, from the Expo config. Null when no backend is configured. */
export function appIdentityServices(): IdentityServices | null {
  const config = configFromExpo();
  if (!config) return null;
  // Imported here so tests and screens never load supabase-js or the native auth modules.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createSupabaseAuth } = require('./auth.ts') as typeof import('./auth.ts');
  const { api } = createSupabaseAuth(config);
  const backendFor = (token: string) => createBackend(config, async () => token);
  const register: RegisterIdentity = async (session, body) => {
    await backendFor(session.accessToken).rpc('register_identity', { payload: body });
  };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Constants = (require('expo-constants') as typeof import('expo-constants')).default;
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  const providers = Array.isArray(extra.oauthProviders) ? extra.oauthProviders : [];
  return {
    auth: api,
    backendFor,
    register,
    reinstallSafe: platformReinstallSafe(Platform.OS),
    online: async () => (await currentNetwork()).connected,
    oauthProviders: providers.filter(
      (p): p is OAuthProvider => p === 'google' || (p === 'apple' && Platform.OS === 'ios'),
    ),
    supportEmail:
      typeof extra.supportEmail === 'string' && extra.supportEmail ? extra.supportEmail : null,
    onReconnect,
  };
}

export function IdentityProvider({
  children,
  services: given,
  country = deviceCountry,
}: {
  children: ReactNode;
  /** Defaults to the app's services; tests pass fakes, or null for "no backend". */
  services?: IdentityServices | null;
  country?: () => string | null;
}) {
  const db = useDb();
  const services = useMemo(() => (given === undefined ? appIdentityServices() : given), [given]);
  const [admitted, setAdmitted] = useState<boolean>();
  const [identity, setIdentity] = useState<IdentityRow | null>(null);
  const [generation, setGeneration] = useState(0);

  const auth: AuthApi | undefined = services?.auth;
  useEffect(() => {
    if (!auth) return;
    setAccessTokenProvider(
      async () => (await auth.currentSession().catch(() => null))?.accessToken ?? null,
    );
    return () => setAccessTokenProvider(undefined);
  }, [auth]);

  useEffect(() => {
    let live = true;
    void loadAgeResult(db).then((r) => live && setAdmitted(!!r?.admitted));
    return () => {
      live = false;
    };
  }, [db, generation]);

  const refresh = useCallback(async () => setIdentity(await readIdentity(db)), [db]);
  const onAdmitted = useCallback(() => setAdmitted(true), []);

  useEffect(() => {
    if (!admitted) return;
    let live = true;
    let unsubscribe: (() => void) | undefined;
    const run = async () => {
      if (!services) {
        if (live) setIdentity(await readIdentity(db));
        return;
      }
      const r = await bootstrapIdentity({
        db,
        auth: services.auth,
        register: services.register,
        reinstallSafe: services.reinstallSafe,
      });
      if (!live) return;
      setIdentity(await readIdentity(db));
      unsubscribe?.();
      unsubscribe = undefined;
      // No connection, or registration did not reach the server: try again on reconnect.
      if (r.state === 'offline' || (r.state === 'ready' && !r.registered)) {
        unsubscribe = services.onReconnect(() => void run());
      }
    };
    void run();
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, [admitted, db, services, generation]);

  const value = useMemo<IdentityContextValue>(
    () => ({
      identity,
      services,
      deps: services ? { db, ...services } : null,
      async sessionBackend() {
        if (!services) return null;
        const s = await services.auth.currentSession().catch(() => null);
        return s ? services.backendFor(s.accessToken) : null;
      },
      refresh,
      async restart() {
        setIdentity(null);
        setGeneration((g) => g + 1);
      },
      reset() {
        setIdentity(null);
        setAdmitted(undefined);
        setGeneration((g) => g + 1);
      },
    }),
    [identity, services, db, refresh],
  );

  if (admitted === undefined) return null;
  if (!admitted) {
    return <AgeScreen country={country()} onAdmitted={onAdmitted} />;
  }
  return <IdentityContext.Provider value={value}>{children}</IdentityContext.Provider>;
}
