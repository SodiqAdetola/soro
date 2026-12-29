// T183: `soro report agreement` (contracts/tools-cli.md; FR-062): per language, exact content type
// and check, with sample sizes; `--rollup` adds prefix totals for information; `--json`.
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { reportCommands } from '../src/commands/report.ts';
import { backendEnv, captureIo, fakeBackend } from './helpers/fake-backend.ts';

const row = (
  contentType: string,
  checkId: string | null,
  n: number,
  aa: number,
  ar: number,
  ra: number,
) => ({
  languageCode: 'zz-synthetic',
  contentType,
  checkId,
  sampleSize: n,
  agreement: (aa + (n - aa - ar - ra)) / n,
  falseApproveRate: aa + ar ? ar / (aa + ar) : 0,
  confusion: {
    autoApproveHumanApprove: aa,
    autoApproveHumanReject: ar,
    autoReviewHumanApprove: ra,
    autoReviewHumanReject: n - aa - ar - ra,
  },
});
const REPORT = {
  reportId: '11111111-1111-4111-8111-111111111111',
  window: { from: '2026-11-01T00:00:00Z', to: '2026-12-04T00:00:00Z' },
  rows: [
    row('text.word', null, 10, 8, 1, 0),
    row('text.word', 'marks', 10, 9, 0, 0),
    row('text.sentence', null, 4, 2, 0, 1),
  ],
  archived: [{ label: 'before reset', count: 34 }],
  excluded: {
    total: 1,
    reasons: [{ reason: 'systemFault', count: 1 }],
    decisions: [{ eventId: 7, itemId: 'zz.a1', reason: 'systemFault', note: 'the schema bug' }],
  },
};
const ctx = { repoRoot: '/x', env: backendEnv, homeDir: '/x' };
const commands = (fetchFn: ReturnType<typeof fakeBackend>['fetchFn']) => [
  ...reportCommands(fetchFn, () => new Date('2026-12-04T00:00:00Z')),
];

describe('soro report agreement', () => {
  it('asks the backend for a stored report and returns its rows with sample sizes', async () => {
    const b = fakeBackend(() => ({ body: REPORT }));
    const cap = captureIo();
    const code = await main(
      [
        'report',
        'agreement',
        '--language',
        'zz-synthetic',
        '--since',
        '2026-11-01T00:00:00Z',
        '--json',
      ],
      ctx,
      cap.io,
      commands(b.fetchFn),
    );
    expect(code).toBe(0);
    expect(b.calls[0]!.url).toMatch(/\/rpc\/content_agreement_report$/);
    expect(b.calls[0]!.body).toEqual({
      language_code: 'zz-synthetic',
      content_type: null,
      threshold: null,
      window_from: '2026-11-01T00:00:00Z',
      window_to: '2026-12-04T00:00:00.000Z',
    });
    const out = cap.last();
    expect(out.data.reportId).toBe(REPORT.reportId);
    expect(out.data.excluded).toEqual(REPORT.excluded);
    expect(out.data.archived).toEqual(REPORT.archived);
    expect(out.data.rows.map((r: { sampleSize: number }) => r.sampleSize)).toEqual([10, 10, 4]);
  });

  it('--type passes the exact content type; --check keeps one check', async () => {
    const b = fakeBackend(() => ({ body: REPORT }));
    const cap = captureIo();
    await main(
      [
        'report',
        'agreement',
        '--language',
        'zz-synthetic',
        '--type',
        'text.word',
        '--check',
        'marks',
        '--json',
      ],
      ctx,
      cap.io,
      commands(b.fetchFn),
    );
    expect((b.calls[0]!.body as { content_type: string }).content_type).toBe('text.word');
    expect(cap.last().data.rows.map((r: { checkId: string }) => r.checkId)).toEqual(['marks']);
  });

  it('--rollup adds totals by prefix, marked as information only', async () => {
    const b = fakeBackend(() => ({ body: REPORT }));
    const cap = captureIo();
    await main(
      ['report', 'agreement', '--language', 'zz-synthetic', '--rollup', '--json'],
      ctx,
      cap.io,
      commands(b.fetchFn),
    );
    expect(cap.last().data.rollup).toEqual([
      expect.objectContaining({ prefix: 'text', sampleSize: 14, informationOnly: true }),
    ]);
  });

  it('needs --language', async () => {
    const cap = captureIo();
    expect(
      await main(['report', 'agreement', '--json'], ctx, cap.io, commands(fakeBackend().fetchFn)),
    ).toBe(2);
  });
});
