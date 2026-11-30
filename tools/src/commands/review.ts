// `soro review queue|assign|decide` (T131; contracts/tools-cli.md; data-model.md "Approval state
// machine"; Principle IV v2.0.0).
//
// queue   lists the items in review for the caller's languages, each with its validation result
//         (score, verdict and per-check results), so the reviewer sees the evidence next to the
//         item.
// assign  puts items in a reviewer's queue (`content_assign_review`, admin).
// decide  records the reviewer's decision (`content_review_decision`) with the policy in force
//         for the item's language and content type, read from the bundle. The backend records
//         the agreement with the automated verdict (FR-062).
//
// No real (non-dev) item may be approved before the Yoruba profile review (T159): that is a
// process gate on the reviewer, not a code path.
import { contentTypeSchema } from '@soro/content-schema';
import { get, post, type FetchFn } from '../lib/backend.ts';
import { loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import { contentRoot } from '../lib/paths.ts';

type ItemRow = {
  item_id: string;
  version: number;
  language_code: string;
  kind: string;
  content_type: string;
  text: string | null;
  media_path: string | null;
  approval_status: string;
  approval: {
    validation?: {
      score: number;
      verdict: string;
      checks: { checkId: string; verdict: string; score: number; details?: unknown }[];
    };
  };
};

const ITEM_COLUMNS =
  'item_id,version,language_code,kind,content_type,text,media_path,approval_status,approval';

/** What the reviewer sees for one item: the content beside its validation evidence. */
export const reviewView = (r: ItemRow) => ({
  itemId: r.item_id,
  version: r.version,
  languageCode: r.language_code,
  contentType: r.content_type,
  ...(r.text !== null ? { text: r.text } : {}),
  ...(r.media_path !== null ? { mediaPath: r.media_path } : {}),
  status: r.approval_status,
  validation: r.approval.validation
    ? {
        score: r.approval.validation.score,
        verdict: r.approval.validation.verdict,
        checks: r.approval.validation.checks.map((c) => ({
          checkId: c.checkId,
          verdict: c.verdict,
          score: c.score,
          ...(c.details ? { details: c.details } : {}),
        })),
      }
    : null,
});

const itemList = (v: unknown): string[] => {
  if (typeof v !== 'string' || !v.trim()) throw new UsageError('--items is required');
  const ids = v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const id of ids) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) throw new UsageError(`bad item ID: ${id}`);
  }
  return ids;
};

export function reviewCommands(fetchFn: FetchFn): Command[] {
  const queue: Command = {
    name: 'review queue',
    summary: 'List the items in review for your languages, with their validation results.',
    usage: 'soro review queue [--language <code>]',
    options: { language: { type: 'string' } },
    async run(values, ctx): Promise<Outcome> {
      const lang =
        typeof values.language === 'string'
          ? `&language_code=eq.${encodeURIComponent(values.language)}`
          : '';
      const r = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_items?select=${ITEM_COLUMNS}&approval_status=eq.in_review${lang}&order=item_id,version`,
      );
      if (!r.ok) return r.outcome;
      return { ok: true, data: (r.data as ItemRow[]).map(reviewView), errors: [], warnings: [] };
    },
  };

  const assign: Command = {
    name: 'review assign',
    summary: "Put items in a reviewer's queue.",
    usage: 'soro review assign --items <id,id,…> --reviewer <reviewer id>',
    options: { items: { type: 'string' }, reviewer: { type: 'string' } },
    async run(values, ctx): Promise<Outcome> {
      const items = itemList(values.items);
      if (typeof values.reviewer !== 'string' || !/^rev-[a-z0-9-]+$/.test(values.reviewer)) {
        throw new UsageError('--reviewer must be a reviewer ID such as rev-xx-01');
      }
      const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_assign_review', {
        item_ids: items,
        reviewer: values.reviewer,
      });
      if (!r.ok) return r.outcome;
      return { ok: true, data: { assigned: r.data }, errors: [], warnings: [] };
    },
  };

  const decide: Command = {
    name: 'review decide',
    summary: 'Approve an item or request changes, under the policy in force.',
    usage:
      'soro review decide --item <id> [--version <n>] (--approve | --request-changes) [--note <text>] [--content <dir>]',
    options: {
      item: { type: 'string' },
      version: { type: 'string' },
      approve: { type: 'boolean' },
      'request-changes': { type: 'boolean' },
      note: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      const [itemId] = itemList(values.item);
      if (!values.approve === !values['request-changes']) {
        throw new UsageError('give exactly one of --approve or --request-changes');
      }
      const decision = values.approve ? 'approve' : 'requestChanges';
      const note = typeof values.note === 'string' ? values.note.trim() : '';
      if (decision === 'requestChanges' && !note) {
        throw new UsageError('--request-changes needs a --note');
      }
      const version = values.version === undefined ? undefined : Number(values.version);
      if (version !== undefined && (!Number.isInteger(version) || version < 1)) {
        throw new UsageError('--version must be a positive integer');
      }

      const q = version === undefined ? '' : `&version=eq.${version}`;
      const found = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_items?select=${ITEM_COLUMNS}&item_id=eq.${encodeURIComponent(itemId!)}${q}&order=version.desc&limit=1`,
      );
      if (!found.ok) return found.outcome;
      const row = (found.data as ItemRow[])[0];
      if (!row) return failed('NOT_FOUND', itemId!);

      // The policy in force for the item's language and exact content type (no inheritance).
      const bundle = loadBundle(contentRoot(values, ctx), row.language_code);
      if (!bundle.ok) return failed('BUNDLE_INVALID', row.language_code);
      const policy = bundle.value.approvalPolicy;
      const type = contentTypeSchema.parse(row.content_type);
      const entry = Object.hasOwn(policy.contentTypes, type)
        ? policy.contentTypes[type]
        : undefined;
      if (!entry) return failed('CONTENT_TYPE_UNDECLARED', `${row.language_code} ${type}`);

      const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_review_decision', {
        item_id: row.item_id,
        version: row.version,
        decision,
        note: note || null,
        policy: { policyId: policy.policyId, policyVersion: policy.version, mode: entry.mode },
      });
      if (!r.ok) return { ...r.outcome, data: { item: reviewView(row) } };
      return {
        ok: true,
        data: {
          item: reviewView(row),
          decision,
          policy: { policyId: policy.policyId, policyVersion: policy.version, mode: entry.mode },
        },
        errors: [],
        warnings: [],
      };
    },
  };

  return [queue, assign, decide];
}
