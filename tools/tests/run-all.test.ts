// scripts/run-all.mjs: every suite runs even when an earlier one fails, all failures are
// reported together at the end, and the exit code is non-zero if any suite failed.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runAll = (...suites: string[]) =>
  spawnSync(process.execPath, [path.join(repoRoot, 'scripts/run-all.mjs'), ...suites], {
    encoding: 'utf8',
  });
const node = (code: string) => `${JSON.stringify(process.execPath)} -e ${JSON.stringify(code)}`;

describe('run-all', () => {
  it('runs every suite after a failure and reports all failures together', () => {
    const r = runAll(
      `first=${node('process.exit(3)')}`,
      `second=${node("console.log('second ran')")}`,
      `third=${node('process.exit(1)')}`,
    );
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('second ran');
    const summary = r.stdout.slice(r.stdout.lastIndexOf('Summary'));
    expect(summary).toMatch(/✗ first \(exit 3\)/);
    expect(summary).toMatch(/✓ second/);
    expect(summary).toMatch(/✗ third \(exit 1\)/);
    expect(summary).toMatch(/2 of 3 failed: first, third/);
  });

  it('exits 0 when every suite passes', () => {
    const r = runAll(`a=${node('')}`, `b=${node('')}`);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/all 2 passed/);
  });

  it('refuses an argument that is not name=command', () => {
    expect(runAll('nonsense').status).toBe(2);
  });
});
