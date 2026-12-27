// The budget guard (contracts/ai-interface.md "Cost"; research A14). Every call is logged with
// its cost; before a call, the guard checks every limit that applies to the task and fails
// closed with BUDGET_EXCEEDED: when the call would cross a limit, when the task has no limit at
// all, and when spending cannot be read. Periods are UTC days and UTC calendar months.
export type Period = 'day' | 'month';

/** One limit, on one task or shared by several (`tasks`: their spending is added together, so
 * one cap covers them all). Without `env`, spending in every environment counts towards it.
 * `from` and `until` (UTC dates, YYYY-MM-DD; `until` excluded) limit when it is in force, so a
 * cap can change for a given month; with neither, it is always in force. A date that cannot be
 * read puts the limit out of force, so a task left with no limit in force is refused. */
export type BudgetLimit = ({ task: string; tasks?: never } | { tasks: string[]; task?: never }) & {
  period: Period;
  limitUsd: number;
  env?: string;
  from?: string;
  until?: string;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const utcDay = (d: string) => (DATE.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN);

/** Whether a limit is in force at `now`. */
export function inForce(l: BudgetLimit, now: Date): boolean {
  const t = now.getTime();
  if (l.from !== undefined && !(utcDay(l.from) <= t)) return false;
  if (l.until !== undefined && !(t < utcDay(l.until))) return false;
  return true;
}

/** The tasks a limit covers. */
export const limitTasks = (l: BudgetLimit): readonly string[] =>
  l.tasks ?? (l.task === undefined ? [] : [l.task]);

/** One logged call (`ai_calls` in the backend; a JSONL file in `tools/`). */
export type CostEntry = {
  requestId: string;
  task: string;
  provider: string;
  model: string;
  promptId?: string;
  promptVersion?: string;
  costUsd: number;
  latencyMs: number;
  env: string;
  /** ISO 8601. */
  at: string;
  actor: string;
  /** Text-to-speech calls only (T250). */
  clipFingerprint?: string;
  characters?: number;
  /** A cache hit: no provider call, zero cost (T250). */
  reuse?: boolean;
};

export interface CostLog {
  /** Total cost of `task` since `since`, in `env` (or every environment when omitted). */
  spent(q: { task: string; since: Date; env?: string }): Promise<number>;
  append(entry: CostEntry): Promise<void>;
}

export function periodStart(period: Period, now: Date): Date {
  return period === 'day'
    ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export const sumSpent = (
  entries: readonly CostEntry[],
  q: { task: string; since: Date; env?: string },
): number =>
  entries
    .filter(
      (e) =>
        e.task === q.task &&
        (q.env === undefined || e.env === q.env) &&
        Date.parse(e.at) >= q.since.getTime(),
    )
    .reduce((s, e) => s + e.costUsd, 0);

/** An in-memory cost log, for tests and short runs. */
export function memoryCostLog(initial: CostEntry[] = []): CostLog & { entries: CostEntry[] } {
  const entries = [...initial];
  return {
    entries,
    spent: async (q) => sumSpent(entries, q),
    append: async (e) => {
      entries.push(e);
    },
  };
}

export type BudgetCheck = { ok: true } | { ok: false; error: 'BUDGET_EXCEEDED' };

export type BudgetGuard = {
  check(task: string, estimatedCostUsd: number): Promise<BudgetCheck>;
  record(entry: CostEntry): Promise<void>;
};

const EXCEEDED: BudgetCheck = { ok: false, error: 'BUDGET_EXCEEDED' };

export function createBudgetGuard(opts: {
  limits: readonly BudgetLimit[];
  log: CostLog;
  env: string;
  now: () => Date;
}): BudgetGuard {
  return {
    async check(task, estimate) {
      if (!(estimate >= 0)) return EXCEEDED;
      const now = opts.now();
      const applicable = opts.limits.filter(
        (l) =>
          limitTasks(l).includes(task) &&
          (l.env === undefined || l.env === opts.env) &&
          inForce(l, now),
      );
      if (!applicable.length) return EXCEEDED;
      try {
        for (const l of applicable) {
          let spent = 0;
          for (const t of limitTasks(l)) {
            spent += await opts.log.spent({
              task: t,
              since: periodStart(l.period, now),
              ...(l.env !== undefined ? { env: l.env } : {}),
            });
          }
          // Cents are compared in integer micro-dollars so 4.9 + 0.1 is exactly 5.
          const micro = (n: number) => Math.round(n * 1e6);
          if (micro(spent) + micro(estimate) > micro(l.limitUsd)) return EXCEEDED;
        }
      } catch {
        return EXCEEDED;
      }
      return { ok: true };
    },
    record: (entry) => opts.log.append(entry),
  };
}
