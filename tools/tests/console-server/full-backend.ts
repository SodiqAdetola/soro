// The whole bridge for the cross-cutting tests (spec 002 T097, T099): every real command a
// console operation calls, wired to one stateful fake backend over the console fixtures.
import { contentPullCommand } from '../../src/commands/content-pull.ts';
import { checkCommand } from '../../src/commands/check.ts';
import { contentLifecycleCommands } from '../../src/commands/content-lifecycle.ts';
import { designCommands } from '../../src/commands/design.ts';
import { budgetStatusCommand } from '../../src/commands/budget.ts';
import { packBuildCommand } from '../../src/commands/pack-build.ts';
import { reviewCommands, reviewReportsCommands } from '../../src/commands/review.ts';
import { spotCheckRecordCommand, spotCheckStatusCommand } from '../../src/commands/spot-check.ts';
import { statusCommand } from '../../src/commands/status.ts';
import type { FetchFn } from '../../src/lib/backend.ts';
import type { Command } from '../../src/lib/command.ts';
import type { Row, Report } from '../fixtures/console/build.ts';
import { COURSE_ID } from '../fixtures/console/build.ts';
import type { Call } from '../helpers/fake-backend.ts';
import { contentHandler } from './content-backend.ts';

const NOW = new Date('2026-12-27T12:00:00Z');

export const allCommands = (f: FetchFn): Command[] => [
  ...reviewCommands(f, () => NOW),
  ...reviewReportsCommands(f, () => NOW),
  ...contentLifecycleCommands(f, () => NOW),
  checkCommand(f, () => NOW),
  statusCommand(f),
  contentPullCommand(f),
  budgetStatusCommand(() => NOW),
  spotCheckRecordCommand,
  spotCheckStatusCommand,
  ...designCommands(() => NOW),
  packBuildCommand,
];

/** Content items, problem reports, corrections and withdrawals, kept in memory. */
export function fullHandler(rows: Row[], reports: Report[]) {
  const content = contentHandler(rows);
  return (call: Call): { status?: number; body: unknown } => {
    const p = new URL(call.url).pathname;
    const b = ((call.body as { p?: Record<string, unknown> }) ?? {}).p ?? {};
    if (p === '/rest/v1/rpc/problem_reports_list') {
      const open = reports.filter((r) => r.status === (b.status ?? 'open'));
      return {
        body: [...new Set(open.map((r) => r.exerciseId))].sort().map((exerciseId) => ({
          exerciseId,
          languageCode: 'zz-synthetic',
          courseId: COURSE_ID,
          lessonId: open.find((r) => r.exerciseId === exerciseId)!.lessonId,
          reportIds: open
            .filter((r) => r.exerciseId === exerciseId)
            .map((r) => r.reportId)
            .sort(),
          reasons: {},
          answers: [],
          itemIds: [],
        })),
      };
    }
    if (p === '/rest/v1/rpc/problem_reports_resolve') {
      for (const r of reports)
        if ((b.reportIds as string[]).includes(r.reportId)) r.status = 'resolved';
      return { body: { resolved: (b.reportIds as string[]).length } };
    }
    if (p === '/rest/v1/rpc/content_correct') return { body: 2 };
    if (p === '/rest/v1/rpc/content_withdraw') return { body: null };
    return content(call);
  };
}
