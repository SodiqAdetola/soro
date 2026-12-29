// `soro budget status [--month YYYY-MM]` (spec 002 T059; contracts/tools-cli-additions.md;
// data-model.md `BudgetStatus`; research D11). Each spending cap in force in the month, with what
// the cost log on this machine says was spent under it in that month and what is left. It uses the
// budget guard's own rules (ai/src/budget.ts): a cap with `tasks` is shared by them, one with `env`
// counts that environment only, and `from`/`until` set when it is in force. Read-only, offline.
import { inForce, limitTasks, periodStart, type BudgetLimit } from '@soro/ai';
import { costLogPath, jsonlCostLog, loadBudgetLimits } from '../lib/ai.ts';
import { UsageError, type Command, type Context } from '../lib/command.ts';

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
export const micro = (n: number) => Math.round(n * 1e6);

export type CapStatus = {
  tasks: string[];
  env?: string;
  limitUsd: number;
  spentUsd: number;
  leftUsd: number;
  reached: boolean;
};

/** Every monthly cap in force at the start of the month of `at`, with its spend that month. */
export function capsForMonth(ctx: Context, at: Date): CapStatus[] {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  const entries = jsonlCostLog(costLogPath(ctx)).read();
  return (loadBudgetLimits(ctx) as BudgetLimit[])
    .filter((l) => l.period === 'month' && inForce(l, start))
    .map((l) => {
      const tasks = [...limitTasks(l)];
      const spent = entries
        .filter(
          (e) =>
            tasks.includes(e.task) &&
            (l.env === undefined || e.env === l.env) &&
            Date.parse(e.at) >= start.getTime() &&
            Date.parse(e.at) < end.getTime(),
        )
        .reduce((sum, e) => sum + e.costUsd, 0);
      return {
        tasks,
        ...(l.env !== undefined ? { env: l.env } : {}),
        limitUsd: l.limitUsd,
        spentUsd: round6(spent),
        leftUsd: round6(Math.max(0, l.limitUsd - spent)),
        reached: micro(spent) >= micro(l.limitUsd),
      };
    });
}

/** The tightest cap that applies to `task` in `env` now, as the budget guard checks it (each cap
 * over its own period: a UTC day or month); undefined when none does, which the guard refuses. */
export function capFor(ctx: Context, task: string, env: string, now: Date): CapStatus | undefined {
  const entries = jsonlCostLog(costLogPath(ctx)).read();
  return (loadBudgetLimits(ctx) as BudgetLimit[])
    .filter(
      (l) =>
        limitTasks(l).includes(task) && (l.env === undefined || l.env === env) && inForce(l, now),
    )
    .map((l): CapStatus => {
      const tasks = [...limitTasks(l)];
      const since = periodStart(l.period, now).getTime();
      const spent = entries
        .filter(
          (e) =>
            tasks.includes(e.task) &&
            (l.env === undefined || e.env === l.env) &&
            Date.parse(e.at) >= since,
        )
        .reduce((sum, e) => sum + e.costUsd, 0);
      return {
        tasks,
        ...(l.env !== undefined ? { env: l.env } : {}),
        limitUsd: l.limitUsd,
        spentUsd: round6(spent),
        leftUsd: round6(Math.max(0, l.limitUsd - spent)),
        reached: micro(spent) >= micro(l.limitUsd),
      };
    })
    .sort((a, b) => a.leftUsd - b.leftUsd)[0];
}

export function budgetStatusCommand(now: () => Date = () => new Date()): Command {
  return {
    name: 'budget status',
    summary: 'Each spending cap in force in a month, with what was spent and what is left.',
    usage: 'soro budget status [--month YYYY-MM]',
    options: { month: { type: 'string' } },
    async run(values, ctx) {
      let year: number;
      let month: number; // 0-based
      if (typeof values.month === 'string') {
        const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(values.month);
        if (!m) throw new UsageError('--month must be YYYY-MM');
        year = Number(m[1]);
        month = Number(m[2]) - 1;
      } else {
        const d = now();
        year = d.getUTCFullYear();
        month = d.getUTCMonth();
      }
      const caps = capsForMonth(ctx, new Date(Date.UTC(year, month, 1)));
      const label = `${year}-${String(month + 1).padStart(2, '0')}`;
      return { ok: true, data: { month: label, caps }, errors: [], warnings: [] };
    },
  };
}
