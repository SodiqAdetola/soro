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

describe('dated limits', () => {
  const at = (iso: string) => () => new Date(iso);
  const dated: BudgetLimit[] = [
    { task: 't', period: 'month', limitUsd: 1, until: '2027-01-01' },
    { task: 't', period: 'month', limitUsd: 3, from: '2027-01-01', until: '2027-02-01' },
  ];

  it('applies a limit only from its from date (included) until its until date (excluded)', async () => {
    const g = (iso: string) =>
      createBudgetGuard({ limits: dated, log: memoryCostLog(), env: 'dev', now: at(iso) });
    expect(await g('2026-12-31T23:59:59Z').check('t', 1.5)).toEqual({
      ok: false,
      error: 'BUDGET_EXCEEDED',
    });
    expect(await g('2027-01-01T00:00:00Z').check('t', 1.5)).toEqual({ ok: true });
    // No limit in force after January: refused.
    expect(await g('2027-02-01T00:00:00Z').check('t', 0)).toEqual({
      ok: false,
      error: 'BUDGET_EXCEEDED',
    });
  });

  it('fails closed on a date it cannot read', async () => {
    const g = createBudgetGuard({
      limits: [{ task: 't', period: 'month', limitUsd: 5, from: '1 Jan 2027' }],
      log: memoryCostLog(),
      env: 'dev',
      now: at('2027-06-01T00:00:00Z'),
    });
    expect(await g.check('t', 0)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
  });
});

describe('the text drafting cap (decided 2026-12-26, R-12)', () => {
  const limits = budgets.limits as BudgetLimit[];
  const DRAFT = ['draft.item', 'draft.sentence', 'draft.alternatives'];
  const guard = (log: ReturnType<typeof memoryCostLog>, iso: string) =>
    createBudgetGuard({ limits, log, env: 'eval', now: () => new Date(iso) });

  it('is $5 a month, $8 in December 2026 and $15 in January 2027 only, then $5 again, shared by the three tasks', () => {
    expect(limits.filter((l) => l.tasks?.some((t) => DRAFT.includes(t)))).toEqual([
      { tasks: DRAFT, period: 'month', limitUsd: 5, until: '2026-12-01' },
      { tasks: DRAFT, period: 'month', limitUsd: 8, from: '2026-12-01', until: '2027-01-01' },
      { tasks: DRAFT, period: 'month', limitUsd: 15, from: '2027-01-01', until: '2027-02-01' },
      { tasks: DRAFT, period: 'month', limitUsd: 5, from: '2027-02-01' },
    ]);
    expect(limits.filter((l) => l.task !== undefined && DRAFT.includes(l.task))).toEqual([]);
  });

  it('adds the three tasks together and refuses the call that would cross $5 (November)', async () => {
    const log = memoryCostLog([
      call('draft.item', 2, '2026-11-01T00:00:00Z', 'eval'),
      call('draft.sentence', 2, '2026-11-10T00:00:00Z', 'dev'),
      call('draft.alternatives', 0.9, '2026-11-20T00:00:00Z', 'prod'),
      call('tts.synthesize', 4, '2026-11-20T00:00:00Z', 'dev'),
      call('draft.item', 4, '2026-10-31T23:59:59Z', 'dev'),
    ]);
    const g = guard(log, NOW.toISOString());
    for (const t of DRAFT) {
      expect(await g.check(t, 0.1)).toEqual({ ok: true });
      expect(await g.check(t, 0.11)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
    }
    // Text-to-speech spending is its own cap.
    expect(await g.check('tts.synthesize', 1)).toEqual({ ok: true });
  });

  it('allows $8 in December 2026, and refuses the call that would cross it (2026-12-28)', async () => {
    const log = memoryCostLog([
      call('draft.sentence', 4, '2026-11-30T23:59:59Z', 'dev'),
      call('draft.sentence', 3.54, '2026-12-28T02:00:00Z', 'dev'),
      call('draft.item', 4, '2026-12-29T02:00:00Z', 'dev'),
    ]);
    for (const day of ['2026-12-29T03:00:00Z', '2026-12-31T23:59:59Z']) {
      const dec = guard(log, day);
      expect(await dec.check('draft.sentence', 0.46)).toEqual({ ok: true });
      expect(await dec.check('draft.sentence', 0.47)).toEqual({
        ok: false,
        error: 'BUDGET_EXCEEDED',
      });
    }
  });

  it('allows $15 in January 2027, counting only January, and $5 again in February', async () => {
    const log = memoryCostLog([
      call('draft.sentence', 4.9, '2026-12-31T23:00:00Z', 'eval'),
      call('draft.item', 10, '2027-01-05T00:00:00Z', 'dev'),
      call('draft.alternatives', 4.5, '2027-01-20T00:00:00Z', 'dev'),
    ]);
    const jan = guard(log, '2027-01-31T23:59:59Z');
    expect(await jan.check('draft.item', 0.5)).toEqual({ ok: true });
    expect(await jan.check('draft.item', 0.51)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
    const feb = guard(log, '2027-02-01T00:00:00Z');
    expect(await feb.check('draft.item', 5)).toEqual({ ok: true });
    expect(await feb.check('draft.item', 5.01)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
    const later = guard(log, '2028-03-15T00:00:00Z');
    expect(await later.check('draft.sentence', 5.01)).toEqual({
      ok: false,
      error: 'BUDGET_EXCEEDED',
    });
  });

  it('gives check.toneDiacritics its own $2 a month, apart from drafting', async () => {
    const g = createBudgetGuard({ limits, log: memoryCostLog(), env: 'dev', now: () => NOW });
    expect(await g.check('check.toneDiacritics', 2)).toEqual({ ok: true });
    expect(await g.check('check.toneDiacritics', 2.01)).toMatchObject({ ok: false });
  });

  it('still fails closed for a text task with no limit', async () => {
    const g = createBudgetGuard({ limits, log: memoryCostLog(), env: 'dev', now: () => NOW });
    expect(await g.check('draft.distractors', 0)).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
  });
});
