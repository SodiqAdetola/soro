// Starts the fake backend and `soro console` on the e2e fixtures (spec 002 T015, T030), reads the
// one startup line `soro console` prints (the console's address with its per-session token) and
// hands it to the tests through the environment. Stops both when the run ends.
import { spawn, type ChildProcess } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

// Playwright loads this file as CommonJS.
const repoRoot = path.resolve(__dirname, '../..');
const fixtures = path.join(repoRoot, 'tools/tests/fixtures/console');

/** Resolves with the first line of a child's stdout that matches `pattern`. */
function firstLine(child: ChildProcess, pattern: RegExp, what: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffered = '';
    const timer = setTimeout(() => reject(new Error(`${what} did not start in time`)), 60_000);
    child.stdout!.on('data', (chunk: Buffer) => {
      buffered += chunk.toString('utf8');
      const line = buffered.split('\n').find((l) => pattern.test(l));
      if (line) {
        clearTimeout(timer);
        resolve(line.trim());
      }
    });
    child.on('exit', (code) => reject(new Error(`${what} exited with ${code}`)));
  });
}

export default async function globalSetup() {
  // Nothing to start before the first journey exists.
  if (!readdirSync(__dirname).some((f) => f.endsWith('.spec.ts'))) return;
  const backend = spawn(
    process.execPath,
    ['--import', 'tsx', path.join(fixtures, 'fake-backend.ts')],
    { cwd: path.join(repoRoot, 'tools'), stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const backendUrl = (await firstLine(backend, /^http:\/\/127\.0\.0\.1:\d+/, 'fake backend')).split(
    /\s/,
  )[0]!;
  const consoleServer = spawn(
    'pnpm',
    [
      '-s',
      'soro',
      'console',
      '--port',
      '0',
      '--courses',
      path.join(fixtures, 'courses'),
      '--drafts',
      path.join(fixtures, 'drafts'),
      '--cache',
      path.join(fixtures, 'cache'),
    ],
    {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, SORO_BACKEND_URL: backendUrl, AI_LIVE: '0' },
    },
  );
  const startUrl = (
    await firstLine(consoleServer, /http:\/\/127\.0\.0\.1:\d+\//, 'soro console')
  ).match(/http:\/\/127\.0\.0\.1:\d+\/\S*/)![0];
  process.env.SORO_CONSOLE_E2E_URL = startUrl;
  process.env.SORO_CONSOLE_E2E_ORIGIN = new URL(startUrl).origin;
  process.env.SORO_CONSOLE_E2E_BACKEND = backendUrl;
  return async () => {
    consoleServer.kill();
    backend.kill();
  };
}
