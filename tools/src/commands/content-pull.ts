// `soro content pull --course <id>` (T258; contracts/tools-cli.md). Brings approved items from the
// backend (`content_items`) into the course's `items.json` in the private content repository.
//
// It writes only items that are approved, not withdrawn, and whose approval record is valid under
// the language's policy history (data-model.md `ContentItem.approval`, `ContentItem.withdrawn`);
// anything else is reported and left out. For each item it keeps the highest version, so a
// newer local version is never replaced by an older one, and items the backend does not list are
// kept. Running it twice changes nothing. A course directory inside this public repository is
// refused, except under `content/fixtures/`. Bringing drafted learning items and sentences in is
// not done here yet: `soro draft` (T259) writes their records to each run file in the drafts
// directory, ready for it.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { contentItemSchema, isApprovalValid, type ContentItem } from '@soro/content-schema';
import { get, type FetchFn } from '../lib/backend.ts';
import { loadBundle, type LoadedBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot, coursesRoot, findCourseDir, isPublicLocation } from '../lib/paths.ts';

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
    usage: 'soro content pull --course <id> [--courses <dir>] [--content <dir>]',
    options: {
      course: { type: 'string' },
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
      const before = readFileSync(file, 'utf8');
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
      return { ok: true, data: { file, added, updated, unchanged }, errors: [], warnings };
    },
  };
}
