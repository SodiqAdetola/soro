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
// checks (T260) against the course. Anything else is left out and reported. A local record is
// never replaced or dropped, and a file is written only when it changes.
//
// A superseded run's content items (lib/draft-records.ts) are never written to items.json either,
// even when they were approved before the newer run replaced them: the newer run's items stand
// for the same records, so writing both would put the same words in the course twice (spec 002,
// added 2026-12-27). An item that a run not superseded also lists is kept. A course with no
// items.json yet (a designed course before its first pull) starts from an empty list.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { contentItemSchema, isApprovalValid, type ContentItem } from '@soro/content-schema';
import { get, type FetchFn } from '../lib/backend.ts';
import { loadBundle, type LoadedBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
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
  provenance: unknown;
  approval_status: string;
  approval: unknown;
  withdrawn: boolean;
};

const COLUMNS =
  'item_id,version,language_code,kind,content_type,text,media_path,provenance,approval_status,approval,withdrawn';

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
    usage: 'soro content pull --course <id> [--drafts <dir>] [--courses <dir>] [--content <dir>]',
    options: {
      course: { type: 'string' },
      drafts: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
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
        if (!b.ok) return failed('BUNDLE_INVALID', code);
        bundles.set(code, b.value);
      }

      // Content items of superseded draft runs, left out below.
      const drafts = draftsRoot(values, ctx);
      const superseded = drafts.ok
        ? supersededItemIds(path.join(drafts.dir, values.course))
        : new Set<string>();

      const r = await get(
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
      let leftOutSuperseded = 0;
      for (const row of r.data as Row[]) {
        const where = { itemId: row.item_id, message: `version ${row.version}` };
        if (superseded.has(row.item_id)) {
          leftOutSuperseded++;
          continue;
        }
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
      let added = 0;
      let updated = 0;
      let unchanged = 0;
      const next = [...local];
      for (const id of [...pulled.keys()].sort()) {
        const item = pulled.get(id)!;
        const at = index.get(id);
        if (at === undefined) {
          next.push(item);
          added++;
        } else if (item.version > next[at]!.version) {
          next[at] = item;
          updated++;
        } else unchanged++;
      }
      const after = JSON.stringify(next, null, 2) + '\n';
      if (after !== before && (added || updated)) writeFileSync(file, after);

      // Drafted records (T297), when a drafts directory is known.
      let records: { learningItems: number; sentences: number; alternatives: number } | null = null;
      if (drafts.ok) {
        const usable = (id: string) => {
          const item = next.find((i) => i.itemId === id);
          if (!item || item.approval.status !== 'approved' || item.withdrawn) return false;
          const bundle = bundles.get(item.languageCode);
          return !!bundle && isApprovalValid(item.approval, bundle.history).valid;
        };
        records = pullRecords({
          courseDir,
          runsDir: path.join(drafts.dir, values.course),
          usable,
          text: (id) => next.find((i) => i.itemId === id)?.text,
          profiles: {
            target: bundles.get(course.targetLanguage)!.profile!,
            base: bundles.get(course.baseLanguage)!.profile!,
          },
          warnings,
        });
      }
      return {
        ok: true,
        data: { file, added, updated, unchanged, superseded: leftOutSuperseded, records },
        errors: [],
        warnings,
      };
    },
  };
}

const readJsonList = <T>(f: string): T[] =>
  existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T[]) : [];
/** Writes the list only when its content differs from the file's (formatting aside). */
const writeIfChanged = (f: string, list: unknown[]) => {
  const now = JSON.stringify(list);
  if (existsSync(f) && JSON.stringify(JSON.parse(readFileSync(f, 'utf8'))) === now) return;
  writeFileSync(f, JSON.stringify(list, null, 2) + '\n');
};

/** The content items only superseded draft runs list (none when the folder is missing). */
function supersededItemIds(runsDir: string): Set<string> {
  if (!existsSync(runsDir)) return new Set();
  const runs = readdirSync(runsDir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => {
      try {
        return [
          JSON.parse(readFileSync(path.join(runsDir, f), 'utf8')) as {
            supersededBy?: unknown;
            items?: { itemId?: unknown }[];
          },
        ];
      } catch {
        return [];
      }
    });
  const idsOf = (run: (typeof runs)[number]) =>
    Array.isArray(run.items) ? run.items.map((i) => String(i.itemId)) : [];
  const live = new Set(runs.filter((run) => typeof run.supersededBy !== 'string').flatMap(idsOf));
  return new Set(
    runs
      .filter((run) => typeof run.supersededBy === 'string')
      .flatMap(idsOf)
      .filter((id) => !live.has(id)),
  );
}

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
}): { learningItems: number; sentences: number; alternatives: number } {
  const { courseDir, warnings } = args;
  const counts = { learningItems: 0, sentences: 0, alternatives: 0 };
  if (!existsSync(args.runsDir)) return counts;
  const runs = readdirSync(args.runsDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map(
      (f) =>
        JSON.parse(readFileSync(path.join(args.runsDir, f), 'utf8')) as DraftRun & {
          supersededBy?: string;
        },
    )
    // A superseded run's records are never pulled (lib/draft-records.ts).
    .filter((run) => !run.supersededBy);
  const planFile = path.join(courseDir, 'plan.json');
  if (!existsSync(planFile)) {
    if (runs.length) warnings.push({ code: 'PLAN_NOT_FOUND', path: planFile });
    return counts;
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

  for (const li of runs.flatMap((r) => r.learningItems ?? [])) {
    if (learningItems.some((l) => l.learningItemId === li.learningItemId)) continue;
    const where = { learningItemId: li.learningItemId, unitId: li.unitId };
    if (!targets.get(li.unitId)?.has(li.learningItemId)) {
      warnings.push({ code: 'RECORD_NOT_IN_PLAN', ...where });
      continue;
    }
    const bad = missing([
      ...li.formItemIds,
      li.meaningItemId,
      ...(li.acceptedMeaningItemIds ?? []),
    ]);
    if (bad) {
      warnings.push({ code: 'RECORD_NOT_READY', ...where, itemId: bad });
      continue;
    }
    learningItems.push(li);
    counts.learningItems++;
  }

  const unitOrder = planUnits.map((u) => u.unitId);
  for (const x of runs.flatMap((r) => r.sentences ?? [])) {
    if (sentences.some((y) => y.sentenceId === x.sentenceId)) continue;
    const where = { sentenceId: x.sentenceId, unitId: x.unitId };
    const bad = missing([
      x.targetItemId,
      x.meaningItemId,
      ...x.acceptedTargetItemIds,
      ...x.acceptedMeaningItemIds,
      ...x.targetTileItemIds,
      ...x.baseTileItemIds,
    ]);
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
  writeIfChanged(liFile, learningItems);
  writeIfChanged(sFile, sentences);
  return counts;
}
