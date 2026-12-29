// Builds the bridge's API for tests: the real routing and auth over a fake Supabase, with any
// commands and operations the test gives. No HTTP: requests go straight to the handler (the HTTP
// layer's checks are covered by security.test.ts).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command } from '../../src/lib/command.ts';
import { createAuth } from '../../src/console-server/auth.ts';
import { createApi, type Operation, type Roots } from '../../src/console-server/routes.ts';
import type { ApiResult } from '../../src/console-server/server.ts';
import type { FetchFn } from '../../src/lib/backend.ts';
import { BACKEND } from './auth-fixtures.ts';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export const BACKEND_ENV = {
  SORO_BACKEND_URL: BACKEND.url,
  SORO_BACKEND_PUBLISHABLE_KEY: BACKEND.publishableKey,
};

/** As testApi, with another repository root (for a variant of a language bundle). */
export function testApiAt(root: string, opts: Parameters<typeof testApi>[0]) {
  return testApi({ ...opts, repoRootOverride: root });
}

export function testApi(opts: {
  fetch: FetchFn;
  commands: readonly Command[];
  operations: readonly Operation[];
  roots?: Roots;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  repoRootOverride?: string;
  keychain?: import('../../src/console-server/keychain.ts').KeyReader;
  now?: () => number;
  saver?: import('../../src/console-server/saver.ts').Saver;
}) {
  const auth = createAuth({
    ...BACKEND,
    fetch: opts.fetch,
    ...(opts.now ? { now: opts.now } : {}),
  });
  const api = createApi(
    {
      ctx: {
        repoRoot: opts.repoRootOverride ?? repoRoot,
        env: { ...BACKEND_ENV, ...opts.env },
        homeDir: opts.homeDir ?? '/nonexistent-home',
      },
      commands: opts.commands,
      auth,
      roots: opts.roots ?? {},
      fetch: opts.fetch,
      publicConfig: { backendUrl: BACKEND.url, publishableKey: BACKEND.publishableKey },
      ...(opts.keychain ? { keychain: opts.keychain } : {}),
      ...(opts.now ? { now: opts.now } : {}),
      ...(opts.saver ? { saver: opts.saver } : {}),
    },
    opts.operations,
  );
  return (
    method: string,
    p: string,
    token: string | undefined,
    body?: unknown,
  ): Promise<ApiResult> => {
    const [pathname, search = ''] = p.split('?');
    return api({
      method,
      path: pathname!,
      query: new URLSearchParams(search),
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body,
    });
  };
}

/** The JSON body of a result that is not media. */
export const outcomeOf = (r: ApiResult) => {
  if ('bytes' in r) throw new Error('media result');
  return r.body;
};
