// The console's sign-in state (spec 002 T032; contracts/console-ui.md "Required states"). It
// takes the console token from the startup link, asks the bridge for the backend's public values,
// signs the reviewer in by email code and reads their Session from the bridge. The states:
//
//   noConsoleToken  opened without (or with a refused) startup link: open the printed link
//   signedOut       sign in; `ended` when a session ran out under an action (FR-038): that action
//                   was refused by the bridge, so it was not recorded
//   notReviewer     signed in, but not a Soro reviewer
//   signedIn        with the Session
//
// The owner gateway is not made here: only owner modules create it (T035).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createBridgeClient, type BridgeClient } from '../gateway/bridge.ts';
import { forgetConsoleToken, takeConsoleToken, consoleToken } from '../gateway/console-token.ts';
import { localReviewGateway, type ReviewGateway } from '../gateway/review.ts';
import type { PublicConfig, Session } from '../gateway/types.ts';
import { supabaseAuthClient, type AuthClient } from './client.ts';

export type AuthState =
  | { kind: 'loading' }
  | { kind: 'noConsoleToken' }
  | { kind: 'unreachable' }
  | { kind: 'signedOut'; ended: boolean }
  | { kind: 'notReviewer' }
  | { kind: 'signedIn'; session: Session };

export type Auth = {
  state: AuthState;
  review: ReviewGateway;
  bridge: BridgeClient;
  sendCode(email: string): Promise<{ ok: true } | { ok: false; code: string }>;
  verifyCode(email: string, code: string): Promise<{ ok: true } | { ok: false; code: string }>;
  signOut(): Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const a = useContext(AuthContext);
  if (!a) throw new Error('useAuth outside AuthProvider');
  return a;
}

export type AuthDeps = {
  makeAuthClient?: (config: PublicConfig) => AuthClient;
  fetch?: typeof fetch;
};

export function AuthProvider({ children, deps = {} }: { children: ReactNode; deps?: AuthDeps }) {
  const [state, setState] = useState<AuthState>({ kind: 'loading' });
  const client = useRef<AuthClient | undefined>(undefined);

  const bridge = useMemo(
    () =>
      createBridgeClient({
        consoleToken: () => consoleToken(),
        accessToken: async () => client.current?.accessToken(),
        events: {
          onConsoleTokenRefused: () => {
            forgetConsoleToken();
            setState({ kind: 'noConsoleToken' });
          },
          onSignedOut: () => setState({ kind: 'signedOut', ended: true }),
        },
        ...(deps.fetch ? { fetch: deps.fetch } : {}),
      }),
    [deps.fetch],
  );
  const review = useMemo(() => localReviewGateway(bridge), [bridge]);

  /** Reads the Session from the bridge, and so whether this account is a reviewer. */
  const loadSession = useCallback(
    async (ended: boolean) => {
      const r = await review.session();
      if (r.outcome.ok && r.outcome.data)
        return setState({ kind: 'signedIn', session: r.outcome.data });
      const code = r.outcome.errors[0]?.code;
      if (code === 'NOT_A_REVIEWER') return setState({ kind: 'notReviewer' });
      if (code === 'CONSOLE_TOKEN') return; // already handled by the bridge client
      if (code === 'BRIDGE_UNREACHABLE') return setState({ kind: 'unreachable' });
      setState({ kind: 'signedOut', ended });
    },
    [review],
  );

  useEffect(() => {
    let live = true;
    void (async () => {
      if (!takeConsoleToken()) return setState({ kind: 'noConsoleToken' });
      const config = await review.config();
      if (!live) return;
      if (!config.outcome.ok || !config.outcome.data) {
        if (config.outcome.errors[0]?.code === 'BRIDGE_UNREACHABLE')
          setState({ kind: 'unreachable' });
        return;
      }
      client.current = (deps.makeAuthClient ?? supabaseAuthClient)(config.outcome.data);
      if (!(await client.current.accessToken()))
        return live && setState({ kind: 'signedOut', ended: false });
      if (live) await loadSession(false);
    })();
    return () => {
      live = false;
    };
  }, [review, loadSession, deps.makeAuthClient]);

  const auth = useMemo<Auth>(
    () => ({
      state,
      review,
      bridge,
      sendCode: async (email) =>
        client.current ? client.current.sendCode(email) : { ok: false, code: 'NOT_READY' },
      verifyCode: async (email, code) => {
        if (!client.current) return { ok: false, code: 'NOT_READY' };
        const r = await client.current.verifyCode(email, code);
        if (r.ok) await loadSession(false);
        return r;
      },
      signOut: async () => {
        await client.current?.signOut();
        setState({ kind: 'signedOut', ended: false });
      },
    }),
    [state, review, bridge, loadSession],
  );
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}
