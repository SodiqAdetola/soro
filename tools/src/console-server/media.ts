// Clips and masters for the console's audio review (spec 002 T026; contracts/local-api.md
// "Audio review"; data-model.md `Take.clipUrl`, `Take.masterUrl`). A clip is
// `media/<itemId>.v<version>.<ext>` in its course directory: a drafted one under the drafts root
// (`<drafts>/<course>/`), an approved one in the course (`<courses>/<course>/`). A trimmed word
// clip's untrimmed master is the clip cache's entry for the clip's fingerprint. Files are read
// only inside these roots (no `..`, no link out of a root), only for a course in the caller's
// languages, and a response never names a file-system path.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { refuse, requireLanguage, type Refusal, type Session } from './auth.ts';
import type { Roots } from './routes.ts';
import type { ApiResult } from './server.ts';

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const isText = (v: unknown): v is string => typeof v === 'string';
const FINGERPRINT = /^[0-9a-f]{64}$/;
const AUDIO_TYPES: Record<string, string> = {
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
};

const asResult = (r: Refusal): ApiResult => ({ status: r.status, body: r.outcome });

const missing = () => asResult(refuse(404, 'CLIP_MISSING', 'This clip is not on this computer.'));

/** `file` if it is a regular file whose real path is inside `root`. */
function confined(root: string, file: string): string | undefined {
  try {
    const realRoot = realpathSync(root);
    const real = realpathSync(file);
    if (!real.startsWith(realRoot + path.sep)) return undefined;
    return statSync(real).isFile() ? real : undefined;
  } catch {
    return undefined;
  }
}

const subdirs = (root: string | undefined) => {
  if (!root || !existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && ID.test(e.name))
    .map((e) => e.name);
};

/** The course's target language, from its course.json in the courses root. */
function courseLanguage(roots: Roots, courseId: string): string | undefined {
  if (!roots.courses) return undefined;
  const file = confined(roots.courses, path.join(roots.courses, courseId, 'course.json'));
  if (!file) return undefined;
  try {
    const c = JSON.parse(readFileSync(file, 'utf8')) as { targetLanguage?: unknown };
    return isText(c.targetLanguage) ? c.targetLanguage : undefined;
  } catch {
    return undefined;
  }
}

type Found = { file: string; courseId: string };

function findClipFile(roots: Roots, itemId: string, version: number): Found | undefined {
  const name = `${itemId}.v${version}`;
  for (const root of [roots.drafts, roots.courses]) {
    for (const courseId of subdirs(root)) {
      for (const ext of Object.keys(AUDIO_TYPES)) {
        const file = confined(root!, path.join(root!, courseId, 'media', `${name}${ext}`));
        if (file) return { file, courseId };
      }
    }
  }
  // An approved clip in a course, by its record's mediaPath (still inside that course).
  for (const courseId of subdirs(roots.courses)) {
    const dir = path.join(roots.courses!, courseId);
    const itemsFile = confined(roots.courses!, path.join(dir, 'items.json'));
    if (!itemsFile) continue;
    try {
      const items = JSON.parse(readFileSync(itemsFile, 'utf8')) as {
        itemId?: unknown;
        version?: unknown;
        kind?: unknown;
        mediaPath?: unknown;
      }[];
      const item = items.find(
        (i) => i.itemId === itemId && i.version === version && i.kind === 'audio',
      );
      if (item && isText(item.mediaPath) && AUDIO_TYPES[path.extname(item.mediaPath)]) {
        const file = confined(dir, path.join(dir, item.mediaPath));
        if (file) return { file, courseId };
      }
    } catch {
      // not an items file
    }
  }
  return undefined;
}

function serve(roots: Roots, session: Session, found: Found): ApiResult {
  const language = courseLanguage(roots, found.courseId);
  if (!language) return missing();
  const refused = requireLanguage(session, language);
  if (refused) return asResult(refused);
  return {
    status: 200,
    bytes: new Uint8Array(readFileSync(found.file)),
    contentType: AUDIO_TYPES[path.extname(found.file)] ?? 'application/octet-stream',
  };
}

const validRequest = (itemId: string, version: number) =>
  ID.test(itemId) && Number.isInteger(version) && version >= 1;

export async function readClip(
  roots: Roots,
  session: Session,
  itemId: string,
  version: number,
): Promise<ApiResult> {
  if (!validRequest(itemId, version)) return missing();
  const found = findClipFile(roots, itemId, version);
  return found ? serve(roots, session, found) : missing();
}

/** A drafted audio item's record, from the drafts root's run files. */
function draftedItem(
  roots: Roots,
  itemId: string,
  version: number,
): { courseId: string; fingerprint?: string } | undefined {
  for (const courseId of subdirs(roots.drafts)) {
    const dir = path.join(roots.drafts!, courseId);
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const file = confined(roots.drafts!, path.join(dir, f));
      if (!file) continue;
      try {
        const run = JSON.parse(readFileSync(file, 'utf8')) as {
          items?: { itemId?: unknown; version?: unknown; provenance?: { fingerprint?: unknown } }[];
        };
        const item = run.items?.find((i) => i.itemId === itemId && i.version === version);
        if (item) {
          const fp = item.provenance?.fingerprint;
          return { courseId, ...(typeof fp === 'string' ? { fingerprint: fp } : {}) };
        }
      } catch {
        // not a run file
      }
    }
  }
  return undefined;
}

export async function readMaster(
  roots: Roots,
  session: Session,
  itemId: string,
  version: number,
): Promise<ApiResult> {
  if (!validRequest(itemId, version) || !roots.cache) return missing();
  const item = draftedItem(roots, itemId, version);
  if (!item?.fingerprint || !FINGERPRINT.test(item.fingerprint)) return missing();
  for (const ext of Object.keys(AUDIO_TYPES)) {
    const file = confined(roots.cache, path.join(roots.cache, `${item.fingerprint}${ext}`));
    if (file) return serve(roots, session, { file, courseId: item.courseId });
  }
  return missing();
}

const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** A course's own media item (a clip or a picture), by its items.json record, for the preview
 * (spec 002 T087). Only inside that course's directory, only for the caller's languages. */
export async function readCourseMedia(
  roots: Roots,
  session: Session,
  itemId: string,
  version: number,
): Promise<ApiResult> {
  if (!validRequest(itemId, version) || !roots.courses) return missing();
  for (const courseId of subdirs(roots.courses)) {
    const dir = path.join(roots.courses, courseId);
    const itemsFile = confined(roots.courses, path.join(dir, 'items.json'));
    if (!itemsFile) continue;
    let items: { itemId?: unknown; version?: unknown; mediaPath?: unknown }[];
    try {
      items = JSON.parse(readFileSync(itemsFile, 'utf8')) as typeof items;
    } catch {
      continue;
    }
    const item = items.find((i) => i.itemId === itemId && i.version === version);
    if (!item || !isText(item.mediaPath)) continue;
    const type =
      AUDIO_TYPES[path.extname(item.mediaPath)] ?? IMAGE_TYPES[path.extname(item.mediaPath)];
    const file = type ? confined(dir, path.join(dir, item.mediaPath)) : undefined;
    if (!file) return missing();
    const language = courseLanguage(roots, courseId);
    if (!language) return missing();
    const refused = requireLanguage(session, language);
    if (refused) return asResult(refused);
    return { status: 200, bytes: new Uint8Array(readFileSync(file)), contentType: type! };
  }
  return missing();
}
