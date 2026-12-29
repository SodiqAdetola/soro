// Spec 002 T099 (SC-005): every operation of the bridge (contracts/local-api.md) is exercised by a
// test in this folder: its path, with any IDs filled in, appears in a test that calls it.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OPERATIONS } from '../../src/console-server/routes.ts';

const dir = path.dirname(new URL(import.meta.url).pathname);
const sources = readdirSync(dir)
  .filter((f) => f.endsWith('.test.ts') && f !== 'parity-coverage.test.ts')
  .map((f) => readFileSync(path.join(dir, f), 'utf8'))
  .join('\n');

describe('every bridge operation has a test', () => {
  it.each(OPERATIONS.map((o) => [o.method, o.path] as const))('%s %s', (_method, p) => {
    const pattern = new RegExp(
      p
        .split('/')
        .map((seg) =>
          seg.startsWith(':') ? '[^/\'"`?]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        )
        .join('/'),
    );
    expect(pattern.test(sources)).toBe(true);
  });
});
