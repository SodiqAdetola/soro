// The drafted learning items and sentences of a course, from the run files `soro draft` writes to
// `<drafts>/<courseId>/<runId>.json` (T259; spec 002, added 2026-12-27). They are what review
// groups a drafted unit's content items by before the records reach the course (`soro content
// pull` brings them in once approved): without them a freshly drafted unit has nothing to review.
//
// The newest run of a learning item or sentence replaces older ones. A run is ordered by its
// `createdAt`, then its run ID. An older run every one of whose records a newer run has drafted
// again is marked superseded in its file (`supersededBy`, `supersededAt`): its records are never
// offered for review or pulled. Sentence IDs name their run, so a sentence run that replaces the
// unit's sentences supersedes every older one of the unit. A run with `adds: true` (2026-12-28, the
// way sentences are drafted unless replacing was asked for) adds to them and supersedes none; it
// only takes the place of the single sentences it names in `replacesSentenceIds`, which review had
// sent back. A run that drafted no learning items or sentences (accepted answers, synthesis) is
// never superseded.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { LearningItem, Sentence } from '@soro/content-schema';
import { get, type FetchFn } from './backend.ts';
import type { Context, Outcome } from './command.ts';

export type DraftRunRecords = {
  runId: string;
  /** `draft.item` or `draft.sentence`. */
  task: string;
  unitId: string;
  createdAt: string;
  file: string;
  supersededBy?: string;
  learningItems: LearningItem[];
  sentences: Sentence[];
  /** The run added to the unit's sentences: it supersedes no run. */
  adds: boolean;
  /** Sentences sent back in review that this run takes the place of. */
  replacesSentenceIds: string[];
  /** Every content item the run drafted. */
  itemIds: string[];
  /** Its text items' texts, by ID. */
  texts: Map<string, string>;
};

type RawRun = {
  runId?: unknown;
  task?: unknown;
  unitId?: unknown;
  createdAt?: unknown;
  supersededBy?: unknown;
  learningItems?: unknown;
  sentences?: unknown;
  adds?: unknown;
  replacesSentenceIds?: unknown;
  items?: { itemId?: unknown; text?: unknown }[];
};

const strings = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

const order = (a: DraftRunRecords, b: DraftRunRecords) =>
  a.createdAt.localeCompare(b.createdAt) || a.runId.localeCompare(b.runId);

/** The course's text-drafting runs (those with learning items or sentences), oldest first. */
export function readDraftRuns(runsDir: string): DraftRunRecords[] {
  if (!existsSync(runsDir)) return [];
  const runs: DraftRunRecords[] = [];
  for (const f of readdirSync(runsDir)) {
    if (!f.endsWith('.json')) continue;
    const file = path.join(runsDir, f);
    let raw: RawRun;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8')) as RawRun;
    } catch {
      continue;
    }
    const learningItems = Array.isArray(raw.learningItems)
      ? (raw.learningItems as LearningItem[])
      : [];
    const sentences = Array.isArray(raw.sentences) ? (raw.sentences as Sentence[]) : [];
    if (typeof raw.runId !== 'string' || (!learningItems.length && !sentences.length)) continue;
    runs.push({
      runId: raw.runId,
      task: String(raw.task ?? ''),
      unitId: String(raw.unitId ?? ''),
      createdAt: String(raw.createdAt ?? ''),
      file,
      ...(typeof raw.supersededBy === 'string' ? { supersededBy: raw.supersededBy } : {}),
      learningItems,
      sentences,
      adds: raw.adds === true,
      replacesSentenceIds: strings(raw.replacesSentenceIds),
      itemIds: (raw.items ?? []).map((i) => String(i.itemId)),
      texts: new Map(
        (raw.items ?? []).flatMap((i) =>
          typeof i.text === 'string' ? [[String(i.itemId), i.text] as const] : [],
        ),
      ),
    });
  }
  return runs.sort(order);
}

export type CurrentDraft<T> = { record: T; runId: string; unitId: string };

/** The newest drafted record of each learning item and sentence, from runs not superseded, without
 * the sent-back sentences a later run took the place of. */
export function currentDraftRecords(runs: DraftRunRecords[]) {
  const learningItems = new Map<string, CurrentDraft<LearningItem>>();
  const sentences = new Map<string, CurrentDraft<Sentence>>();
  for (const run of [...runs].sort(order)) {
    if (run.supersededBy) continue;
    for (const li of run.learningItems) {
      learningItems.set(li.learningItemId, { record: li, runId: run.runId, unitId: run.unitId });
    }
    for (const s of run.sentences) {
      sentences.set(s.sentenceId, { record: s, runId: run.runId, unitId: run.unitId });
    }
  }
  for (const run of runs) {
    if (!run.supersededBy) for (const id of run.replacesSentenceIds) sentences.delete(id);
  }
  return { learningItems, sentences };
}

/** Whether two records of one learning item are the same draft of it. A course's copy may have
 * gained accepted answers, so the meaning and the first form decide. */
export const sameLearningItem = (
  a: Pick<LearningItem, 'learningItemId' | 'meaningItemId' | 'formItemIds'>,
  b: Pick<LearningItem, 'learningItemId' | 'meaningItemId' | 'formItemIds'>,
) =>
  a.learningItemId === b.learningItemId &&
  a.meaningItemId === b.meaningItemId &&
  a.formItemIds[0] === b.formItemIds[0];

/** The drafted learning items that are redrafts of ones in the course (2026-12-29): the newest
 * draft, not superseded, of an item whose course record came from another run. They are reviewed
 * while the course keeps its approved record, which `soro content pull` replaces once all of the
 * redraft is approved. A course record from no known run is the maintainer's own: never redrafted. */
export function redraftsOf(
  courseItems: readonly LearningItem[],
  runs: DraftRunRecords[],
): Map<string, LearningItem> {
  const { learningItems } = currentDraftRecords(runs);
  const drafted = runs.flatMap((r) => r.learningItems);
  const out = new Map<string, LearningItem>();
  for (const has of courseItems) {
    const draft = learningItems.get(has.learningItemId)?.record;
    if (!draft || sameLearningItem(draft, has)) continue;
    if (drafted.some((d) => sameLearningItem(d, has))) out.set(has.learningItemId, draft);
  }
  return out;
}

/** Marks every run superseded whose records newer runs have all drafted again, naming the newest
 * of those runs; a sentence run, by the unit's newest sentence run that replaces rather than adds.
 * Returns the runs it marked; a run already marked is left as it is. */
export function supersedeDraftRuns(
  runsDir: string,
  at: Date,
): { runId: string; supersededBy: string }[] {
  const runs = readDraftRuns(runsDir);
  const marked: { runId: string; supersededBy: string }[] = [];
  runs.forEach((run, i) => {
    if (run.supersededBy) return;
    // A run that was itself replaced replaces nothing: an approved run restored over a mistaken
    // redraft stays current (2026-12-28).
    const newer = runs.slice(i + 1).filter((r) => !r.supersededBy);
    if (!newer.length) return;
    const mark = (by: string) => {
      const raw = JSON.parse(readFileSync(run.file, 'utf8')) as Record<string, unknown>;
      const next = { ...raw, supersededBy: by, supersededAt: at.toISOString() };
      writeFileSync(run.file, JSON.stringify(next, null, 2) + '\n');
      marked.push({ runId: run.runId, supersededBy: by });
    };
    if (run.task === 'draft.sentence') {
      const again = newer
        .filter((r) => r.task === run.task && r.unitId === run.unitId && !r.adds)
        .at(-1);
      if (again) mark(again.runId);
      return;
    }
    const ids = (r: DraftRunRecords) => [
      ...r.learningItems.map((li) => `l:${li.learningItemId}`),
      ...r.sentences.map((s) => `s:${s.sentenceId}`),
    ];
    const newerIds = new Set(newer.flatMap(ids));
    if (!ids(run).every((id) => newerIds.has(id))) return;
    const mine = new Set(ids(run));
    mark(newer.filter((r) => ids(r).some((id) => mine.has(id))).at(-1)!.runId);
  });
  return marked;
}

/** The content items only superseded draft runs list, and those of the sent-back sentences later
 * runs took the place of (none when the folder is missing). */
export function supersededItemIds(runsDir: string): Set<string> {
  if (!existsSync(runsDir)) return new Set();
  const runs = readdirSync(runsDir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => {
      try {
        return [
          JSON.parse(readFileSync(path.join(runsDir, f), 'utf8')) as {
            supersededBy?: unknown;
            replacesSentenceIds?: unknown;
            sentences?: Partial<Sentence>[];
            items?: { itemId?: unknown }[];
          },
        ];
      } catch {
        return [];
      }
    });
  const idsOf = (run: (typeof runs)[number]) =>
    Array.isArray(run.items) ? run.items.map((i) => String(i.itemId)) : [];
  const current = runs.filter((run) => typeof run.supersededBy !== 'string');
  const live = new Set(current.flatMap(idsOf));
  const replaced = new Set(current.flatMap((run) => strings(run.replacesSentenceIds)));
  return new Set([
    ...runs
      .filter((run) => typeof run.supersededBy === 'string')
      .flatMap(idsOf)
      .filter((id) => !live.has(id)),
    // A replaced sentence's own text and meaning; its tiles may be shared.
    ...runs
      .flatMap((run) => (Array.isArray(run.sentences) ? run.sentences : []))
      .filter((s) => s.sentenceId !== undefined && replaced.has(s.sentenceId))
      .flatMap((s) => [String(s.targetItemId), String(s.meaningItemId)]),
  ]);
}

/** Statuses that mean a drafted item has not been decided yet. */
export const UNDECIDED = new Set(['drafted', 'auto_checked', 'in_review']);

export type UnreviewedDraft = { runId: string; createdAt: string; undecided: number };
export type ApprovedDraft = { runId: string; createdAt: string; approved: number };

/** The latest version of each item and its status (`content_items`), read in chunks. */
export async function latestItems(
  fetchFn: FetchFn,
  ctx: Context,
  itemIds: string[],
): Promise<
  | { ok: true; items: Map<string, { version: number; status: string }> }
  | { ok: false; outcome: Outcome }
> {
  const latest = new Map<string, { version: number; status: string }>();
  for (let i = 0; i < itemIds.length; i += 100) {
    const chunk = itemIds
      .slice(i, i + 100)
      .map(encodeURIComponent)
      .join(',');
    const r = await get(
      fetchFn,
      ctx,
      `/rest/v1/content_items?select=item_id,version,approval_status&item_id=in.(${chunk})`,
    );
    if (!r.ok) return r;
    for (const row of r.data as { item_id: string; version: number; approval_status: string }[]) {
      const prev = latest.get(row.item_id);
      if (!prev || row.version > prev.version)
        latest.set(row.item_id, { version: row.version, status: row.approval_status });
    }
  }
  return { ok: true, items: latest };
}

/** What drafting the unit's `task` again would replace: the newest run of it, not superseded,
 * with items not decided yet (latest versions in `content_items`; an item never submitted counts
 * as undecided), and the newest such run with approved items. Drafting the unit again supersedes
 * them, so the console asks first (spec 002, added 2026-12-27; approved: added the same day,
 * after an approved unit was drafted again by mistake). */
export async function earlierDrafts(
  fetchFn: FetchFn,
  ctx: Context,
  runsDir: string,
  unitId: string,
  task: string,
): Promise<
  | { ok: true; unreviewed?: UnreviewedDraft; approved?: ApprovedDraft }
  | { ok: false; outcome: Outcome }
> {
  const runs = readDraftRuns(runsDir).filter(
    (r) => !r.supersededBy && r.unitId === unitId && r.task === task,
  );
  let unreviewed: UnreviewedDraft | undefined;
  let approved: ApprovedDraft | undefined;
  for (const run of runs.reverse()) {
    // A unit's sentences may be spread over runs that added to each other, and replacing them
    // replaces them all; of a learning item only the newest draft counts.
    if (unreviewed && approved && task !== 'draft.sentence') break;
    const r = await latestItems(fetchFn, ctx, run.itemIds);
    if (!r.ok) return r;
    const undecided = run.itemIds.filter((id) => {
      const s = r.items.get(id)?.status;
      return !s || UNDECIDED.has(s);
    }).length;
    const ok = run.itemIds.filter((id) => r.items.get(id)?.status === 'approved').length;
    const { runId, createdAt } = run;
    if (undecided) {
      if (!unreviewed) unreviewed = { runId, createdAt, undecided };
      else if (task === 'draft.sentence') unreviewed.undecided += undecided;
    }
    if (ok) {
      if (!approved) approved = { runId, createdAt, approved: ok };
      else if (task === 'draft.sentence') approved.approved += ok;
    }
  }
  return {
    ok: true,
    ...(unreviewed ? { unreviewed } : {}),
    ...(approved ? { approved } : {}),
  };
}

/** The newest undecided draft of the unit's `task` (see `earlierDrafts`), or none. */
export async function unreviewedDraft(
  fetchFn: FetchFn,
  ctx: Context,
  runsDir: string,
  unitId: string,
  task: string,
): Promise<{ ok: true; draft?: UnreviewedDraft } | { ok: false; outcome: Outcome }> {
  const r = await earlierDrafts(fetchFn, ctx, runsDir, unitId, task);
  if (!r.ok) return r;
  return { ok: true, ...(r.unreviewed ? { draft: r.unreviewed } : {}) };
}
