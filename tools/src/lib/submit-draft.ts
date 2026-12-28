// Submitting a text-drafting run to the backend (spec 002, added 2026-12-28): `soro draft` after
// it writes the run's file, and `soro draft submit` for a run that was written, and paid for, but
// not submitted.
//
// Word and name tiles have IDs from their text, so runs share them, and `content_submit_drafts`
// refuses a whole submission (CONFLICT) when one item version exists. So only what the backend
// does not have is submitted:
//   - an item it has, waiting or approved, is reused as it stands: approved stays approved;
//   - of a clip's takes, those later than the version it has are submitted (a voicing run);
//   - a shared item whose latest version was rejected or withdrawn is submitted as a new version,
//     written into the run's file, so the reviewer is asked again.
import { readFileSync, writeFileSync } from 'node:fs';
import type { ContentItem } from '@soro/content-schema';
import { post, type FetchFn } from './backend.ts';
import type { Context, Outcome } from './command.ts';
import { latestItems, UNDECIDED } from './draft-records.ts';

export type Submission = {
  submitted: number;
  /** Items the backend already had, with their status. */
  reused: { itemId: string; status: string }[];
};

export async function submitDraftFile(
  fetchFn: FetchFn,
  ctx: Context,
  file: string,
): Promise<{ ok: true; value: Submission } | { ok: false; outcome: Outcome }> {
  const run = JSON.parse(readFileSync(file, 'utf8')) as { runId: string; items: ContentItem[] };
  const latest = await latestItems(
    fetchFn,
    ctx,
    run.items.map((i) => i.itemId),
  );
  if (!latest.ok) return latest;
  const reused: Submission['reused'] = [];
  const toSubmit: ContentItem[] = [];
  let renumbered = false;
  for (const item of run.items) {
    const has = latest.items.get(item.itemId);
    if (!has) {
      toSubmit.push(item);
      continue;
    }
    if (item.kind === 'audio' && item.version > has.version) {
      toSubmit.push(item);
      continue;
    }
    const shared = !item.itemId.includes(run.runId);
    if (
      item.kind === 'audio' ||
      !shared ||
      has.status === 'approved' ||
      UNDECIDED.has(has.status)
    ) {
      reused.push({ itemId: item.itemId, status: has.status });
      continue;
    }
    item.version = has.version + 1;
    renumbered = true;
    toSubmit.push(item);
  }
  if (renumbered) writeFileSync(file, JSON.stringify(run, null, 2) + '\n');
  if (!toSubmit.length) return { ok: true, value: { submitted: 0, reused } };
  const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_submit_drafts', {
    items: toSubmit.map((i) => ({
      itemId: i.itemId,
      version: i.version,
      languageCode: i.languageCode,
      kind: i.kind,
      contentType: i.contentType ?? i.kind,
      text: i.text,
      ...(i.mediaPath ? { mediaPath: i.mediaPath } : {}),
      provenance: i.provenance,
      baseline: i.approval.baseline,
    })),
  });
  if (!r.ok) return r;
  return { ok: true, value: { submitted: toSubmit.length, reused } };
}
