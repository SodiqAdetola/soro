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
// By sentence and learning item (T257; FR-090): review has two passes. `--pass text` shows every
// text part of a sentence or learning item together (text, meaning, accepted answers, tiles);
// `--pass audio` shows the clips of its target text, beside that text, once every text part is
// approved. `decide --sentence|--learning-item` records one `content_review_decision` per content
// item still in review, so approval records and agreement figures are unchanged; `--except` leaves
// parts undecided, and a part that fails stops the rest, which are reported as undone. Which parts
// make up a sentence or learning item is read from the course's `sentences.json` and
// `learning-items.json` (in the private repository).
//
// No real (non-dev) item may be approved before the Yoruba profile review (T159): that is a
// process gate on the reviewer, not a code path.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  contentTypeSchema,
  learningItemSchema,
  provenanceSchema,
  sentencesFileSchema,
  type LearningItem,
  type Sentence,
} from '@soro/content-schema';
import { get, post, type FetchFn } from '../lib/backend.ts';
import { loadBundle } from '../lib/bundle.ts';
import { checkCommand } from './check.ts';
import {
  failed,
  UsageError,
  type Command,
  type Context,
  type Outcome,
  type Values,
} from '../lib/command.ts';
import { contentRoot, coursesRoot, findCourseDir } from '../lib/paths.ts';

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

type Pass = 'text' | 'audio';
type Part = { role: string; itemId: string };
type ReviewUnit = { sentenceId?: string; learningItemId?: string; text: Part[]; target: string[] };

const passOf = (v: unknown): Pass => {
  if (v === undefined || v === 'text' || v === 'audio') return (v ?? 'text') as Pass;
  throw new UsageError('--pass must be text or audio');
};

const sentenceUnit = (s: Sentence): ReviewUnit => ({
  sentenceId: s.sentenceId,
  text: [
    { role: 'target', itemId: s.targetItemId },
    { role: 'meaning', itemId: s.meaningItemId },
    ...s.acceptedTargetItemIds.map((itemId) => ({ role: 'acceptedTarget', itemId })),
    ...s.acceptedMeaningItemIds.map((itemId) => ({ role: 'acceptedMeaning', itemId })),
    ...s.targetTileItemIds.map((itemId) => ({ role: 'targetTile', itemId })),
    ...s.baseTileItemIds.map((itemId) => ({ role: 'baseTile', itemId })),
  ],
  target: [s.targetItemId, ...s.acceptedTargetItemIds, ...s.targetTileItemIds],
});

const learningItemUnit = (li: LearningItem): ReviewUnit => ({
  learningItemId: li.learningItemId,
  text: [
    ...li.formItemIds.map((itemId) => ({ role: 'form', itemId })),
    { role: 'meaning', itemId: li.meaningItemId },
    ...(li.acceptedMeaningItemIds ?? []).map((itemId) => ({ role: 'acceptedMeaning', itemId })),
  ],
  target: [...li.formItemIds],
});

/** The course's sentences and learning items, from the private course directory. */
function courseUnits(values: Values, ctx: Context): ReviewUnit[] | Outcome {
  if (typeof values.course !== 'string')
    throw new UsageError('--course is required with --by sentence');
  const dir = findCourseDir(contentRoot(values, ctx), values.course, coursesRoot(values, ctx));
  if (!dir) return failed('COURSE_NOT_FOUND', values.course);
  const read = (f: string) =>
    existsSync(path.join(dir, f))
      ? (JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as unknown)
      : [];
  const sentences = sentencesFileSchema.safeParse(read('sentences.json'));
  if (!sentences.success) return failed('SCHEMA_INVALID', 'sentences.json');
  const items = learningItemSchema.array().safeParse(read('learning-items.json'));
  if (!items.success) return failed('SCHEMA_INVALID', 'learning-items.json');
  return [...sentences.data.map(sentenceUnit), ...items.data.map(learningItemUnit)];
}

const unique = (ids: string[]) => [...new Set(ids)];

/** What a clip's provenance tells the reviewer: its voice, take and trim (T300; FR-021, FR-106). */
type ClipProvenance = {
  sourceItemId?: string;
  provider?: string;
  model?: string;
  voiceName?: string;
  voiceKey?: string;
  take?: { index: number; of: number };
  trim?: Record<string, unknown>;
};

/** A take of a clip waiting for review: the versions the reviewer chooses between (spec 002
 * FR-022). */
const takeView = (r: ItemRow & { provenance?: ClipProvenance }) => ({
  itemId: r.item_id,
  version: r.version,
  status: r.approval_status,
  ...(r.media_path !== null ? { mediaPath: r.media_path } : {}),
  voice: {
    provider: r.provenance?.provider,
    model: r.provenance?.model,
    voiceName: r.provenance?.voiceName,
    ...(r.provenance?.voiceKey ? { voiceKey: r.provenance.voiceKey } : {}),
  },
  ...(r.provenance?.take ? { take: r.provenance.take } : {}),
  ...(r.provenance?.trim ? { trim: r.provenance.trim } : {}),
  validation: reviewView(r).validation,
});

/** The latest version of each item, by ID. */
async function latestRows(fetchFn: FetchFn, ctx: Context, ids: string[], clips = false) {
  if (!ids.length)
    return {
      ok: true as const,
      rows: new Map<string, ItemRow & { provenance?: ClipProvenance }>(),
      all: [] as (ItemRow & { provenance?: ClipProvenance })[],
    };
  const list = unique(ids).join(',');
  const filter = clips
    ? `&kind=eq.audio&provenance->>sourceItemId=in.(${list})`
    : `&item_id=in.(${list})`;
  const r = await get(
    fetchFn,
    ctx,
    `/rest/v1/content_items?select=${ITEM_COLUMNS},provenance${filter}&order=item_id,version.desc`,
  );
  if (!r.ok) return { ok: false as const, outcome: r.outcome };
  const all = r.data as (ItemRow & { provenance?: ClipProvenance })[];
  const rows = new Map<string, ItemRow & { provenance?: ClipProvenance }>();
  for (const row of all) {
    const key = clips ? (row.provenance?.sourceItemId ?? row.item_id) : row.item_id;
    const prev = rows.get(key);
    if (!prev || row.version > prev.version) rows.set(key, row);
  }
  return { ok: true as const, rows, all };
}

/** One unit's parts for a pass, with their rows; the audio pass needs every text part approved. */
async function unitParts(fetchFn: FetchFn, ctx: Context, unit: ReviewUnit, pass: Pass) {
  const text = await latestRows(
    fetchFn,
    ctx,
    unit.text.map((p) => p.itemId),
  );
  if (!text.ok) return text;
  if (pass === 'text') {
    return {
      ok: true as const,
      textApproved: true,
      parts: unit.text.flatMap((p) => {
        const row = text.rows.get(p.itemId);
        return row ? [{ ...p, row }] : [];
      }),
    };
  }
  const textApproved = unit.text.every(
    (p) => text.rows.get(p.itemId)?.approval_status === 'approved',
  );
  if (!textApproved) return { ok: true as const, textApproved, parts: [] };
  const clips = await latestRows(fetchFn, ctx, unit.target, true);
  if (!clips.ok) return clips;
  return {
    ok: true as const,
    textApproved,
    parts: unique(unit.target).flatMap((id) => {
      const row = clips.rows.get(id);
      // Every version of the clip waiting for review: its takes (one when there are none).
      const takes = clips.all
        .filter((r) => r.item_id === row?.item_id && r.approval_status === 'in_review')
        .sort((a, b) => a.version - b.version)
        .map(takeView);
      return row
        ? [
            {
              role: 'clip',
              itemId: row.item_id,
              of: id,
              text: text.rows.get(id)?.text ?? null,
              takes,
              row,
            },
          ]
        : [];
    }),
  };
}

export function reviewCommands(fetchFn: FetchFn, now: () => Date = () => new Date()): Command[] {
  const queue: Command = {
    name: 'review queue',
    summary:
      'List what is in review, each with its validation result: by item, or by sentence and learning item in two passes (text, then audio).',
    usage:
      'soro review queue [--language <code>] [--by item|sentence] [--pass text|audio] [--course <id>] [--courses <dir>] [--content <dir>]',
    options: {
      language: { type: 'string' },
      by: { type: 'string' },
      pass: { type: 'string' },
      course: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      const pass = passOf(values.pass);
      const by = (values.by as string | undefined) ?? 'item';
      if (by !== 'item' && by !== 'sentence') throw new UsageError('--by must be item or sentence');
      if (by === 'sentence') {
        const units = courseUnits(values, ctx);
        if (!Array.isArray(units)) return units;
        const out: unknown[] = [];
        for (const unit of units) {
          const r = await unitParts(fetchFn, ctx, unit, pass);
          if (!r.ok) return r.outcome;
          const inReview = r.parts.filter((p) => p.row.approval_status === 'in_review');
          if (!inReview.length) continue;
          out.push({
            ...(unit.sentenceId
              ? { sentenceId: unit.sentenceId }
              : { learningItemId: unit.learningItemId }),
            pass,
            parts: r.parts.map(({ row, ...p }) => ({
              ...p,
              ...reviewView(row),
              status: row.approval_status,
            })),
          });
        }
        return { ok: true, data: out, errors: [], warnings: [] };
      }
      const lang =
        typeof values.language === 'string'
          ? `&language_code=eq.${encodeURIComponent(values.language)}`
          : '';
      const kind =
        values.pass === undefined ? '' : pass === 'audio' ? '&kind=eq.audio' : '&kind=neq.audio';
      const r = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_items?select=${ITEM_COLUMNS}&approval_status=eq.in_review${lang}${kind}&order=item_id,version`,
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

  /** Records one decision with the policy in force for the row's language and content type. */
  async function decideRow(
    row: ItemRow,
    decision: 'approve' | 'requestChanges',
    note: string,
    values: Values,
    ctx: Context,
  ): Promise<{ ok: true; policy: unknown } | { ok: false; outcome: Outcome }> {
    const bundle = loadBundle(contentRoot(values, ctx), row.language_code);
    if (!bundle.ok) return { ok: false, outcome: failed('BUNDLE_INVALID', row.language_code) };
    const policy = bundle.value.approvalPolicy;
    const type = contentTypeSchema.parse(row.content_type);
    const entry = Object.hasOwn(policy.contentTypes, type) ? policy.contentTypes[type] : undefined;
    if (!entry) {
      return {
        ok: false,
        outcome: failed('CONTENT_TYPE_UNDECLARED', `${row.language_code} ${type}`),
      };
    }
    const ref = { policyId: policy.policyId, policyVersion: policy.version, mode: entry.mode };
    const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_review_decision', {
      item_id: row.item_id,
      version: row.version,
      decision,
      note: note || null,
      policy: ref,
    });
    return r.ok ? { ok: true, policy: ref } : { ok: false, outcome: r.outcome };
  }

  const decide: Command = {
    name: 'review decide',
    summary:
      'Approve or request changes, under the policy in force: one item, or every part of a sentence or learning item in one pass.',
    usage:
      'soro review decide (--item <id> [--version <n>] | --sentence <id> | --learning-item <id>) [--pass text|audio] (--approve | --request-changes) [--except <id,…>] [--note <text>] [--course <id>] [--courses <dir>] [--content <dir>]',
    options: {
      item: { type: 'string' },
      version: { type: 'string' },
      sentence: { type: 'string' },
      'learning-item': { type: 'string' },
      pass: { type: 'string' },
      except: { type: 'string' },
      approve: { type: 'boolean' },
      'request-changes': { type: 'boolean' },
      note: { type: 'string' },
      course: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      const targets = ['item', 'sentence', 'learning-item'].filter(
        (k) => typeof values[k] === 'string',
      );
      if (targets.length !== 1) {
        throw new UsageError('give exactly one of --item, --sentence or --learning-item');
      }
      if (!values.approve === !values['request-changes']) {
        throw new UsageError('give exactly one of --approve or --request-changes');
      }
      const decision = values.approve ? 'approve' : 'requestChanges';
      const note = typeof values.note === 'string' ? values.note.trim() : '';
      if (decision === 'requestChanges' && !note) {
        throw new UsageError('--request-changes needs a --note');
      }
      const pass = passOf(values.pass);

      if (targets[0] !== 'item') {
        const units = courseUnits(values, ctx);
        if (!Array.isArray(units)) return units;
        const id = values[targets[0]!] as string;
        const unit = units.find((u) =>
          targets[0] === 'sentence' ? u.sentenceId === id : u.learningItemId === id,
        );
        if (!unit) {
          return failed(
            targets[0] === 'sentence' ? 'SENTENCE_NOT_FOUND' : 'LEARNING_ITEM_NOT_FOUND',
            id,
          );
        }
        const r = await unitParts(fetchFn, ctx, unit, pass);
        if (!r.ok) return r.outcome;
        if (pass === 'audio' && !r.textApproved) {
          return failed('TEXT_NOT_APPROVED', `${id}: approve every text part before its clips`);
        }
        const except = new Set(values.except === undefined ? [] : itemList(values.except));
        const toDecide = unique(
          r.parts
            .filter((p) => p.row.approval_status === 'in_review' && !except.has(p.itemId))
            .map((p) => p.itemId),
        );
        const rows = new Map(r.parts.map((p) => [p.itemId, p.row]));
        const decided: string[] = [];
        for (const [n, itemId] of toDecide.entries()) {
          const d = await decideRow(rows.get(itemId)!, decision, note, values, ctx);
          if (!d.ok) {
            return {
              ok: false,
              errors: d.outcome.errors.map((e) => ({ ...e, itemId })),
              warnings: [],
              data: { decided, failed: itemId, undone: toDecide.slice(n + 1) },
            };
          }
          decided.push(itemId);
        }
        return {
          ok: true,
          data: { pass, decision, decided, undecided: [...except].filter((x) => rows.has(x)) },
          errors: [],
          warnings: [],
        };
      }

      const [itemId] = itemList(values.item);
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
      // `--item` decides one content item; its kind sets the pass.
      if (values.pass !== undefined && (row.kind === 'audio') !== (pass === 'audio')) {
        throw new UsageError(
          `${itemId} is ${row.kind}: its pass is ${row.kind === 'audio' ? 'audio' : 'text'}`,
        );
      }
      const d = await decideRow(row, decision, note, values, ctx);
      if (!d.ok) return { ...d.outcome, data: { item: reviewView(row) } };
      return {
        ok: true,
        data: { item: reviewView(row), decision, policy: d.policy },
        errors: [],
        warnings: [],
      };
    },
  };

  /** The caller's own reviewer ID, from their session (never typed). */
  async function callerReviewerId(
    ctx: Context,
  ): Promise<{ ok: true; reviewerId: string } | { ok: false; outcome: Outcome }> {
    const user = await get(fetchFn, ctx, '/auth/v1/user');
    if (!user.ok) return user;
    const id = (user.data as { id?: unknown } | null)?.id;
    if (typeof id !== 'string') return { ok: false, outcome: failed('SIGN_IN', 'no user') };
    const rows = await get(
      fetchFn,
      ctx,
      `/rest/v1/content_reviewers?select=reviewer_id,active&user_id=eq.${encodeURIComponent(id)}`,
    );
    if (!rows.ok) return rows;
    const row = (rows.data as { reviewer_id?: unknown; active?: unknown }[])[0];
    if (!row || row.active === false || typeof row.reviewer_id !== 'string') {
      return { ok: false, outcome: failed('NOT_A_REVIEWER', 'this account is not a reviewer') };
    }
    return { ok: true, reviewerId: row.reviewer_id };
  }

  const correct: Command = {
    name: 'review correct',
    summary:
      'Correct an item in review: a new version with the edited text, as your edit; the old version gets changes requested, the new one is checked and assigned to you.',
    usage: 'soro review correct --item <id> --text <text> [--content <dir>]',
    options: {
      item: { type: 'string' },
      text: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      const [itemId] = itemList(values.item);
      const text = typeof values.text === 'string' ? values.text.trim().normalize('NFC') : '';
      if (!text) throw new UsageError('--text is required');
      const found = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_items?select=${ITEM_COLUMNS}&item_id=eq.${encodeURIComponent(itemId!)}&order=version.desc&limit=1`,
      );
      if (!found.ok) return found.outcome;
      const row = (found.data as ItemRow[])[0];
      if (!row) return failed('NOT_FOUND', itemId!);
      if (row.approval_status !== 'in_review') {
        return {
          ok: false,
          errors: [
            {
              code: 'NOT_IN_REVIEW',
              itemId: row.item_id,
              message: `version ${row.version} is ${row.approval_status}; for a released item use soro content correct`,
            },
          ],
          warnings: [],
        };
      }
      if (row.kind !== 'text') return failed('NOT_TEXT', `${row.item_id} is ${row.kind}`);
      const caller = await callerReviewerId(ctx);
      if (!caller.ok) return caller.outcome;
      const version = row.version + 1;
      const provenance = provenanceSchema.parse({
        origin: 'humanAuthored',
        author: caller.reviewerId,
        createdAt: now()
          .toISOString()
          .replace(/\.\d{3}Z$/, 'Z'),
        editedFrom: { version: row.version },
      });
      // 1. The edit, as a new version (admin; refused before anything else changes).
      const submit = await post(fetchFn, ctx, '/rest/v1/rpc/content_submit_drafts', {
        items: [
          {
            itemId: row.item_id,
            version,
            languageCode: row.language_code,
            kind: row.kind,
            contentType: row.content_type,
            text,
            provenance,
            baseline: (row.approval as { baseline?: unknown }).baseline,
          },
        ],
      });
      if (!submit.ok) return submit.outcome;
      // 2. The edited version leaves review.
      const old = await decideRow(row, 'requestChanges', 'corrected in review', values, ctx);
      if (!old.ok) return old.outcome;
      // 3. The checks on the new version (Principle IV: evidence before any approval).
      const checked = await checkCommand(fetchFn, now).run(
        {
          language: row.language_code,
          items: row.item_id,
          ...(typeof values.content === 'string' ? { content: values.content } : {}),
        },
        ctx,
      );
      if (!checked.ok) return { ...checked, data: { itemId: row.item_id, version } };
      // 4. Back to the same reviewer.
      const assigned = await post(fetchFn, ctx, '/rest/v1/rpc/content_assign_review', {
        item_ids: [row.item_id],
        reviewer: caller.reviewerId,
      });
      if (!assigned.ok) return assigned.outcome;
      const fresh = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_items?select=${ITEM_COLUMNS}&item_id=eq.${encodeURIComponent(row.item_id)}&version=eq.${version}`,
      );
      if (!fresh.ok) return fresh.outcome;
      const now_ = (fresh.data as ItemRow[])[0];
      return {
        ok: true,
        data: {
          itemId: row.item_id,
          version,
          editedFrom: row.version,
          status: now_?.approval_status,
          validation: now_?.approval.validation ?? null,
        },
        errors: [],
        warnings: [],
      };
    },
  };

  return [queue, assign, decide, correct];
}

/** `soro review audit list|decide` (T184; contracts/tools-cli.md; FR-063): sampled automated
 * approvals. A rejection is followed by `content correct` or `content withdraw`; when agreement
 * falls below the bar the backend reverts the type to shadow, and the command says so. */
export function reviewAuditCommands(fetchFn: FetchFn): Command[] {
  const list: Command = {
    name: 'review audit list',
    summary: 'List sampled automated approvals waiting for an audit decision.',
    usage: 'soro review audit list [--language <code>]',
    options: { language: { type: 'string' } },
    async run(values, ctx): Promise<Outcome> {
      const lang =
        typeof values.language === 'string'
          ? `&language_code=eq.${encodeURIComponent(values.language)}`
          : '';
      const r = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_audit_queue?select=item_id,version,language_code,content_type,sampled_at,policy_id,policy_version&decision=is.null${lang}&order=sampled_at`,
      );
      if (!r.ok) return r.outcome;
      const rows = r.data as {
        item_id: string;
        version: number;
        language_code: string;
        content_type: string;
        sampled_at: string;
        policy_id: string;
        policy_version: number;
      }[];
      return {
        ok: true,
        data: rows.map((x) => ({
          itemId: x.item_id,
          version: x.version,
          languageCode: x.language_code,
          contentType: x.content_type,
          sampledAt: x.sampled_at,
          policy: { policyId: x.policy_id, policyVersion: x.policy_version },
        })),
        errors: [],
        warnings: [],
      };
    },
  };

  const decide: Command = {
    name: 'review audit decide',
    summary: 'Confirm or reject a sampled automated approval.',
    usage:
      'soro review audit decide --item <id> --version <n> (--confirm | --reject --note <text>)',
    options: {
      item: { type: 'string' },
      version: { type: 'string' },
      confirm: { type: 'boolean' },
      reject: { type: 'boolean' },
      note: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.item !== 'string') throw new UsageError('--item is required');
      const version = Number(values.version);
      if (!Number.isInteger(version) || version < 1) throw new UsageError('--version is required');
      if (Boolean(values.confirm) === Boolean(values.reject)) {
        throw new UsageError('give exactly one of --confirm and --reject');
      }
      const note = typeof values.note === 'string' && values.note.trim() ? values.note : null;
      if (values.reject && !note) throw new UsageError('a rejection needs --note');
      const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_audit_decision', {
        item_id: values.item,
        version,
        decision: values.confirm ? 'confirm' : 'reject',
        note,
      });
      if (!r.ok) return r.outcome;
      const res = r.data as { agreement: number; sample: number; reverted: boolean };
      const warnings = res.reverted
        ? [
            {
              code: 'POLICY_REVERTED',
              message:
                'agreement fell below the bar: this content type is back in shadow. Run `soro policy sync` to record it in the bundle.',
            },
          ]
        : [];
      return {
        ok: true,
        data: {
          ...res,
          ...(values.reject
            ? {
                next: [
                  `soro content correct --item ${values.item}`,
                  `soro content withdraw --item ${values.item} --reason <reason>`,
                ],
              }
            : {}),
        },
        errors: [],
        warnings,
      };
    },
  };
  return [list, decide];
}

/** `soro review reports list|resolve` (T281; contracts/tools-cli.md; FR-098): problem reports
 * grouped by exercise, with their reasons and the typed answers sent. Resolving as corrected or
 * withdrawn is followed by `soro content correct` or `soro content withdraw`, which do the change. */
export function reviewReportsCommands(fetchFn: FetchFn): Command[] {
  const list: Command = {
    name: 'review reports list',
    summary: 'List open problem reports by exercise: reasons and the typed answers sent.',
    usage: 'soro review reports list [--language <code>] [--status open|resolved]',
    options: { language: { type: 'string' }, status: { type: 'string' } },
    async run(values, ctx): Promise<Outcome> {
      const status = typeof values.status === 'string' ? values.status : 'open';
      if (status !== 'open' && status !== 'resolved') {
        throw new UsageError('--status must be open or resolved');
      }
      const r = await post(fetchFn, ctx, '/rest/v1/rpc/problem_reports_list', {
        p: {
          ...(typeof values.language === 'string' ? { languageCode: values.language } : {}),
          status,
        },
      });
      if (!r.ok) return r.outcome;
      return { ok: true, data: r.data, errors: [], warnings: [] };
    },
  };
  const resolve: Command = {
    name: 'review reports resolve',
    summary: 'Resolve problem reports of one exercise: corrected, withdrawn or noAction.',
    usage:
      'soro review reports resolve --exercise <id> --reports <id,id,…> --resolution corrected|withdrawn|noAction [--note <text>]',
    options: {
      exercise: { type: 'string' },
      reports: { type: 'string' },
      resolution: { type: 'string' },
      note: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.exercise !== 'string') throw new UsageError('--exercise is required');
      if (typeof values.reports !== 'string') throw new UsageError('--reports is required');
      const resolution = values.resolution;
      if (resolution !== 'corrected' && resolution !== 'withdrawn' && resolution !== 'noAction') {
        throw new UsageError('--resolution must be corrected, withdrawn or noAction');
      }
      const r = await post(fetchFn, ctx, '/rest/v1/rpc/problem_reports_resolve', {
        p: {
          exerciseId: values.exercise,
          reportIds: values.reports.split(',').filter(Boolean),
          resolution,
          note: typeof values.note === 'string' ? values.note : '',
        },
      });
      if (!r.ok) return r.outcome;
      const next =
        resolution === 'corrected'
          ? 'Make the correction with `soro content correct` if you have not yet.'
          : resolution === 'withdrawn'
            ? 'Withdraw the content with `soro content withdraw` if you have not yet.'
            : undefined;
      return {
        ok: true,
        data: r.data,
        errors: [],
        warnings: next ? [{ code: 'NEXT_STEP', message: next }] : [],
      };
    },
  };
  return [list, resolve];
}
