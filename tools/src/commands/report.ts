// `soro report agreement` (T183; contracts/tools-cli.md; FR-062). Asks the backend for a stored
// agreement report (`content_agreement_report`), so its `reportId` can be cited as evidence for a
// policy change. Rows are per language, exact content type and check, with sample sizes.
// `--rollup` adds totals by content-type prefix for information only: evidence for a policy entry
// always uses the exact type.
//
// Only quality checks and undistorted decisions count (2026-12-29; backend 0016). `excluded` is
// every decision left out and why: `systemFault`, `anotherTake` (a clip not chosen among takes) or
// `checkError` (a quality check that could not run). `archived` is how many of the counted
// decisions were kept from content cleared since, by label (backend 0017).
import { post, type FetchFn } from '../lib/backend.ts';
import { UsageError, type Command } from '../lib/command.ts';

export type Excluded = {
  total: number;
  reasons: { reason: 'systemFault' | 'anotherTake' | 'checkError'; count: number }[];
  decisions: {
    eventId: number;
    itemId: string;
    version: number;
    contentType: string;
    at: string;
    reason: string;
    note: string | null;
    checkIds: string[];
  }[];
};

type Row = {
  languageCode: string;
  contentType: string;
  checkId: string | null;
  sampleSize: number;
  agreement: number;
  falseApproveRate: number;
  confusion: Record<string, number>;
};

export function reportCommands(fetchFn: FetchFn, now: () => Date = () => new Date()): Command[] {
  const agreement: Command = {
    name: 'report agreement',
    summary:
      'Agreement, false-approve rate, confusion matrix and sample size per language, exact content type and check.',
    usage:
      'soro report agreement --language <code> [--type <contentType>] [--check <checkId>] [--since <iso>] [--until <iso>] [--rollup]',
    options: {
      language: { type: 'string' },
      type: { type: 'string' },
      check: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      rollup: { type: 'boolean' },
    },
    async run(values, ctx) {
      if (typeof values.language !== 'string') throw new UsageError('--language is required');
      const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_agreement_report', {
        language_code: values.language,
        content_type: typeof values.type === 'string' ? values.type : null,
        threshold: null,
        window_from: typeof values.since === 'string' ? values.since : '1970-01-01T00:00:00Z',
        window_to: typeof values.until === 'string' ? values.until : now().toISOString(),
      });
      if (!r.ok) return r.outcome;
      const report = r.data as {
        reportId: string;
        window: unknown;
        rows: Row[];
        excluded?: Excluded;
        archived?: { label: string; count: number }[];
      };
      const rows =
        typeof values.check === 'string'
          ? report.rows.filter((x) => x.checkId === values.check)
          : report.rows;
      const data: Record<string, unknown> = {
        reportId: report.reportId,
        window: report.window,
        rows,
        ...(report.excluded ? { excluded: report.excluded } : {}),
        ...(report.archived ? { archived: report.archived } : {}),
      };
      if (values.rollup) {
        const by = new Map<string, { n: number; agree: number; aa: number; ar: number }>();
        for (const x of report.rows.filter((x) => x.checkId === null)) {
          const prefix = x.contentType.split('.')[0]!;
          const t = by.get(prefix) ?? { n: 0, agree: 0, aa: 0, ar: 0 };
          t.n += x.sampleSize;
          t.agree += x.agreement * x.sampleSize;
          t.aa += x.confusion.autoApproveHumanApprove ?? 0;
          t.ar += x.confusion.autoApproveHumanReject ?? 0;
          by.set(prefix, t);
        }
        data.rollup = [...by].map(([prefix, t]) => ({
          prefix,
          sampleSize: t.n,
          agreement: t.n ? t.agree / t.n : 0,
          falseApproveRate: t.aa + t.ar ? t.ar / (t.aa + t.ar) : 0,
          informationOnly: true,
        }));
      }
      return { ok: true, data, errors: [], warnings: [] };
    },
  };
  return [agreement];
}
