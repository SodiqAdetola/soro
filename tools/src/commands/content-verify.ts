// `soro content verify` (contracts/tools-cli.md; T034). Re-checks every built pack: signature,
// hashes, approval status and size, then re-runs the teach-before-test check (checkCurriculum)
// over the curriculum the verified packs carry, per course (T198). CI runs it and blocks on
// failure.
//
// Every packed item's approval record is checked against the policy history in the repository's
// language bundles (T173), offline. Checking it against the backend audit trail
// (`content_audit`) is added once that function exists (T128).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  PACK_MAX_BYTES,
  PACK_WARN_BYTES,
  checkCurriculum,
  isApprovalValid,
  itemVersionConflicts,
  policyEntryFor,
  trustedKeysFrom,
  verifyOutlineFile,
  verifyPack,
  type CourseOutline,
  type TrustedKey,
  type VerifiedPack,
} from '@soro/content-schema';
import { UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { formatBundleError, loadBundle, type LoadedBundle } from '../lib/bundle.ts';
import { readPackDir } from '../lib/pack-files.ts';
import { contentRoot, packsOutDir, readReleaseKeys } from '../lib/paths.ts';
import { devTrustedKey } from '../lib/signing-key.ts';

export type VerifyOptions = {
  packsDir: string;
  /** The content root whose language bundles hold the policy history every approval record is
   * checked against (contracts/tools-cli.md; FR-064). */
  contentRoot: string;
  trustedKeys: TrustedKey[];
  revokedKeyIds: string[];
};

export function verifyPacks(opts: VerifyOptions): Outcome {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const verified: { packId: string; packVersion: number; totalBytes: number }[] = [];
  const packsByCourse = new Map<string, VerifiedPack[]>();
  const bundles = new Map<string, LoadedBundle | undefined>();
  const bundleFor = (code: string): LoadedBundle | undefined => {
    if (bundles.has(code)) return bundles.get(code);
    const r = loadBundle(opts.contentRoot, code);
    bundles.set(code, r.ok ? r.value : undefined);
    if (!r.ok)
      for (const e of r.error) errors.push({ code: e.code, message: formatBundleError(e) });
    return r.ok ? r.value : undefined;
  };

  const dirs = existsSync(opts.packsDir)
    ? readdirSync(opts.packsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : [];
  for (const name of dirs) {
    if (name === OUTLINES_DIR) {
      errors.push(...verifyOutlines(path.join(opts.packsDir, name), opts));
      continue;
    }
    if (name.startsWith('.staging-')) {
      warnings.push({ code: 'STAGING_LEFTOVER', path: name });
      continue;
    }
    const dir = path.join(opts.packsDir, name);
    const err = (code: string, extra: Partial<Issue> = {}) =>
      errors.push({ code, path: name, ...extra });
    let manifest: {
      packId?: unknown;
      packVersion?: unknown;
      releaseKeyId?: unknown;
      totalBytes?: unknown;
    };
    let sig: string;
    try {
      manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      sig = readFileSync(path.join(dir, 'manifest.sig'), 'utf8');
    } catch {
      err('MANIFEST_INVALID', {
        message: 'manifest.json or manifest.sig is missing or unreadable',
      });
      continue;
    }
    if (
      typeof manifest.releaseKeyId === 'string' &&
      opts.revokedKeyIds.includes(manifest.releaseKeyId)
    ) {
      err('KEY_REVOKED', { message: manifest.releaseKeyId });
      continue;
    }
    const result = verifyPack(manifest, sig, readPackDir(dir), opts.trustedKeys, new Set());
    if (!result.ok) {
      err(result.error.code, {
        ...(result.error.itemId ? { itemId: result.error.itemId } : {}),
        ...(result.error.path ? { message: result.error.path } : {}),
      });
      continue;
    }
    const m = result.value.manifest;
    if (name !== `${m.packId}@${m.packVersion}`) err('PACK_DIR_MISMATCH', { packId: m.packId });
    if (m.totalBytes > PACK_MAX_BYTES) err('PACK_TOO_LARGE', { packId: m.packId });
    else if (m.totalBytes > PACK_WARN_BYTES)
      warnings.push({ code: 'PACK_LARGE', path: name, packId: m.packId });
    verified.push({ packId: m.packId, packVersion: m.packVersion, totalBytes: m.totalBytes });
    packsByCourse.set(m.courseId, [...(packsByCourse.get(m.courseId) ?? []), result.value]);
    errors.push(...approvalIssues(result.value, name, bundleFor));
  }
  const allItems = [...packsByCourse.values()].flat().flatMap((p) => p.lesson.items);
  for (const c of itemVersionConflicts(allItems)) {
    errors.push({
      code: 'ITEM_VERSION_CONFLICT',
      itemId: c.itemId,
      message: `version ${c.version}`,
    });
  }
  // The curriculum is rebuilt only from a full set of verified packs: with one refused, every
  // pool and lesson after it would be reported again as noise.
  for (const packs of errors.length ? [] : packsByCourse.values()) {
    // A lesson under the recycling share or the unit shape warns (FR-093, FR-104); every other
    // violation is an error.
    for (const { severity, ...issue } of curriculumIssues(packs)) {
      (severity === 'warning' ? warnings : errors).push(issue);
    }
  }
  if (!dirs.some((d) => d !== OUTLINES_DIR)) errors.push({ code: 'NO_PACKS', path: opts.packsDir });
  return { ok: errors.length === 0, data: { verified }, errors, warnings };
}

/** Every packed item's approval must be valid under its language's policy history, as the
 * repository's bundles record it (FR-064). Nothing here depends on who approved. */
function approvalIssues(
  pack: VerifiedPack,
  dir: string,
  bundleFor: (code: string) => LoadedBundle | undefined,
): Issue[] {
  const issues: Issue[] = [];
  for (const item of pack.lesson.items) {
    const bundle = bundleFor(item.languageCode);
    if (!bundle) continue;
    const where = { path: dir, packId: pack.manifest.packId, itemId: item.itemId };
    const entry = policyEntryFor(item, bundle.approvalPolicy);
    if (!entry.ok) {
      issues.push({ code: entry.code, ...where, message: entry.contentType });
      continue;
    }
    const validity = isApprovalValid(item.approval, bundle.history);
    if (!validity.valid)
      issues.push({ code: 'APPROVAL_INVALID', ...where, message: validity.reason });
  }
  return issues;
}

/** Rebuilds a course's curriculum from its verified packs (the newest outline, and every pack's
 * lesson, exercises, learning items and Tips) and runs checkCurriculum over it. */
function curriculumIssues(packs: VerifiedPack[]): (Issue & { severity?: 'warning' })[] {
  let outline: CourseOutline | undefined;
  for (const p of packs) {
    const o = p.courseConfig?.outline;
    if (o && (!outline || newerSemver(o.courseVersion, outline.courseVersion))) outline = o;
  }
  if (!outline) return [];
  const byId = <T>(list: T[], key: (t: T) => string) => [
    ...new Map(list.map((x) => [key(x), x])).values(),
  ];
  const lessons = packs.map((p) => p.lesson.lesson);
  const exercises = byId(
    packs.flatMap((p) => p.lesson.exercises),
    (e) => e.exerciseId,
  );
  const learningItems = byId(
    packs.flatMap((p) => p.lesson.learningItems),
    (l) => l.learningItemId,
  );
  const tips = byId(
    packs.flatMap((p) => p.lesson.tips),
    (t) => t.tipId,
  );
  // Only lessons that were built can be checked; a unit's other lessons are left out.
  const built = new Set(lessons.map((l) => l.lessonId));
  const course = {
    sections: outline.sections.map((s) => ({
      ...s,
      units: s.units.map((u) => ({ ...u, lessons: u.lessons.filter((l) => built.has(l)) })),
    })),
  };
  return checkCurriculum(course, lessons, exercises, learningItems, tips).map((v) => ({ ...v }));
}

function newerSemver(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/).slice(0, 3).map(Number));
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return (x![i] ?? 0) > (y![i] ?? 0);
  return false;
}

export function trustedKeysForEnv(root: string, env: 'dev' | 'prod', ctx: Context) {
  const releaseKeys = readReleaseKeys(root);
  const trusted = trustedKeysFrom(releaseKeys);
  if (env === 'dev') {
    const dev = devTrustedKey(ctx);
    if (dev) trusted.push(dev);
  }
  const revoked = releaseKeys.keys.filter((k) => k.status === 'revoked').map((k) => k.keyId);
  return { trusted, revoked };
}

export const contentVerifyCommand: Command = {
  name: 'content verify',
  summary: 'Re-check every built pack: signature, hashes, approval and size.',
  usage: 'soro content verify [--env dev|prod] [--packs <dir>] [--content <dir>]',
  options: {
    env: { type: 'string', default: 'prod' },
    packs: { type: 'string' },
    content: { type: 'string' },
  },
  async run(values, ctx) {
    const env = values.env;
    if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
    const { trusted, revoked } = trustedKeysForEnv(contentRoot(values, ctx), env, ctx);
    const packsDir =
      typeof values.packs === 'string' ? path.resolve(values.packs) : packsOutDir({}, ctx, env);
    return verifyPacks({
      packsDir,
      contentRoot: contentRoot(values, ctx),
      trustedKeys: trusted,
      revokedKeyIds: revoked,
    });
  },
};

const OUTLINES_DIR = 'outlines';

/** Every standalone course outline (T190) must verify with a trusted, unrevoked key and sit in
 * `outlines/<courseId>@<courseVersion>/`. */
function verifyOutlines(
  root: string,
  opts: { trustedKeys: readonly TrustedKey[]; revokedKeyIds: readonly string[] },
): Issue[] {
  const issues: Issue[] = [];
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.staging-')) continue;
    const at = `${OUTLINES_DIR}/${e.name}`;
    let file: { releaseKeyId?: unknown; courseId?: unknown; outline?: { courseVersion?: unknown } };
    let sig: string;
    try {
      file = JSON.parse(readFileSync(path.join(root, e.name, 'outline.json'), 'utf8'));
      sig = readFileSync(path.join(root, e.name, 'outline.sig'), 'utf8');
    } catch {
      issues.push({ code: 'OUTLINE_INVALID', path: at });
      continue;
    }
    if (typeof file.releaseKeyId === 'string' && opts.revokedKeyIds.includes(file.releaseKeyId)) {
      issues.push({ code: 'KEY_REVOKED', path: at, message: file.releaseKeyId });
      continue;
    }
    const r = verifyOutlineFile(file, sig, opts.trustedKeys);
    if (!r.ok) {
      issues.push({ code: r.error, path: at });
      continue;
    }
    if (e.name !== `${r.value.courseId}@${r.value.outline.courseVersion}`) {
      issues.push({ code: 'OUTLINE_DIR_MISMATCH', path: at });
    }
  }
  return issues;
}
