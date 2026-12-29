// Test helpers for the console's screens: a fake bridge (fetch) answering `/local/v1/*` the way
// the real one does, a fake sign-in client, and the providers every screen has.
import { ThemeProvider } from '@soro/frontend/theme';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AuthProvider, type AuthDeps } from '../src/auth/AuthProvider.tsx';
import type { AuthClient } from '../src/auth/client.ts';
import type { Outcome } from '../src/gateway/bridge.ts';
import type { Session } from '../src/gateway/types.ts';
import { ConsoleI18nProvider } from '../src/i18n/index.ts';
import { LiveRegion } from '../src/ui/LiveRegion.tsx';

export const REVIEWER: Session = {
  reviewerId: 'rev-zz-01',
  userId: 'u1',
  languages: ['zz-synthetic'],
  isMaintainer: false,
  expiresAt: '2026-12-27T13:00:00.000Z',
};

export type BridgeCall = {
  method: string;
  path: string;
  body: unknown;
  headers: Record<string, string>;
};

type Answer = { status?: number; outcome: Outcome<unknown> } | { status: number; bytes: Blob };

export const ok = (data: unknown): Answer => ({
  outcome: { ok: true, data, errors: [], warnings: [] },
});
export const refused = (status: number, code: string): Answer => ({
  status,
  outcome: { ok: false, errors: [{ code }], warnings: [] },
});

/** A fake bridge: `routes` maps "METHOD /path" to an answer (or a function of the call). */
export function fakeBridge(
  routes: Record<string, Answer | ((call: BridgeCall) => Answer | Promise<Answer>)>,
) {
  const calls: BridgeCall[] = [];
  const fetchFn = jest.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace(/^\/local\/v1/, '');
    const call = {
      method: init.method ?? 'GET',
      path,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: (init.headers ?? {}) as Record<string, string>,
    };
    calls.push(call);
    const route =
      routes[`${call.method} ${path}`] ?? routes[`${call.method} ${path.split('?')[0]}`];
    const answer =
      typeof route === 'function' ? await route(call) : (route ?? refused(404, 'NOT_FOUND'));
    // jsdom has no Response: the fields the bridge client reads.
    const status = answer.status ?? 200;
    if ('bytes' in answer) {
      return { ok: status < 400, status, blob: async () => answer.bytes, json: async () => null };
    }
    return {
      ok: status < 400,
      status,
      json: async () => answer.outcome,
      blob: async () => new Blob([JSON.stringify(answer.outcome)]),
    };
  }) as unknown as typeof fetch;
  return { fetch: fetchFn, calls };
}

export function fakeAuthClient(signedIn = true): AuthClient & { sent: string[] } {
  let token: string | undefined = signedIn ? 'access-1' : undefined;
  const sent: string[] = [];
  return {
    sent,
    accessToken: async () => token,
    sendCode: async (email) => {
      sent.push(email);
      return email.includes('@') ? { ok: true } : { ok: false, code: 'otp_disabled' };
    },
    verifyCode: async (_email, code) => {
      if (code !== '123456') return { ok: false, code: 'otp_expired' };
      token = 'access-2';
      return { ok: true };
    },
    signOut: async () => {
      token = undefined;
    },
  };
}

export const CONFIG = ok({ backendUrl: 'https://project.example', publishableKey: 'pk' });

/** Puts a console token in this tab, as the startup link would. */
export function withConsoleToken(token = 'console-token-1') {
  window.sessionStorage.setItem('soro.consoleToken', token);
}

export function renderWith(ui: ReactNode, deps: AuthDeps) {
  return render(
    <ThemeProvider>
      <ConsoleI18nProvider>
        <AuthProvider deps={deps}>
          <LiveRegion>{ui}</LiveRegion>
        </AuthProvider>
      </ConsoleI18nProvider>
    </ThemeProvider>,
  );
}
