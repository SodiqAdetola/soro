// T281: `soro review reports list|resolve` (contracts/tools-cli.md; contracts/backend-api.md
// "Problem reports and error rates"; FR-098). Each report group shows its reasons and the typed
// answers sent; resolving as corrected or withdrawn points to `soro content correct|withdraw`.
// Recorded fixtures: the backend responses are fixed here, no network.
import { describe, expect, it } from 'vitest';
import { reviewReportsCommands } from '../src/commands/review.ts';
import { backendEnv, fakeBackend, type Call } from './helpers/fake-backend.ts';

const ctx = { repoRoot: '/x', env: backendEnv, homeDir: '/x' };
// Recorded from problem_reports_list (0012_problem_reports.sql).
const LIST = [
  {
    exerciseId: 'l1.e03',
    languageCode: 'yo',
    courseId: 'yo-from-en',
    lessonId: 'l1',
    itemIds: ['en.w1', 'yo.w1'],
    reasons: { correctRejected: 2, other: 1 },
    answers: [
      { typedAnswer: 'baso', reason: 'correctRejected' },
      { typedAnswer: 'bàṣọ', reason: 'correctRejected' },
    ],
    reportIds: ['4b0c2f3e-8d1a-4c5b-9e7f-0a1b2c3d4e5f', '5c1d3a4f-9e2b-4d6c-8f0a-1b2c3d4e5f6a'],
    first: '2026-12-01',
    last: '2026-12-04',
  },
];
const [list, resolve] = reviewReportsCommands(
  fakeBackend((c: Call) => ({
    body: c.url.endsWith('problem_reports_list') ? LIST : { resolved: 2 },
  })).fetchFn,
);

describe('soro review reports (T281)', () => {
  it('lists each exercise with its reasons and the typed answers sent', async () => {
    const backend = fakeBackend(() => ({ body: LIST }));
    const [l] = reviewReportsCommands(backend.fetchFn);
    const r = await l!.run({ language: 'yo' }, ctx);
    expect(r.ok).toBe(true);
    expect(backend.calls[0]).toMatchObject({
      url: 'https://project.example/rest/v1/rpc/problem_reports_list',
      // The RPC takes one jsonb argument, `p` (0012_problem_reports.sql).
      body: { p: { languageCode: 'yo', status: 'open' } },
    });
    expect(r.data).toEqual([
      expect.objectContaining({
        exerciseId: 'l1.e03',
        reasons: { correctRejected: 2, other: 1 },
        answers: [
          { typedAnswer: 'baso', reason: 'correctRejected' },
          { typedAnswer: 'bàṣọ', reason: 'correctRejected' },
        ],
        reportIds: LIST[0]!.reportIds,
      }),
    ]);
  });

  it('resolves reports, and points a correction or withdrawal to soro content correct|withdraw', async () => {
    const backend = fakeBackend(() => ({ body: { resolved: 2 } }));
    const [, res] = reviewReportsCommands(backend.fetchFn);
    const r = await res!.run(
      {
        exercise: 'l1.e03',
        reports: LIST[0]!.reportIds.join(','),
        resolution: 'corrected',
        note: 'added an accepted answer',
      },
      ctx,
    );
    expect(r.ok).toBe(true);
    expect(backend.calls[0]).toMatchObject({
      url: 'https://project.example/rest/v1/rpc/problem_reports_resolve',
      body: {
        p: {
          exerciseId: 'l1.e03',
          reportIds: LIST[0]!.reportIds,
          resolution: 'corrected',
          note: 'added an accepted answer',
        },
      },
    });
    expect(r.data).toMatchObject({ resolved: 2 });
    expect(r.warnings.map((w) => w.message).join(' ')).toMatch(/soro content correct/);
    const w = await res!.run({ exercise: 'l1.e03', reports: 'x', resolution: 'withdrawn' }, ctx);
    expect(w.warnings.map((x) => x.message).join(' ')).toMatch(/soro content withdraw/);
    const n = await res!.run({ exercise: 'l1.e03', reports: 'x', resolution: 'noAction' }, ctx);
    expect(n.warnings).toEqual([]);
  });

  it('refuses an unknown resolution or a missing exercise', async () => {
    await expect(
      resolve!.run({ exercise: 'e', reports: 'x', resolution: 'maybe' }, ctx),
    ).rejects.toThrow(/resolution/);
    await expect(resolve!.run({ reports: 'x', resolution: 'noAction' }, ctx)).rejects.toThrow(
      /exercise/,
    );
    expect(list).toBeDefined();
  });
});
