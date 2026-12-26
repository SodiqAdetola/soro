// T124/T125: the budget guard fails closed with BUDGET_EXCEEDED (contracts/ai-interface.md
// "Cost"; research A14). Limits are per task, per period (UTC day or calendar month) and
// optionally per environment.
import { describe, expect, it } from 'vitest';
import { createBudgetGuard, memoryCostLog, periodStart, type BudgetLimit } from '../src/budget.ts';
import { readFileSync } from 'node:fs';

const budgets = JSON.parse(
  readFileSync(new URL('../config/budgets.json', import.meta.url), 'utf8'),
);

const NOW = new Date('2026-11-30T12:00:00Z');
const call = (task: string, costUsd: number, at: string, env = 'dev') => ({
  requestId: `r-${Math.random()}`,
  task,
  provider: 'p',
  model: 'm',
  costUsd,
  latencyMs: 1,
  env,
  at,
  actor: 'tools',
});

describe('periodStart', () => {
  it('uses UTC days and UTC calendar months', () => {
    expect(periodStart('day', new Date('2026-11-30T23:59:59-05:00')).toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    expect(periodStart('month', NOW).toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });
});

describe('budget guard', () => {
  const limits: BudgetLimit[] = [{ task: 'draft.sentence', period: 'day', limitUsd: 1 }];

  it('allows a call that fits the limit', async () => {
    const g = createBudgetGuard({ limits, log: memoryCostLog(), env: 'dev', now: () => NOW });
    expect(await g.check('draft.sentence', 0.5)).toEqual({ ok: true });
  });

  it('fails closed with BUDGET_EXCEEDED when the call would exceed the limit', async () => {
    const log = memoryCostLog([call('draft.sentence', 0.8, '2026-11-30T01:00:00Z')]);
    const g = createBudgetGuard({ limits, log, env: 'dev', now: () => NOW });
    expect(await g.check('draft.sentence', 0.3)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
    expect(await g.check('draft.sentence', 0.2)).toEqual({ ok: true });
  });

  it('counts only spending inside the current period', async () => {
    const log = memoryCostLog([call('draft.sentence', 5, '2026-11-29T23:59:59Z')]);
    const g = createBudgetGuard({ limits, log, env: 'dev', now: () => NOW });
    expect(await g.check('draft.sentence', 0.9)).toEqual({ ok: true });
  });

  it('fails closed for a task with no configured limit', async () => {
    const g = createBudgetGuard({ limits, log: memoryCostLog(), env: 'dev', now: () => NOW });
    expect(await g.check('draft.item', 0)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
  });

  it('fails closed when the cost log cannot be read', async () => {
    const g = createBudgetGuard({
      limits,
      log: {
        spent: async () => {
          throw new Error('disk');
        },
        append: async () => {},
      },
      env: 'dev',
      now: () => NOW,
    });
    expect(await g.check('draft.sentence', 0)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
  });

  it('a limit scoped to one environment ignores the others; an unscoped one counts all', async () => {
    const log = memoryCostLog([
      call('t', 0.9, '2026-11-30T01:00:00Z', 'prod'),
      call('u', 0.9, '2026-11-30T01:00:00Z', 'prod'),
    ]);
    const g = createBudgetGuard({
      limits: [
        { task: 't', period: 'day', limitUsd: 1, env: 'dev' },
        { task: 'u', period: 'day', limitUsd: 1 },
      ],
      log,
      env: 'dev',
      now: () => NOW,
    });
    expect(await g.check('t', 0.5)).toEqual({ ok: true });
    expect(await g.check('u', 0.5)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
  });

  it('every applicable limit must hold (day and month)', async () => {
    const log = memoryCostLog([call('t', 9, '2026-11-02T00:00:00Z')]);
    const g = createBudgetGuard({
      limits: [
        { task: 't', period: 'day', limitUsd: 5 },
        { task: 't', period: 'month', limitUsd: 10 },
      ],
      log,
      env: 'dev',
      now: () => NOW,
    });
    expect(await g.check('t', 2)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
  });

  it('rejects a negative estimate', async () => {
    const g = createBudgetGuard({ limits, log: memoryCostLog(), env: 'dev', now: () => NOW });
    expect(await g.check('draft.sentence', -1)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
  });
});

describe('the text-to-speech cap (decided 2026-11-30)', () => {
  const limits = budgets.limits as BudgetLimit[];

  it('caps tts.synthesize at $5 per UTC calendar month, across environments', () => {
    const tts = limits.filter((l) => l.task === 'tts.synthesize');
    expect(tts).toEqual([{ task: 'tts.synthesize', period: 'month', limitUsd: 5 }]);
  });

  it('refuses the call that would cross $5 before it is made', async () => {
    const log = memoryCostLog([
      call('tts.synthesize', 3, '2026-11-01T00:00:00Z', 'dev'),
      call('tts.synthesize', 1.9, '2026-11-20T00:00:00Z', 'prod'),
      call('tts.synthesize', 4, '2026-10-31T23:59:59Z', 'dev'),
    ]);
    const g = createBudgetGuard({ limits, log, env: 'dev', now: () => NOW });
    expect(await g.check('tts.synthesize', 0.1)).toEqual({ ok: true });
    expect(await g.check('tts.synthesize', 0.11)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
    // A new month starts again from zero.
    const dec = createBudgetGuard({
      limits,
      log,
      env: 'dev',
      now: () => new Date('2026-12-01T00:00:00Z'),
    });
    expect(await dec.check('tts.synthesize', 4.99)).toEqual({ ok: true });
  });
});

describe('the text drafting cap (decided 2026-12-26, R-12)', () => {
  const limits = budgets.limits as BudgetLimit[];
  const DRAFT = ['draft.item', 'draft.sentence', 'draft.alternatives'];

  it('is one $5 per UTC calendar month cap shared by the three drafting tasks, across environments', () => {
    expect(limits.filter((l) => l.tasks?.some((t) => DRAFT.includes(t)))).toEqual([
      { tasks: DRAFT, period: 'month', limitUsd: 5 },
    ]);
    expect(limits.filter((l) => l.task !== undefined && DRAFT.includes(l.task))).toEqual([]);
  });

  it('adds the three tasks together and refuses the call that would cross $5', async () => {
    const log = memoryCostLog([
      call('draft.item', 2, '2026-11-01T00:00:00Z', 'eval'),
      call('draft.sentence', 2, '2026-11-10T00:00:00Z', 'dev'),
      call('draft.alternatives', 0.9, '2026-11-20T00:00:00Z', 'prod'),
      call('tts.synthesize', 4, '2026-11-20T00:00:00Z', 'dev'),
      call('draft.item', 4, '2026-10-31T23:59:59Z', 'dev'),
    ]);
    const g = createBudgetGuard({ limits, log, env: 'eval', now: () => NOW });
    for (const t of DRAFT) {
      expect(await g.check(t, 0.1)).toEqual({ ok: true });
      expect(await g.check(t, 0.11)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
    }
    // Text-to-speech spending is its own cap.
    expect(await g.check('tts.synthesize', 1)).toEqual({ ok: true });
  });

  it('still fails closed for a text task with no limit (check.toneDiacritics)', async () => {
    const g = createBudgetGuard({ limits, log: memoryCostLog(), env: 'dev', now: () => NOW });
    expect(await g.check('check.toneDiacritics', 0)).toEqual({
      ok: false,
      error: 'BUDGET_EXCEEDED',
    });
  });
});
