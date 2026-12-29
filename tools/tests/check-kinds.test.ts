// The two kinds of check (2026-12-29): integrity failures are system faults, quality checks are what
// a reviewer agrees or disagrees with. The backend decides what is held back and what counts in
// agreement figures, so its list of integrity checks must be the schema package's.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { checkKindOf, INTEGRITY_CHECKS, integrityFaults } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import type { Outcome } from '../src/lib/command.ts';
import { checkAndAssign } from '../src/console-server/queue-run.ts';
import { aggregate } from '../src/validators/aggregate.ts';
import { result } from '../src/validators/core.ts';
import { repoRoot } from './helpers/bundle.ts';

describe('check kinds', () => {
  it('the backend has the same integrity checks', () => {
    const sql = readFileSync(
      path.join(repoRoot, 'backend/supabase/migrations/0016_system_faults.sql'),
      'utf8',
    );
    const list = /content_check_kind[\s\S]*?'checkId' in \(([^)]*)\)/.exec(sql)![1]!;
    expect([...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()).toEqual(
      [...INTEGRITY_CHECKS].sort(),
    );
  });

  it('a known integrity check cannot call itself quality', () => {
    expect(checkKindOf({ checkId: 'schema', kind: 'quality' })).toBe('integrity');
    expect(checkKindOf({ checkId: 'marks' })).toBe('quality');
    expect(checkKindOf({ checkId: 'new-file-check', kind: 'integrity' })).toBe('integrity');
  });

  it('the score is the quality checks alone, and a fault never earns approval', () => {
    const run = (nfc: 'pass' | 'fail') =>
      aggregate({
        runId: 'r',
        item: { itemId: 'zz.w1', version: 1 },
        at: '2026-12-29T00:00:00Z',
        threshold: 0.9,
        checks: [result('nfc', nfc), result('marks', 'pass'), result('lexicon', 'flag')].map(
          (r) => ({ result: r, weight: 1 }),
        ),
      });
    expect(run('pass').score).toBe(0.75);
    expect(run('fail')).toMatchObject({ score: 0.75, verdict: 'review' });
    expect(integrityFaults(run('fail').checks).map((c) => c.checkId)).toEqual(['nfc']);
  });

  it('a run puts everything in review but what was held back', async () => {
    const calls: [string, unknown][] = [];
    const held: string[] = [];
    const ok = (data?: unknown): Outcome => ({ ok: true, data, errors: [], warnings: [] });
    const refused = await checkAndAssign(
      (name, values) => {
        calls.push([name, values.items]);
        return Promise.resolve(ok(name === 'check' ? { faults: [{ itemId: 'b' }] } : undefined));
      },
      {
        check: ['a', 'b', 'c'].map((itemId) => ({ itemId, languageCode: 'zz' })),
        assign: ['a', 'b', 'c'],
        reviewerId: 'rev-zz-01',
        onFaults: (ids) => held.push(...ids),
      },
    );
    expect(refused).toBeUndefined();
    expect(calls).toEqual([
      ['check', 'a,b,c'],
      ['review assign', 'a,c'],
    ]);
    expect(held).toEqual(['b']);
  });
});
