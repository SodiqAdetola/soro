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
//
// A clip or picture goes with its file's fingerprint and size (`sha256`, `bytes`), which its record
// must have. The backend had no place for them before 0015_media_records.sql (2026-12-29), so
// submitting a run again also fills them in for its items sent without them, from the run's record
// and only when the file on disk still matches it.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ContentItem } from '@soro/content-schema';
import { get, post, type FetchFn } from './backend.ts';
import type { Context, Outcome } from './command.ts';
import type { Issue } from './issues.ts';
import { latestItems, UNDECIDED } from './draft-records.ts';

export type Submission = {
  submitted: number;
  /** Items the backend already had, with their status. */
  reused: { itemId: string; status: string }[];
  /** Media items the backend had without their file's fingerprint and size, now filled in. */
  mediaRecorded: number;
};

/** An item as `content_submit_drafts` takes it. */
export const draftPayload = (i: ContentItem) => ({
  itemId: i.itemId,
  version: i.version,
  languageCode: i.languageCode,
  kind: i.kind,
  contentType: i.contentType ?? i.kind,
  text: i.text,
  ...(i.kind === 'text' ? {} : { mediaPath: i.mediaPath, sha256: i.sha256, bytes: i.bytes }),
  provenance: i.provenance,
  baseline: i.approval.baseline,
});

/** Fills in the fingerprint and size of the run's media items the backend has without them. */
async function recordMedia(
  fetchFn: FetchFn,
  ctx: Context,
  file: string,
  items: ContentItem[],
): Promise<{ ok: true; recorded: number; warnings: Issue[] } | { ok: false; outcome: Outcome }> {
  const warnings: Issue[] = [];
  let recorded = 0;
  for (let n = 0; n < items.length; n += 100) {
    const chunk = items.slice(n, n + 100);
    const ids = [...new Set(chunk.map((i) => encodeURIComponent(i.itemId)))].join(',');
    const r = await get(
      fetchFn,
      ctx,
      `/rest/v1/content_items?select=item_id,version,media_path,sha256,provenance&item_id=in.(${ids})`,
    );
    if (!r.ok) return r;
    const rows = r.data as {
      item_id: string;
      version: number;
      media_path: string | null;
      sha256: string | null;
      provenance: { fingerprint?: string };
    }[];
    for (const item of chunk) {
      const row = rows.find((x) => x.item_id === item.itemId && x.version === item.version);
      if (!row || row.sha256) continue;
      const media = path.join(path.dirname(file), item.mediaPath!);
      const bytes = existsSync(media) ? readFileSync(media) : undefined;
      const fingerprint = (item.provenance as { fingerprint?: string }).fingerprint;
      const same =
        row.media_path === item.mediaPath &&
        row.provenance.fingerprint === fingerprint &&
        bytes?.length === item.bytes &&
        createHash('sha256').update(bytes!).digest('hex') === item.sha256;
      if (!same) {
        warnings.push({
          code: bytes ? 'MEDIA_HASH_MISMATCH' : 'MEDIA_NOT_FOUND',
          itemId: item.itemId,
          message: `version ${item.version}: its file does not match its record, so nothing was filled in`,
        });
        continue;
      }
      const w = await post(fetchFn, ctx, '/rest/v1/rpc/content_record_media', {
        item_id: item.itemId,
        version: item.version,
        sha256: item.sha256,
        bytes: item.bytes,
      });
      if (!w.ok) return w;
      recorded++;
    }
  }
  return { ok: true, recorded, warnings };
}

export async function submitDraftFile(
  fetchFn: FetchFn,
  ctx: Context,
  file: string,
): Promise<{ ok: true; value: Submission; warnings: Issue[] } | { ok: false; outcome: Outcome }> {
  const run = JSON.parse(readFileSync(file, 'utf8')) as { runId: string; items: ContentItem[] };
  const latest = await latestItems(
    fetchFn,
    ctx,
    run.items.map((i) => i.itemId),
  );
  if (!latest.ok) return latest;
  const reused: Submission['reused'] = [];
  const toSubmit: ContentItem[] = [];
  const media: ContentItem[] = [];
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
    if (item.kind !== 'text') media.push(item);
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
  const filled = await recordMedia(fetchFn, ctx, file, media);
  if (!filled.ok) return filled;
  const done = (submitted: number) => ({
    ok: true as const,
    value: { submitted, reused, mediaRecorded: filled.recorded },
    warnings: filled.warnings,
  });
  if (!toSubmit.length) return done(0);
  const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_submit_drafts', {
    items: toSubmit.map(draftPayload),
  });
  if (!r.ok) return r;
  return done(toSubmit.length);
}
