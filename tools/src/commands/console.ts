// `soro console [--port <n>] [--courses <dir>] [--drafts <dir>] [--cache <dir>]` (spec 002 T027;
// contracts/tools-cli-additions.md; contracts/local-api.md). Starts the local bridge on
// 127.0.0.1 and serves the review console's static export (console/dist). It prints one line, the
// address to open with this session's console token in the fragment, and runs until stopped.
// The token is never printed, logged or written anywhere else. Refuses to start without the
// console build, or without the backend's public address and key for sign-in.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createAuth } from '../console-server/auth.ts';
import { codeAge } from '../console-server/code-age.ts';
import { newConsoleToken } from '../console-server/console-token.ts';
import { macKeychain, type KeyReader } from '../console-server/keychain.ts';
import {
  commandRunner,
  createApi,
  OPERATIONS,
  type BridgeConfig,
  type Roots,
} from '../console-server/routes.ts';
import { createSaver } from '../console-server/saver.ts';
import { startConsoleServer, type ConsoleServer } from '../console-server/server.ts';
import type { FetchFn } from '../lib/backend.ts';
import { failed, type Command, type Context, type Values } from '../lib/command.ts';
import { draftsRoot } from '../lib/paths.ts';

export const DEFAULT_CONSOLE_PORT = 4317;

export type ConsoleDeps = {
  fetch: FetchFn;
  /** Every `soro` command, for the operations to run (cli.ts passes its own list). */
  commands: () => readonly Command[];
  /** The startup line (stdout). */
  announce: (line: string) => void;
  /** Request log lines (stderr): method, path and status only. */
  log: (line: string) => void;
  /** Resolves when the console should stop (Ctrl-C in the terminal). */
  untilStopped: (server: ConsoleServer) => Promise<void>;
  /** The provider key, for confirmed paid jobs only. */
  keychain: KeyReader;
};

export const defaultConsoleDeps = (
  commands: () => readonly Command[],
  env: Record<string, string | undefined> = process.env,
): ConsoleDeps => ({
  fetch: (u, i) => fetch(u, i),
  commands,
  announce: (line) => process.stdout.write(`${line}\n`),
  log: (line) => process.stderr.write(`${line}\n`),
  // SORO_KEYCHAIN_SERVICE names another Keychain item (the end-to-end tests name one that does
  // not exist, so they never read a real key).
  keychain: macKeychain(env.SORO_KEYCHAIN_SERVICE ? { service: env.SORO_KEYCHAIN_SERVICE } : {}),
  untilStopped: () =>
    new Promise((resolve) => {
      process.once('SIGINT', () => resolve());
      process.once('SIGTERM', () => resolve());
    }),
});

const resolved = (v: unknown, env: string | undefined) =>
  typeof v === 'string' ? path.resolve(v) : env ? path.resolve(env) : undefined;

/** The directories the bridge reads and passes to commands. The drafts root is the one `soro
 * draft` writes to (`--drafts`, SORO_DRAFTS_ROOT, else beside the courses root), so a paid run's
 * record is found and its items are checked and put in review. A drafts root inside this public
 * repository is refused. */
export function consoleRoots(
  values: Values,
  ctx: Context,
): { ok: true; roots: Roots } | { ok: false; code: string; message: string } {
  const drafts = draftsRoot(values, ctx);
  if (!drafts.ok && drafts.code === 'PUBLIC_REPOSITORY') return drafts;
  const courses = resolved(values.courses, ctx.env.SORO_COURSES_ROOT);
  const cache = resolved(values.cache, ctx.env.SORO_AUDIO_CACHE);
  return {
    ok: true,
    roots: {
      ...(courses ? { courses } : {}),
      ...(drafts.ok ? { drafts: drafts.dir } : {}),
      ...(cache ? { cache } : {}),
    },
  };
}

export function consoleCommand(deps: ConsoleDeps): Command {
  return {
    name: 'console',
    summary:
      'Start the review console on 127.0.0.1 and print the address to open (with this session’s console token).',
    usage: 'soro console [--port <n>] [--courses <dir>] [--drafts <dir>] [--cache <dir>]',
    options: {
      port: { type: 'string' },
      courses: { type: 'string' },
      drafts: { type: 'string' },
      cache: { type: 'string' },
    },
    async run(values, ctx) {
      const staticDir = path.join(ctx.repoRoot, 'console', 'dist');
      if (!existsSync(path.join(staticDir, 'index.html'))) {
        return failed(
          'CONSOLE_NOT_BUILT',
          'build the console first: pnpm --filter @soro/console build',
        );
      }
      const port = values.port === undefined ? DEFAULT_CONSOLE_PORT : Number(values.port);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        return failed('USAGE', '--port must be a port number');
      }
      const url = ctx.env.SORO_BACKEND_URL?.replace(/\/$/, '');
      const key = ctx.env.SORO_BACKEND_PUBLISHABLE_KEY;
      if (!url || !key) {
        return failed(
          'USAGE',
          'set SORO_BACKEND_URL and SORO_BACKEND_PUBLISHABLE_KEY (public values) for sign-in',
        );
      }
      const rooted = consoleRoots(values, ctx);
      if (!rooted.ok) return failed(rooted.code, rooted.message);
      const roots = rooted.roots;
      const token = newConsoleToken();
      const config: BridgeConfig = {
        ctx,
        commands: deps.commands(),
        auth: createAuth({ url, publishableKey: key, fetch: deps.fetch }),
        roots,
        fetch: deps.fetch,
        publicConfig: { backendUrl: url, publishableKey: key },
        keychain: deps.keychain,
        outdated: codeAge(ctx.repoRoot),
      };
      const saver = createSaver({
        now: () => Date.now(),
        run: (session) => commandRunner(config, session),
      });
      config.saver = saver;
      const api = createApi(config, OPERATIONS);
      const server = await startConsoleServer({
        port,
        staticDir,
        token,
        api,
        connectOrigins: [new URL(url).origin],
        log: deps.log,
      });
      // The one line that carries the token: the fragment never reaches a server.
      deps.announce(`Soro Review Console: ${server.origin}/#console-token=${token.value}`);
      await deps.untilStopped(server);
      // What was just decided is saved before the console goes.
      await saver.flush();
      await server.close();
      return { ok: true, data: { stopped: true }, errors: [], warnings: [] };
    },
  };
}
