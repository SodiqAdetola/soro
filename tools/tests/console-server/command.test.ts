// Spec 002 T027: `soro console` refuses to start without the console build, prints exactly one
// line with the address and this session's token, serves the console until stopped, and the
// token appears nowhere else.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../../src/cli.ts';
import { consoleCommand, type ConsoleDeps } from '../../src/commands/console.ts';
import type { ConsoleServer } from '../../src/console-server/server.ts';
import { captureIo } from '../helpers/fake-backend.ts';
import { fakeSupabase, reviewerToken, USERS } from './auth-fixtures.ts';
import { BACKEND_ENV } from './bridge.ts';
import { raw } from './http.ts';

function repoWithBuild(built = true) {
  const root = mkdtempSync(path.join(tmpdir(), 'soro-console-repo-'));
  if (built) {
    mkdirSync(path.join(root, 'console', 'dist'), { recursive: true });
    writeFileSync(
      path.join(root, 'console', 'dist', 'index.html'),
      '<!doctype html><p>console</p>',
    );
  }
  return root;
}

function deps(during: (server: ConsoleServer, line: string) => Promise<void>) {
  const lines: string[] = [];
  const logs: string[] = [];
  const backend = fakeSupabase(USERS);
  const d: ConsoleDeps = {
    fetch: backend.fetchFn,
    commands: () => [],
    announce: (l) => lines.push(l),
    log: (l) => logs.push(l),
    untilStopped: (server) => during(server, lines[0]!),
    keychain: async () => ({ ok: false, code: 'KEY_UNAVAILABLE' }),
  };
  return { d, lines, logs };
}

const ctx = (repoRoot: string, env: Record<string, string> = BACKEND_ENV) => ({
  repoRoot,
  env,
  homeDir: '/nonexistent-home',
});

describe('soro console', () => {
  it('refuses to start without the console build', async () => {
    const { d, lines } = deps(async () => {});
    const io = captureIo();
    const code = await main(
      ['console', '--port', '0', '--json'],
      ctx(repoWithBuild(false)),
      io.io,
      [consoleCommand(d)],
    );
    expect(code).toBe(1);
    expect(io.last().errors[0].code).toBe('CONSOLE_NOT_BUILT');
    expect(lines).toEqual([]);
  });

  it('refuses to start without the backend address and public key', async () => {
    const { d } = deps(async () => {});
    const r = await consoleCommand(d).run({ port: '0' }, ctx(repoWithBuild(), {}));
    expect(r).toMatchObject({ ok: false, errors: [{ code: 'USAGE' }] });
  });

  it('prints one line with the address and token, serves until stopped, then stops', async () => {
    let port = 0;
    const { d, lines, logs } = deps(async (server, line) => {
      port = server.port;
      const token = /#console-token=([A-Za-z0-9_-]{43})$/.exec(line)![1]!;
      const page = await raw(server.port, { path: '/' });
      expect(page.status).toBe(200);
      const session = await raw(server.port, {
        path: '/local/v1/session',
        headers: {
          Origin: server.origin,
          'X-Soro-Console-Token': token,
          Authorization: `Bearer ${reviewerToken}`,
        },
      });
      expect(session.status).toBe(200);
      expect(session.json().data).toMatchObject({ reviewerId: 'rev-zz-01' });
      expect(session.text).not.toContain(token);
    });
    const r = await consoleCommand(d).run({ port: '0' }, ctx(repoWithBuild()));
    expect(r.ok).toBe(true);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^Soro Review Console: http:\/\/127\.0\.0\.1:\d+\/#console-token=[A-Za-z0-9_-]{43}$/,
    );
    const token = lines[0]!.split('=').at(-1)!;
    expect(logs.join('\n')).not.toContain(token);
    expect(logs.length).toBeGreaterThan(0);
    await expect(raw(port, { path: '/' })).rejects.toThrow(/ECONNREFUSED/);
  });

  it('is registered in the CLI', async () => {
    const { COMMANDS } = await import('../../src/cli.ts');
    expect(COMMANDS.some((c) => c.name === 'console')).toBe(true);
  });
});
