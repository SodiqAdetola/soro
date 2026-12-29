// Starts the fake backend and `soro console` on the e2e fixtures (spec 002 T015, T030), reads the
// one startup line `soro console` prints (the console's address with its per-session token) and
// hands it to the tests through the environment. Stops both when the run ends, each as a whole
// process group, and fails if any of their processes is still running (processes.ts).
import type { ChildProcess } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnGroup, stopGroups } from './processes.ts';

// Playwright loads this file as CommonJS.
const repoRoot = path.resolve(__dirname, '../..');
// The fixture set is built into a temporary directory outside this repository (T030).
const fakeBackend = path.join(repoRoot, 'tools/tests/fixtures/console/fake-backend.ts');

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
  const started: { name: string; child: ChildProcess }[] = [];
  // Stopped however the run ends, even if starting the console fails.
  const stop = () => stopGroups(started);
  const backend = spawnGroup('pnpm', ['-s', 'exec', 'tsx', fakeBackend], {
    cwd: path.join(repoRoot, 'tools'),
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  started.push({ name: 'fake backend', child: backend });
  try {
    return await startConsole(backend, started, stop);
  } catch (e) {
    await stop().catch(() => {});
    throw e;
  }
}

async function startConsole(
  backend: ChildProcess,
  started: { name: string; child: ChildProcess }[],
  stop: () => Promise<void>,
) {
  // One line: `<backend url> <fixtures base directory>`.
  const [backendUrl, base] = (
    await firstLine(backend, /^http:\/\/127\.0\.0\.1:\d+ /, 'fake backend')
  ).split(' ') as [string, string];
  const consoleServer = spawnGroup(
    'pnpm',
    [
      '-s',
      'soro',
      'console',
      '--port',
      '0',
      '--courses',
      path.join(base, 'courses'),
      '--drafts',
      path.join(base, 'drafts'),
      '--cache',
      path.join(base, 'cache'),
    ],
    {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'inherit'],
      env: {
        ...process.env,
        SORO_BACKEND_URL: backendUrl,
        SORO_BACKEND_PUBLISHABLE_KEY: 'e2e-publishable',
        AI_LIVE: '0',
        // No real key, no live call, no real cost log: fixture providers, a Keychain item that
        // does not exist, and a cost log in the fixtures' temporary directory.
        SORO_AI_FIXTURES: '1',
        SORO_KEYCHAIN_SERVICE: 'soro-console-e2e-no-such-item',
        SORO_COST_LOG: path.join(base, 'ai-calls.jsonl'),
      },
    },
  );
  started.push({ name: 'soro console', child: consoleServer });
  const startUrl = (
    await firstLine(consoleServer, /http:\/\/127\.0\.0\.1:\d+\//, 'soro console')
  ).match(/http:\/\/127\.0\.0\.1:\d+\/\S*/)![0];
  // Keep reading their output, so neither writes to a closed pipe when stopped.
  backend.stdout!.resume();
  consoleServer.stdout!.resume();
  process.env.SORO_CONSOLE_E2E_URL = startUrl;
  process.env.SORO_CONSOLE_E2E_ORIGIN = new URL(startUrl).origin;
  process.env.SORO_CONSOLE_E2E_BACKEND = backendUrl;
  // The teardown: both groups stopped, and a check that nothing of them is left running.
  return stop;
}
