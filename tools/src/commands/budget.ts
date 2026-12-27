// `soro budget status [--month YYYY-MM]` (spec 002 T059; contracts/tools-cli-additions.md;
// data-model.md `BudgetStatus`; research D11). Each spending cap in force in the month, with what
// the cost log on this machine says was spent under it in that month and what is left. It uses the
// budget guard's own rules (ai/src/budget.ts): a cap with `tasks` is shared by them, one with `env`
// counts that environment only, and `from`/`until` set when it is in force. Read-only, offline.
import { inForce, limitTasks, type BudgetLimit } from '@soro/ai';
import { costLogPath, jsonlCostLog, loadBudgetLimits } from '../lib/ai.ts';
import { UsageError, type Command } from '../lib/command.ts';

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const micro = (n: number) => Math.round(n * 1e6);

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
      const start = new Date(Date.UTC(year, month, 1));
      const end = new Date(Date.UTC(year, month + 1, 1));
      const entries = jsonlCostLog(costLogPath(ctx)).read();
      const caps = (loadBudgetLimits(ctx) as BudgetLimit[])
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
            .reduce((s, e) => s + e.costUsd, 0);
          return {
            tasks,
            ...(l.env !== undefined ? { env: l.env } : {}),
            limitUsd: l.limitUsd,
            spentUsd: round6(spent),
            leftUsd: round6(Math.max(0, l.limitUsd - spent)),
            reached: micro(spent) >= micro(l.limitUsd),
          };
        });
      const label = `${year}-${String(month + 1).padStart(2, '0')}`;
      return { ok: true, data: { month: label, caps }, errors: [], warnings: [] };
    },
  };
}
