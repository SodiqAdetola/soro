// `soro content pull --course <id>` (T258; contracts/tools-cli.md). Brings approved items from the
// backend (`content_items`) into the course's `items.json` in the private content repository.
//
// It writes only items that are approved, not withdrawn, and whose approval record is valid under
// the language's policy history (data-model.md `ContentItem.approval`, `ContentItem.withdrawn`);
// anything else is reported and left out. For each item it keeps the highest version, so a
// newer local version is never replaced by an older one, and items the backend does not list are
// kept. Running it twice changes nothing. A course directory inside this public repository is
// refused, except under `content/fixtures/`.
//
// With a drafts directory (`--drafts`, `SORO_DRAFTS_ROOT`, or beside the courses root), it then
// brings the drafted records `soro draft` (T259) wrote to each run file into the course (T297;
// FR-090): learning items into `learning-items.json`, sentences into `sentences.json`, and
// accepted answers into the right lists by direction. A record comes in only when every content
// item it references is approved, not withdrawn and validly approved (the checks above); a
// learning item must be one of its plan unit's target items, and a sentence must pass the core
// checks (T260) against the course. Anything else is left out and reported. A file is written only
// when it changes, and a record that came from no known run is the maintainer's own: never replaced
// or dropped.
//
// Redrafts (2026-12-29). A learning item's record is its newest draft that is wholly approved. A
// redraft supersedes the run it replaces as soon as it is drafted, but the approved record stays,
// or comes in, until every part of the redraft is approved; then the redraft takes its place. The
// same goes for sentences drafted again: the old ones leave once every new one is approved. A
// superseded run's content items are written only while a record in the course uses them, so the
// same words are never in it twice.
//
// Clips (2026-12-29). An approved clip of a text in the course comes in with its file, which must be
// the one its record describes, from the drafts folder to the course's media/. Each target text is
// then linked to its clip (`audioItemId`); texts that read the same share one (FR-082).
//
// A course with no items.json yet (a designed course before its first pull) starts from an empty
// list.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { contentItemSchema, isApprovalValid, type ContentItem } from '@soro/content-schema';
import { getAll, type FetchFn } from '../lib/backend.ts';
import { bundleInvalid, loadBundle, type LoadedBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import { migrateRecords } from '../lib/record-migrations.ts';
import { sameLearningItem, supersededItemIds } from '../lib/draft-records.ts';
import type { Issue } from '../lib/issues.ts';
import {
  contentRoot,
  coursesRoot,
  draftsRoot,
  findCourseDir,
  isPublicLocation,
} from '../lib/paths.ts';
import { sentenceChecks } from '../validators/core.ts';
import type { LearningItem, Sentence } from '@soro/content-schema';
import type { DraftRun } from './draft.ts';

type Row = {
  item_id: string;
  version: number;
  language_code: string;
  kind: string;
  content_type: string | null;
  text: string | null;
  media_path: string | null;
  sha256?: string | null;
  bytes?: number | null;
  provenance: unknown;
  approval_status: string;
  approval: unknown;
  withdrawn: boolean;
};

const COLUMNS =
  'item_id,version,language_code,kind,content_type,text,media_path,sha256,bytes,provenance,approval_status,approval,withdrawn';

/** The content item a row describes, in the course-file shape. */
function itemOf(r: Row): unknown {
  return {
    itemId: r.item_id,
    version: r.version,
    languageCode: r.language_code,
    kind: r.kind,
    ...(r.content_type && r.content_type !== r.kind ? { contentType: r.content_type } : {}),
    ...(r.text !== null ? { text: r.text } : {}),
    ...(r.media_path !== null ? { mediaPath: r.media_path } : {}),
    ...(typeof r.sha256 === 'string' ? { sha256: r.sha256 } : {}),
    ...(typeof r.bytes === 'number' ? { bytes: r.bytes } : {}),
    provenance: r.provenance,
    approval: r.approval,
    withdrawn: r.withdrawn,
  };
}

export function contentPullCommand(fetchFn: FetchFn): Command {
  return {
    name: 'content pull',
    summary:
      'Write approved items, with their approval records, from the backend into the course’s items.json.',
    usage:
      'soro content pull --course <id> [--dry-run] [--drafts <dir>] [--courses <dir>] [--content <dir>]',
    options: {
      course: { type: 'string' },
      'dry-run': { type: 'boolean' },
      drafts: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
      // --dry-run says what would change and writes nothing (`soro doctor`).
      const dryRun = values['dry-run'] === true;
      const root = contentRoot(values, ctx);
      const courseDir = findCourseDir(root, values.course, coursesRoot(values, ctx));
      if (!courseDir) return failed('COURSE_NOT_FOUND', values.course);
      if (isPublicLocation(courseDir, ctx)) {
        return failed(
          'PUBLIC_REPOSITORY',
          `${courseDir} is inside this public repository; approved courses live in soro-content`,
        );
      }
      const course = JSON.parse(readFileSync(path.join(courseDir, 'course.json'), 'utf8')) as {
        targetLanguage: string;
        baseLanguage: string;
      };
      const languages = [course.targetLanguage, course.baseLanguage];
      const bundles = new Map<string, LoadedBundle>();
      for (const code of languages) {
        const b = loadBundle(root, code);
        if (!b.ok) return bundleInvalid(b);
        bundles.set(code, b.value);
      }

      // Content items of superseded draft runs, left out below.
      const drafts = draftsRoot(values, ctx);
      // Records in an older format are upgraded first, never flagged (lib/record-migrations.ts).
      migrateRecords(
        { courses: path.dirname(courseDir), drafts: drafts.ok ? drafts.dir : undefined },
        { now: new Date(), dryRun },
      );
      const superseded = drafts.ok
        ? supersededItemIds(path.join(drafts.dir, values.course))
        : new Set<string>();

      const r = await getAll(
        fetchFn,
        ctx,
        `/rest/v1/content_items?select=${COLUMNS}&approval_status=eq.approved&withdrawn=is.false` +
          `&language_code=in.(${languages.map(encodeURIComponent).join(',')})&order=item_id,version`,
      );
      if (!r.ok) return r.outcome;

      // The newest valid approved version of each item. The query asks only for approved,
      // non-withdrawn rows; every row is checked again here all the same.
      const warnings: Issue[] = [];
      const pulled = new Map<string, ContentItem>();
      for (const row of r.data as Row[]) {
        const where = { itemId: row.item_id, message: `version ${row.version}` };
        if (row.approval_status !== 'approved') {
          warnings.push({ code: 'ITEM_NOT_APPROVED', ...where });
          continue;
        }
        if (row.withdrawn) {
          warnings.push({ code: 'ITEM_WITHDRAWN', ...where });
          continue;
        }
        const parsed = contentItemSchema.safeParse(itemOf(row));
        if (!parsed.success) {
          warnings.push({ code: 'SCHEMA_INVALID', ...where });
          continue;
        }
        const bundle = bundles.get(parsed.data.languageCode);
        const validity = bundle
          ? isApprovalValid(parsed.data.approval, bundle.history)
          : { valid: false as const, reason: 'LANGUAGE_NOT_IN_COURSE' };
        if (!validity.valid) {
          warnings.push({ code: 'APPROVAL_INVALID', ...where, message: validity.reason });
          continue;
        }
        const prev = pulled.get(parsed.data.itemId);
        if (!prev || parsed.data.version > prev.version)
          pulled.set(parsed.data.itemId, parsed.data);
      }

      const file = path.join(courseDir, 'items.json');
      const before = existsSync(file) ? readFileSync(file, 'utf8') : '[]\n';
      const local = JSON.parse(before) as ContentItem[];
      const index = new Map(local.map((i, n) => [i.itemId, n]));
      const next = [...local];
      const counts = { added: 0, updated: 0, unchanged: 0 };
      const changed: string[] = [];
      const putText = (item: ContentItem) => {
        const did = put(item);
        counts[did]++;
        if (did !== 'unchanged') changed.push(item.itemId);
      };
      const put = (item: ContentItem): 'added' | 'updated' | 'unchanged' => {
        const at = index.get(item.itemId);
        if (at === undefined) {
          index.set(item.itemId, next.push(item) - 1);
          return 'added';
        }
        if (item.version <= next[at]!.version) return 'unchanged';
        next[at] = item;
        return 'updated';
      };
      const ofTexts = [...pulled.values()]
        .filter((i) => i.kind !== 'audio')
        .sort((a, b) => (a.itemId < b.itemId ? -1 : 1));
      for (const item of ofTexts) if (!superseded.has(item.itemId)) putText(item);

      // Drafted records (T297), when a drafts directory is known.
      let records: RecordCounts | null = null;
      if (drafts.ok) {
        const itemOfId = (id: string) => {
          const at = index.get(id);
          return at === undefined ? pulled.get(id) : next[at];
        };
        const usable = (id: string) => {
          const item = itemOfId(id);
          if (!item || item.approval.status !== 'approved' || item.withdrawn) return false;
          const bundle = bundles.get(item.languageCode);
          return !!bundle && isApprovalValid(item.approval, bundle.history).valid;
        };
        const { used, ...n } = pullRecords({
          courseDir,
          runsDir: path.join(drafts.dir, values.course),
          usable,
          text: (id) => itemOfId(id)?.text,
          profiles: {
            target: bundles.get(course.targetLanguage)!.profile!,
            base: bundles.get(course.baseLanguage)!.profile!,
          },
          warnings,
          dryRun,
        });
        records = n;
        // A superseded run's items, only where a record in the course still stands on them.
        for (const item of ofTexts) {
          if (superseded.has(item.itemId) && used.has(item.itemId)) putText(item);
        }
      }
      const leftOut = ofTexts.filter(
        (i) => superseded.has(i.itemId) && !index.has(i.itemId),
      ).length;

      const clips = pullClips({
        clips: [...pulled.values()].filter((i) => i.kind === 'audio'),
        textOf: (id) => {
          const at = index.get(id);
          return at === undefined ? undefined : next[at];
        },
        put,
        draftsDir: drafts.ok ? path.join(drafts.dir, values.course) : undefined,
        courseDir,
        warnings,
        dryRun,
        changed,
      });
      const linked = linkClips(next, course.targetLanguage);
      if (!dryRun && (counts.added || counts.updated || clips.added || clips.updated || linked)) {
        writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
      }
      return {
        ok: true,
        data: {
          file,
          ...counts,
          superseded: leftOut,
          records,
          clips: { ...clips, linked },
          changed,
        },
        errors: [],
        warnings,
      };
    },
  };
}

const nfc = (t: string | undefined) => (t ?? '').normalize('NFC');

/** Copies each approved clip of a text in the course, with its record. */
function pullClips(args: {
  clips: ContentItem[];
  textOf: (itemId: string) => ContentItem | undefined;
  put: (item: ContentItem) => 'added' | 'updated' | 'unchanged';
  draftsDir: string | undefined;
  courseDir: string;
  warnings: Issue[];
  dryRun: boolean;
  /** Names each clip it brings. */
  changed: string[];
}): { added: number; updated: number } {
  const n = { added: 0, updated: 0 };
  for (const clip of args.clips.sort((a, b) => (a.itemId < b.itemId ? -1 : 1))) {
    if (clip.provenance.origin !== 'aiSynthesized') continue;
    const source = args.textOf(clip.provenance.sourceItemId);
    // Of a text not in the course, or of words since corrected: not this course's clip.
    if (!source || nfc(source.text) !== nfc(clip.text)) continue;
    const has = args.textOf(clip.itemId);
    if (has && has.version >= clip.version) continue;
    const refuse = (code: string) =>
      args.warnings.push({
        code,
        itemId: clip.itemId,
        message: `version ${clip.version}: ${clip.mediaPath}`,
      });
    const inside = (root: string) => {
      const f = path.resolve(root, clip.mediaPath!);
      return f.startsWith(path.resolve(root) + path.sep) ? f : undefined;
    };
    const from = args.draftsDir && inside(args.draftsDir);
    const to = inside(args.courseDir);
    if (!from || !to || !existsSync(from)) {
      refuse('MEDIA_NOT_FOUND');
      continue;
    }
    const bytes = readFileSync(from);
    if (
      bytes.length !== clip.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== clip.sha256
    ) {
      refuse('MEDIA_HASH_MISMATCH');
      continue;
    }
    if (!args.dryRun) {
      mkdirSync(path.dirname(to), { recursive: true });
      writeFileSync(to, bytes);
    }
    const did = args.put(clip);
    if (did === 'unchanged') continue;
    n[did]++;
    args.changed.push(clip.itemId);
  }
  return n;
}

/** Links each target-language text to its approved clip, one clip for texts that read the same: one
 * already linked, else the first by ID. Returns how many links changed. */
function linkClips(items: ContentItem[], targetLanguage: string): number {
  const good = (i: ContentItem) => i.approval.status === 'approved' && !i.withdrawn;
  const clips = new Map<string, string[]>();
  for (const c of items) {
    if (c.kind !== 'audio' || c.languageCode !== targetLanguage || !good(c)) continue;
    clips.set(nfc(c.text), [...(clips.get(nfc(c.text)) ?? []), c.itemId].sort());
  }
  let linked = 0;
  for (const [text, ids] of clips) {
    const texts = items.filter(
      (i) => i.kind === 'text' && i.languageCode === targetLanguage && nfc(i.text) === text,
    );
    const chosen = texts.map((t) => t.audioItemId).find((id) => id && ids.includes(id)) ?? ids[0]!;
    for (const t of texts) {
      if (t.audioItemId === chosen) continue;
      items[items.indexOf(t)] = { ...t, audioItemId: chosen };
      linked++;
    }
  }
  return linked;
}

type RecordCounts = {
  learningItems: number;
  sentences: number;
  alternatives: number;
  /** Of those, how many took the place of an approved earlier draft. */
  replaced: number;
};

const readJsonList = <T>(f: string): T[] =>
  existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T[]) : [];
/** Writes the list only when its content differs from the file's (formatting aside). */
const writeIfChanged = (f: string, list: unknown[]) => {
  const now = JSON.stringify(list);
  if (existsSync(f) && JSON.stringify(JSON.parse(readFileSync(f, 'utf8'))) === now) return;
  writeFileSync(f, JSON.stringify(list, null, 2) + '\n');
};

/** Brings the drafted records of every run file into the course files (T297). */
function pullRecords(args: {
  courseDir: string;
  runsDir: string;
  usable: (itemId: string) => boolean;
  text: (itemId: string) => string | undefined;
  profiles: {
    target: NonNullable<LoadedBundle['profile']>;
    base: NonNullable<LoadedBundle['profile']>;
  };
  warnings: Issue[];
  dryRun: boolean;
}): RecordCounts & { used: Set<string> } {
  const { courseDir, warnings } = args;
  const counts = { learningItems: 0, sentences: 0, alternatives: 0, replaced: 0 };
  // Every content item the course's records stand on.
  const used = new Set<string>();
  const done = () => ({ ...counts, used });
  if (!existsSync(args.runsDir)) return done();
  // Oldest first, as they were drafted.
  const all = readdirSync(args.runsDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map(
      (f) =>
        JSON.parse(readFileSync(path.join(args.runsDir, f), 'utf8')) as DraftRun & {
          supersededBy?: string;
        },
    )
    .sort(
      (a, b) =>
        String(a.createdAt).localeCompare(String(b.createdAt)) ||
        String(a.runId).localeCompare(String(b.runId)),
    );
  const runs = all.filter((run) => !run.supersededBy);
  const older = all.filter((run) => run.supersededBy);
  const planFile = path.join(courseDir, 'plan.json');
  if (!existsSync(planFile)) {
    if (runs.length) warnings.push({ code: 'PLAN_NOT_FOUND', path: planFile });
    return done();
  }
  // The parts of the plan the pull reads: units in course order and their target items.
  const plan = JSON.parse(readFileSync(planFile, 'utf8')) as {
    sections: {
      order: number;
      units: { unitId: string; order: number; targetItems: { learningItemId: string }[] }[];
    }[];
  };
  const planUnits = [...plan.sections]
    .sort((a, b) => a.order - b.order)
    .flatMap((sec) => [...sec.units].sort((a, b) => a.order - b.order));
  const targets = new Map(
    planUnits.map((u) => [u.unitId, new Set(u.targetItems.map((t) => t.learningItemId))]),
  );
  const liFile = path.join(courseDir, 'learning-items.json');
  const sFile = path.join(courseDir, 'sentences.json');
  const learningItems = readJsonList<LearningItem>(liFile);
  const sentences = readJsonList<Sentence>(sFile);
  const missing = (ids: readonly string[]) => ids.find((id) => !args.usable(id));

  const partsOf = (li: LearningItem) => [
    ...(li.formItemIds ?? []),
    li.meaningItemId,
    ...(li.acceptedMeaningItemIds ?? []),
  ];
  // Each learning item's drafts, best first: the current ones, newest first, then those replaced.
  const draftsOf = new Map<string, { li: LearningItem; current: boolean }[]>();
  for (const [from, current] of [
    [runs, true],
    [older, false],
  ] as const) {
    for (const li of [...from].reverse().flatMap((r) => r.learningItems ?? [])) {
      const list = draftsOf.get(li.learningItemId) ?? [];
      draftsOf.set(li.learningItemId, [...list, { li, current }]);
    }
  }
  for (const [learningItemId, choices] of draftsOf) {
    const at = learningItems.findIndex((l) => l.learningItemId === learningItemId);
    const has = learningItems[at];
    // The maintainer's own record: from no run.
    if (has && !choices.some((c) => sameLearningItem(c.li, has))) continue;
    for (const { li, current } of choices) {
      if (has && sameLearningItem(li, has)) break;
      // What is in the course is never replaced by a draft that was itself replaced.
      if (has && !current) break;
      const where = { learningItemId, unitId: li.unitId };
      if (!targets.get(li.unitId)?.has(learningItemId)) {
        if (current) warnings.push({ code: 'RECORD_NOT_IN_PLAN', ...where });
        continue;
      }
      const bad = missing(partsOf(li));
      if (bad) {
        if (current) warnings.push({ code: 'RECORD_NOT_READY', ...where, itemId: bad });
        continue;
      }
      if (has) {
        learningItems[at] = li;
        counts.replaced++;
      } else learningItems.push(li);
      counts.learningItems++;
      break;
    }
  }

  const unitOrder = planUnits.map((u) => u.unitId);
  // A hand-written course file may leave its empty lists out.
  const textsOf = (x: Pick<Sentence, 'targetItemId' | 'meaningItemId'> & Partial<Sentence>) => [
    x.targetItemId,
    x.meaningItemId,
    ...(x.acceptedTargetItemIds ?? []),
    ...(x.acceptedMeaningItemIds ?? []),
    ...(x.targetTileItemIds ?? []),
    ...(x.baseTileItemIds ?? []),
  ];
  // Sentences drafted again (2026-12-29). A unit's old sentences leave once every sentence that
  // replaces them is approved; until then its newest wholly approved set stands.
  const sentBack = new Set(
    runs.flatMap((r) => (r as { replacesSentenceIds?: string[] }).replacesSentenceIds ?? []),
  );
  const ready = (r: DraftRun) =>
    (r.sentences ?? []).every((x) => sentBack.has(x.sentenceId) || !missing(textsOf(x)));
  const standing: DraftRun[] = [];
  const leaving = new Set<string>();
  for (const unitId of new Set(older.flatMap((r) => (r.sentences ?? []).map((x) => x.unitId)))) {
    const ofUnit = (r: DraftRun) => (r.sentences ?? []).some((x) => x.unitId === unitId);
    const replacing = runs.filter(ofUnit);
    const kept =
      replacing.length && replacing.every(ready)
        ? undefined
        : [...older].reverse().find((r) => ofUnit(r) && ready(r));
    if (kept) standing.push(kept);
    else if (!replacing.length || !replacing.every(ready)) continue;
    for (const r of older.filter((r) => ofUnit(r) && r !== kept)) {
      for (const x of r.sentences ?? []) leaving.add(x.sentenceId);
    }
  }
  for (const r of runs.filter(ready)) {
    for (const x of (r as { replacesSentenceIds?: string[] }).replacesSentenceIds ?? []) {
      leaving.add(x);
    }
  }
  for (const id of leaving) {
    const at = sentences.findIndex((x) => x.sentenceId === id);
    if (at < 0) continue;
    sentences.splice(at, 1);
    counts.replaced++;
  }

  for (const x of [...standing, ...runs].flatMap((r) => r.sentences ?? [])) {
    if (leaving.has(x.sentenceId) || sentences.some((y) => y.sentenceId === x.sentenceId)) continue;
    const where = { sentenceId: x.sentenceId, unitId: x.unitId };
    const bad = missing(textsOf(x));
    if (bad) {
      warnings.push({ code: 'RECORD_NOT_READY', ...where, itemId: bad });
      continue;
    }
    const failed = sentenceChecks(x, {
      text: args.text,
      learningItems,
      unitOrder,
      target: args.profiles.target,
      base: args.profiles.base,
    }).filter((c) => c.verdict === 'fail');
    if (failed.length) {
      warnings.push({
        code: 'SENTENCE_CHECK_FAILED',
        ...where,
        message: failed.map((c) => c.checkId).join(', '),
      });
      continue;
    }
    sentences.push(x);
    counts.sentences++;
  }

  // Accepted answers, by direction: into the target side for baseToTarget, else the base side.
  const add = (list: string[] | undefined, ids: readonly string[]) => {
    const out = [...(list ?? [])];
    for (const id of ids) if (!out.includes(id)) out.push(id);
    return out;
  };
  for (const a of runs.flatMap((r) => r.alternatives ?? [])) {
    const ok = a.itemIds.filter((id) => args.usable(id));
    for (const id of a.itemIds.filter((i) => !ok.includes(i))) {
      warnings.push({
        code: 'RECORD_NOT_READY',
        itemId: id,
        ...(a.sentenceId ? { sentenceId: a.sentenceId } : {}),
        ...(a.learningItemId ? { learningItemId: a.learningItemId } : {}),
      });
    }
    if (!ok.length) continue;
    if (a.sentenceId) {
      const x = sentences.find((y) => y.sentenceId === a.sentenceId);
      if (!x) continue;
      const key =
        a.direction === 'baseToTarget' ? 'acceptedTargetItemIds' : 'acceptedMeaningItemIds';
      const next = add(x[key], ok);
      if (next.length !== x[key].length) counts.alternatives += next.length - x[key].length;
      x[key] = next;
    } else if (a.learningItemId) {
      const li = learningItems.find((l) => l.learningItemId === a.learningItemId);
      if (!li) continue;
      if (a.direction === 'baseToTarget') {
        const next = add(li.formItemIds, ok);
        counts.alternatives += next.length - li.formItemIds.length;
        li.formItemIds = next;
      } else {
        const before = li.acceptedMeaningItemIds?.length ?? 0;
        li.acceptedMeaningItemIds = add(li.acceptedMeaningItemIds, ok);
        counts.alternatives += li.acceptedMeaningItemIds.length - before;
      }
    }
  }
  if (!args.dryRun) {
    writeIfChanged(liFile, learningItems);
    writeIfChanged(sFile, sentences);
  }
  for (const id of [...learningItems.flatMap(partsOf), ...sentences.flatMap(textsOf)]) used.add(id);
  return done();
}
