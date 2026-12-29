// A stateful fake backend for tests over content items (spec 002): `content_items` reads with
// the PostgREST filters the commands use, and the review RPCs with the real functions' rules
// (a decision only on an item in review; drafts are admin-only; checks move drafted to
// auto_checked; assignment moves auto_checked to in_review). Made fresh per side by
// `parity({ freshBackend })`. The caller's session (`/auth/v1/user`, `content_reviewers`) is
// answered by the parity harness's fakeSupabase; standalone, `who` answers it.
import type { Row } from '../fixtures/console/build.ts';
import { filtersOf, matches } from '../fixtures/console/fake-backend.ts';
import type { Call } from '../helpers/fake-backend.ts';

export type ContentBackendOptions = {
  /** Every decision on this item is refused as decided elsewhere first. */
  conflictOn?: string;
  /** Standalone use: the caller, and whether they are an admin. */
  who?: { userId: string; reviewerId: string; admin: boolean };
};

export function contentHandler(rows: Row[], opts: ContentBackendOptions = {}) {
  return (call: Call): { status?: number; body: unknown } => {
    const url = new URL(call.url);
    const p = url.pathname;
    const b = (call.body ?? {}) as Record<string, unknown>;
    const who = opts.who;
    if (who && p === '/auth/v1/user') {
      return { body: { id: who.userId, app_metadata: { role: who.admin ? 'admin' : 'reviewer' } } };
    }
    if (who && p === '/rest/v1/content_reviewers') {
      return {
        body: [{ reviewer_id: who.reviewerId, language_codes: ['zz-synthetic'], active: true }],
      };
    }
    if (p === '/rest/v1/content_items' && call.method === 'GET') {
      const found = rows
        .filter((r) =>
          matches(r as unknown as Record<string, unknown>, filtersOf(url.searchParams)),
        )
        .sort((a, c) => a.item_id.localeCompare(c.item_id) || c.version - a.version);
      return { body: found.slice(0, Number(url.searchParams.get('limit') ?? Infinity)) };
    }
    if (p === '/rest/v1/rpc/content_review_decision') {
      const row = rows.find((r) => r.item_id === b.item_id && r.version === b.version);
      if (!row) return { status: 400, body: { message: 'NOT_FOUND' } };
      if (b.item_id === opts.conflictOn || row.approval_status !== 'in_review') {
        return { status: 409, body: { message: 'CONFLICT' } };
      }
      row.approval_status = b.decision === 'approve' ? 'approved' : 'changes_requested';
      row.approval = { ...row.approval, status: row.approval_status };
      return { body: null };
    }
    if (p === '/rest/v1/rpc/content_submit_drafts') {
      if (who && !who.admin) return { status: 403, body: { message: 'FORBIDDEN' } };
      // As the real function: one item version that exists refuses the whole submission.
      const items = b.items as Record<string, unknown>[];
      if (!items.length) return { status: 400, body: { message: 'VALIDATION' } };
      if (items.some((i) => rows.some((r) => r.item_id === i.itemId && r.version === i.version))) {
        return { status: 409, body: { message: 'CONFLICT' } };
      }
      // As 0015_media_records.sql: media comes with its file's fingerprint and size.
      if (items.some((i) => i.kind !== 'text' && !(i.sha256 && i.bytes))) {
        return { status: 400, body: { message: 'VALIDATION' } };
      }
      for (const i of items) {
        rows.push({
          item_id: String(i.itemId),
          version: Number(i.version),
          language_code: String(i.languageCode),
          kind: String(i.kind),
          content_type: String(i.contentType),
          text: (i.text as string | undefined) ?? null,
          media_path: (i.mediaPath as string | undefined) ?? null,
          sha256: (i.sha256 as string | undefined) ?? null,
          bytes: (i.bytes as number | undefined) ?? null,
          approval_status: 'drafted',
          approval: { status: 'drafted', baseline: i.baseline },
          provenance: i.provenance as Row['provenance'],
          withdrawn: false,
        });
      }
      return { body: null };
    }
    if (p === '/rest/v1/rpc/content_policy_state') return { body: [] };
    if (p === '/rest/v1/rpc/content_record_checks') {
      const row = rows.find((r) => r.item_id === b.item_id && r.version === b.version);
      if (!row) return { status: 400, body: { message: 'NOT_FOUND' } };
      if (row.approval_status !== 'drafted') return { status: 409, body: { message: 'CONFLICT' } };
      row.approval_status = 'auto_checked';
      row.approval = { ...row.approval, status: 'auto_checked', validation: b.validation };
      return { body: null };
    }
    if (p === '/rest/v1/rpc/content_record_recheck') {
      const row = rows.find((r) => r.item_id === b.item_id && r.version === b.version);
      if (!row) return { status: 400, body: { message: 'NOT_FOUND' } };
      if (!['auto_checked', 'in_review'].includes(row.approval_status)) {
        return { status: 409, body: { message: 'CONFLICT' } };
      }
      row.approval = { ...row.approval, validation: b.validation };
      return { body: null };
    }
    if (p === '/rest/v1/rpc/content_record_media') {
      const row = rows.find((r) => r.item_id === b.item_id && r.version === b.version);
      if (!row) return { status: 400, body: { message: 'NOT_FOUND' } };
      if (row.sha256) return { status: 409, body: { message: 'CONFLICT' } };
      row.sha256 = String(b.sha256);
      row.bytes = Number(b.bytes);
      return { body: true };
    }
    if (p === '/rest/v1/rpc/content_assign_review') {
      // As 0013_assign_takes.sql: the latest version, and every take waiting for review.
      let n = 0;
      for (const id of b.item_ids as string[]) {
        const versions = rows.filter((r) => r.item_id === id).sort((x, y) => y.version - x.version);
        const latest = versions[0];
        if (!latest) return { status: 400, body: { message: 'NOT_FOUND' } };
        if (!['auto_checked', 'in_review'].includes(latest.approval_status)) {
          return { status: 409, body: { message: 'CONFLICT' } };
        }
        for (const r of versions) {
          const waiting = ['auto_checked', 'in_review'].includes(r.approval_status);
          if (r !== latest && !(latest.provenance.take && r.provenance.take && waiting)) continue;
          r.approval_status = 'in_review';
          r.approval = { ...r.approval, status: 'in_review' };
          n++;
        }
      }
      return { body: n };
    }
    return { status: 404, body: { message: 'NOT_FOUND' } };
  };
}

export function contentBackend(seed: () => Row[], opts: ContentBackendOptions = {}) {
  return () => contentHandler(seed(), opts);
}
