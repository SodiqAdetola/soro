// Spec 002 T035 (FR-005a, FR-005b): a hosted build leaves out every owner route and module. The
// block list is checked here on every run; with SORO_TEST_HOSTED_EXPORT=1 (the console CI job)
// the hosted static export itself is built and searched.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { hostedBlockList, isHosted } = require('../hosted.js') as {
  hostedBlockList(root: string): RegExp[];
  isHosted(env: Record<string, string | undefined>): boolean;
};

const root = path.resolve(__dirname, '..');
const blocked = (rel: string) => hostedBlockList(root).some((r) => r.test(path.join(root, rel)));

describe('hosted build', () => {
  it('is chosen by SORO_CONSOLE_MODE=hosted only', () => {
    expect(isHosted({ SORO_CONSOLE_MODE: 'hosted' })).toBe(true);
    expect(isHosted({})).toBe(false);
    expect(isHosted({ SORO_CONSOLE_MODE: 'local' })).toBe(false);
  });

  it('blocks the owner routes, owner modules and the owner gateway, and nothing else', () => {
    for (const rel of [
      'app/owner/_layout.tsx',
      'app/owner/design.tsx',
      'src/owner/context.tsx',
      'src/gateway/owner.ts',
    ]) {
      expect(blocked(rel)).toBe(true);
    }
    for (const rel of [
      'app/_layout.tsx',
      'app/reports.tsx',
      'src/gateway/review.ts',
      'src/gateway/owners-note.ts',
      'src/review/owner-hint.tsx',
    ]) {
      expect(blocked(rel)).toBe(false);
    }
  });

  const exportIt = process.env.SORO_TEST_HOSTED_EXPORT === '1' ? it : it.skip;
  exportIt(
    'a hosted export contains no owner route or module',
    () => {
      const out = mkdtempSync(path.join(tmpdir(), 'soro-console-hosted-'));
      execFileSync('pnpm', ['exec', 'expo', 'export', '-p', 'web', '--output-dir', out], {
        cwd: root,
        env: { ...process.env, SORO_CONSOLE_MODE: 'hosted', CI: '1' },
        stdio: 'ignore',
      });
      const files = readdirSync(out, { recursive: true }).map(String);
      expect(files.some((f) => f.split(path.sep).includes('owner'))).toBe(false);
      expect(existsSync(path.join(out, 'index.html'))).toBe(true);
      for (const f of files.filter((f) => f.endsWith('.js'))) {
        const js = readFileSync(path.join(out, f), 'utf8');
        expect(js).not.toMatch(/owner\/_layout|src\/owner\/|gateway\/owner/);
      }
    },
    600_000,
  );
});
