// Spec 002 T080 (SC-005; FR-027, FR-028, FR-028a): the report operations make the backend
// requests, and return the outcomes, of the matching commands.
import { describe, expect, it } from 'vitest';
import { checkCommand } from '../../src/commands/check.ts';
import { contentLifecycleCommands } from '../../src/commands/content-lifecycle.ts';
import { reviewCommands, reviewReportsCommands } from '../../src/commands/review.ts';
import type { FetchFn } from '../../src/lib/backend.ts';
import { buildConsoleFixtures, COURSE_ID, type Report } from '../fixtures/console/build.ts';
import type { Call } from '../helpers/fake-backend.ts';
import { maintainerToken, reviewerToken } from './auth-fixtures.ts';
import { contentHandler } from './content-backend.ts';
import { parity } from './parity.ts';

const NOW = new Date('2026-12-27T12:00:00Z');
const REPORTS = ['3f0c9a52-6d1e-4b7a-9c2e-0a1b2c3d4e5f', '9b1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6'];

const commands = (f: FetchFn) => [
  ...reviewCommands(f, () => NOW),
  ...reviewReportsCommands(f, () => NOW),
  ...contentLifecycleCommands(f, () => NOW),
  checkCommand(f, () => NOW),
];

/** A fresh backend per side: content items and the fixture's reports. */
function backend() {
  return () => {
    const fx = buildConsoleFixtures();
    const content = contentHandler(fx.rows);
    const reports: Report[] = fx.reports;
    return (call: Call) => {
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
          })),
        };
      }
      if (p === '/rest/v1/rpc/problem_reports_resolve')
        return { body: { resolved: (b.reportIds as string[]).length } };
      if (p === '/rest/v1/rpc/content_correct') return { body: 2 };
      if (p === '/rest/v1/rpc/content_withdraw') return { body: null };
      return content(call);
    };
  };
}
const setup = () => {
  const fx = buildConsoleFixtures();
  return { courses: fx.courses, drafts: fx.drafts };
};

describe('report operations', () => {
  it('GET /reports matches soro review reports list, with each exercise as the learner met it', async () => {
    const r = await parity({
      argv: ['review', 'reports', 'list', '--status', 'open'],
      request: { method: 'GET', path: '/reports?status=open' },
      commands,
      freshBackend: backend(),
      setup,
    });
    expect(r.bridge.calls).toEqual(r.cli.calls);
    const groups = r.bridge.outcome.data as {
      exerciseId: string;
      exercise?: { prompt: string[]; expected: string[]; direction: string };
    }[];
    expect(groups.map((g) => g.exerciseId)).toEqual(
      (r.cli.outcome.data as { exerciseId: string }[]).map((g) => g.exerciseId),
    );
    expect(groups.find((g) => g.exerciseId === 'l1.e03')!.exercise).toMatchObject({
      direction: 'baseToTarget',
      expected: [expect.any(String)],
    });
  });

  it('POST /reports/resolve (dismiss) matches review reports resolve --resolution noAction', async () => {
    const r = await parity({
      argv: [
        'review',
        'reports',
        'resolve',
        '--exercise',
        'l1.e03',
        '--reports',
        REPORTS.join(','),
        '--resolution',
        'noAction',
        '--note',
        'answer is wrong',
      ],
      request: {
        method: 'POST',
        path: '/reports/resolve',
        body: {
          exerciseId: 'l1.e03',
          reportIds: REPORTS,
          resolution: 'noAction',
          note: 'answer is wrong',
        },
      },
      commands,
      freshBackend: backend(),
      setup,
    });
    expect(r.bridge.calls).toEqual(r.cli.calls);
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
  });

  it('dismissing needs a note', async () => {
    const r = await parity({
      argv: ['review', 'reports', 'list'],
      request: {
        method: 'POST',
        path: '/reports/resolve',
        body: { exerciseId: 'l1.e03', reportIds: REPORTS, resolution: 'noAction', note: ' ' },
      },
      commands,
      freshBackend: backend(),
      setup,
    });
    expect(r.bridge.status).toBe(400);
  });

  it('POST /reports/accept-answer matches soro review reports accept-answer (owner)', async () => {
    const r = await parity({
      argv: [
        'review',
        'reports',
        'accept-answer',
        '--course',
        COURSE_ID,
        '--exercise',
        'l1.e03',
        '--answer',
        'בָּכָ',
        '--reports',
        REPORTS.join(','),
      ],
      request: {
        method: 'POST',
        path: '/reports/accept-answer',
        body: { courseId: COURSE_ID, exerciseId: 'l1.e03', reportIds: REPORTS, answer: 'בָּכָ' },
      },
      commands,
      freshBackend: backend(),
      setup,
      token: maintainerToken,
    });
    expect(r.cli.outcome.ok).toBe(true);
    expect(r.bridge.calls).toEqual(r.cli.calls);
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
    const reviewer = await parity({
      argv: ['review', 'reports', 'list'],
      request: {
        method: 'POST',
        path: '/reports/accept-answer',
        body: { courseId: COURSE_ID, exerciseId: 'l1.e03', reportIds: REPORTS, answer: 'x' },
      },
      commands,
      freshBackend: backend(),
      setup,
      token: reviewerToken,
    });
    expect(reviewer.bridge.status).toBe(403);
  });

  it('POST /content/correct matches content correct then resolve corrected, as the caller', async () => {
    const r = await parity({
      argv: [
        'content',
        'correct',
        '--item',
        'zz.wH',
        '--text',
        'כּפָּ',
        '--author',
        'rev-owner',
        '--reason',
        'wrong mark',
      ],
      request: {
        method: 'POST',
        path: '/content/correct',
        body: { itemId: 'zz.wH', text: 'כּפָּ', reason: 'wrong mark' },
      },
      commands,
      freshBackend: backend(),
      setup,
      token: maintainerToken,
    });
    expect(r.bridge.calls).toEqual(r.cli.calls);
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
  });

  it('POST /content/withdraw with reports withdraws, then resolves them as withdrawn', async () => {
    const withdraw = await parity({
      argv: ['content', 'withdraw', '--item', 'zz.wG', '--reason', 'unsafe'],
      request: {
        method: 'POST',
        path: '/content/withdraw',
        body: {
          itemId: 'zz.wG',
          reason: 'unsafe',
          exerciseId: 'l4.e03',
          reportIds: ['5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'],
        },
      },
      commands,
      freshBackend: backend(),
      setup,
      token: maintainerToken,
    });
    const paths = withdraw.bridge.calls.map((c) => new URL(c.url).pathname);
    expect(paths).toEqual([
      '/rest/v1/rpc/content_withdraw',
      '/rest/v1/rpc/problem_reports_resolve',
    ]);
    expect(withdraw.bridge.calls[0]).toEqual(withdraw.cli.calls[0]);
    expect(withdraw.bridge.calls[1]!.body).toEqual({
      p: {
        exerciseId: 'l4.e03',
        reportIds: ['5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'],
        resolution: 'withdrawn',
        note: 'unsafe',
      },
    });
  });
});
