// Spec 002 T058 (data-model.md `BudgetStatus`): `soro budget status` from ai/config/budgets.json and
// the cost log, with the budget guard's own rules.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { budgetStatusCommand } from '../src/commands/budget.ts';
import { captureIo } from './helpers/fake-backend.ts';
import { repoRoot } from './console-server/bridge.ts';

function log(entries: { task: string; costUsd: number; at: string; env?: string }[]) {
  const f = path.join(mkdtempSync(path.join(tmpdir(), 'soro-cost-')), 'ai-calls.jsonl');
  writeFileSync(f, entries.map((e) => JSON.stringify({ env: 'dev', ...e })).join('\n') + '\n');
  return f;
}

async function budget(args: string[], file: string, now = new Date('2027-01-15T12:00:00Z')) {
  const io = captureIo();
  const code = await main(
    ['budget', 'status', ...args, '--json'],
    { repoRoot, env: { SORO_COST_LOG: file }, homeDir: '/nonexistent' },
    io.io,
    [budgetStatusCommand(() => now)],
  );
  return {
    code,
    data: io.last().data as {
      month: string;
      caps: {
        tasks: string[];
        limitUsd: number;
        spentUsd: number;
        leftUsd: number;
        reached: boolean;
      }[];
    },
  };
}

const DRAFT = ['draft.item', 'draft.sentence', 'draft.alternatives'];
const cap = (d: Awaited<ReturnType<typeof budget>>['data'], task: string) =>
  d.caps.find((c) => c.tasks.includes(task))!;

describe('soro budget status', () => {
  const file = log([
    { task: 'draft.item', costUsd: 1.1234564, at: '2027-01-02T10:00:00Z' },
    { task: 'draft.sentence', costUsd: 2.5, at: '2027-01-20T10:00:00Z' },
    { task: 'draft.alternatives', costUsd: 0.000001, at: '2027-01-31T23:59:59Z' },
    { task: 'draft.item', costUsd: 4, at: '2026-12-31T23:59:59Z' },
    { task: 'tts.synthesize', costUsd: 5, at: '2027-01-03T00:00:00Z' },
    { task: 'draft.item', costUsd: 9, at: '2027-02-01T00:00:00Z' },
  ]);

  it('January 2027: the $15 drafting cap in force, spent from the log to 6 decimal places', async () => {
    const { code, data } = await budget([], file);
    expect(code).toBe(0);
    expect(data.month).toBe('2027-01');
    expect(cap(data, 'draft.item')).toEqual({
      tasks: DRAFT,
      limitUsd: 15,
      spentUsd: 3.623457,
      leftUsd: 11.376543,
      reached: false,
    });
    // Voicing, drafting and the language check.
    expect(data.caps).toHaveLength(3);
  });

  it('a cap at its limit is reached', async () => {
    const { data } = await budget(['--month', '2027-01'], file);
    expect(cap(data, 'tts.synthesize')).toMatchObject({
      limitUsd: 5,
      spentUsd: 5,
      leftUsd: 0,
      reached: true,
    });
  });

  it('December 2026: the $8 drafting cap; February 2027: $5; counting only that month', async () => {
    const dec = await budget(['--month', '2026-12'], file);
    expect(cap(dec.data, 'draft.item')).toMatchObject({ limitUsd: 8, spentUsd: 4, reached: false });
    const feb = await budget(['--month', '2027-02'], file);
    expect(cap(feb.data, 'draft.item')).toMatchObject({
      limitUsd: 5,
      spentUsd: 9,
      leftUsd: 0,
      reached: true,
    });
  });

  it('an empty or missing cost log spends nothing; a bad month is a usage error', async () => {
    const { data } = await budget(['--month', '2027-03'], path.join(tmpdir(), 'no-such-log.jsonl'));
    expect(data.caps.every((c) => c.spentUsd === 0 && !c.reached)).toBe(true);
    const bad = await budget(['--month', '2027-13'], file);
    expect(bad.code).toBe(2);
  });
});
