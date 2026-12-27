// Offline pack verification (contracts/lesson-pack.md "Rules the device enforces", 1–3;
// constitution Principle IV; tasks T031).
//
// Pure JS (noble Ed25519 and SHA-256), so it runs unchanged in Hermes, Node and Deno. The device
// calls this before installing a pack and again before reading one; `soro content verify` calls it
// in CI.
import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { canonicalJson } from './canonical-json.ts';
import type { ReleaseKeys, TrustedKey } from './keys.ts';
import {
  courseConfigSchema,
  outlineFileSchema,
  packLessonSchema,
  packManifestSchema,
  type CourseConfig,
  type OutlineFile,
  type PackLesson,
  type PackManifest,
} from './pack.ts';
import { audioRequiredItemIds, checkAudioCoverage } from './audio-coverage.ts';
import { tipItemRefs } from './tip.ts';

ed.hashes.sha512 = sha512;

// Available in Hermes, Node and Deno, but not part of the ES2022 lib typings.
declare const TextDecoder: new () => { decode(bytes: Uint8Array): string };

export type PackErrorCode =
  | 'MANIFEST_INVALID'
  | 'UNKNOWN_KEY'
  | 'SIGNATURE_INVALID'
  | 'FILE_MISSING'
  | 'UNLISTED_FILE'
  | 'SIZE_MISMATCH'
  | 'HASH_MISMATCH'
  | 'LESSON_INVALID'
  | 'COURSE_CONFIG_INVALID'
  | 'ITEM_NOT_APPROVED'
  | 'ITEM_NOT_IN_MANIFEST'
  | 'APPROVAL_RECORD_MISSING'
  | 'APPROVAL_RECORD_MISMATCH'
  | 'AUDIO_MISSING'
  | 'AUDIO_INVALID'
  | 'AUDIO_DUPLICATE';

export type PackError = { code: PackErrorCode; path?: string; itemId?: string };

export type VerifiedPack = {
  manifest: PackManifest;
  lesson: PackLesson;
  courseConfig?: CourseConfig;
  /** Pack items that are in the device's withdrawn list; never presented (FR-013). */
  withdrawnItemIds: string[];
  /** Exercises that depend on a withdrawn item; the session skips them (FR-013). */
  withdrawnExerciseIds: string[];
};

export type VerifyResult = { ok: true; value: VerifiedPack } | { ok: false; error: PackError };

/** Every learning item the exercises practise is carried, and every item a learning item or Tip
 * references is in `items` (contracts/lesson-pack.md). */
function curriculumRefsComplete(lesson: PackLesson): boolean {
  const learningItems = new Set(lesson.learningItems.map((l) => l.learningItemId));
  const items = new Set(lesson.items.map((i) => i.itemId));
  return (
    lesson.exercises.every((e) => e.practises.every((id) => learningItems.has(id))) &&
    lesson.learningItems.every(
      (l) => items.has(l.meaningItemId) && l.formItemIds.every((id) => items.has(id)),
    ) &&
    lesson.tips.every((t) => tipItemRefs(t).every((id) => items.has(id)))
  );
}

/** Files the manifest describes but does not list. */
const MANIFEST_FILES = new Set(['manifest.json', 'manifest.sig']);

/** The lowercase hex SHA-256 of `bytes`, as manifests record it. Pure JS, so the pack manager
 * checks downloaded files with the same code `verifyPack` uses (T077). */
export const sha256Hex = (bytes: Uint8Array): string => bytesToHex(sha256(bytes));

/** Keys the app and `content verify` trust: every key that is not revoked. */
export function trustedKeysFrom(releaseKeys: ReleaseKeys): TrustedKey[] {
  return releaseKeys.keys
    .filter((k) => k.status !== 'revoked')
    .map(({ keyId, publicKey }) => ({ keyId, publicKey }));
}

const fail = (error: PackError): VerifyResult => ({ ok: false, error });

export type OutlineError = 'OUTLINE_INVALID' | 'UNKNOWN_KEY' | 'SIGNATURE_INVALID';

/** Verifies a standalone course outline file (T190) with the same keys and signature rule as a
 * pack manifest. Every outline can-do item must be listed in `items` at the same version. */
export function verifyOutlineFile(
  fileJson: unknown,
  signatureHex: string,
  trustedKeys: readonly TrustedKey[],
): { ok: true; value: OutlineFile } | { ok: false; error: OutlineError } {
  const parsed = outlineFileSchema.safeParse(fileJson);
  if (!parsed.success) return { ok: false, error: 'OUTLINE_INVALID' };
  const key = trustedKeys.find((k) => k.keyId === parsed.data.releaseKeyId);
  if (!key) return { ok: false, error: 'UNKNOWN_KEY' };
  if (!signatureValid(signatureHex.trim(), canonicalJson(fileJson), key.publicKey)) {
    return { ok: false, error: 'SIGNATURE_INVALID' };
  }
  const listed = new Map(parsed.data.items.map((i) => [i.itemId, i.version]));
  const canDoListed = parsed.data.outline.sections
    .flatMap((s) => s.units)
    .every((u) => listed.get(u.canDo.itemId) === u.canDo.version);
  if (!canDoListed) return { ok: false, error: 'OUTLINE_INVALID' };
  return { ok: true, value: parsed.data };
}

/**
 * Verifies a pack.
 *
 * @param manifestJson the parsed contents of `manifest.json`
 * @param signatureHex the contents of `manifest.sig` (hex Ed25519 signature)
 * @param files every file in the pack directory, by relative path
 * @param trustedKeys the public keys the caller trusts
 * @param withdrawnItemIds the device's `withdrawn_items`
 */
export function verifyPack(
  manifestJson: unknown,
  signatureHex: string,
  files: ReadonlyMap<string, Uint8Array>,
  trustedKeys: readonly TrustedKey[],
  withdrawnItemIds: ReadonlySet<string>,
): VerifyResult {
  // An unapproved item gets its own error code even before the schema check rejects it.
  const unapproved = findUnapprovedManifestItem(manifestJson);
  if (unapproved) return fail({ code: 'ITEM_NOT_APPROVED', itemId: unapproved });
  // Every item names the policy it was approved under (FR-064), whoever approved it.
  const unrecorded = findManifestItemWithoutPolicy(manifestJson);
  if (unrecorded) return fail({ code: 'APPROVAL_RECORD_MISSING', itemId: unrecorded });

  const parsed = packManifestSchema.safeParse(manifestJson);
  if (!parsed.success) return fail({ code: 'MANIFEST_INVALID' });
  const manifest = parsed.data;

  // Rule 1: the signature must verify against a trusted key.
  const key = trustedKeys.find((k) => k.keyId === manifest.releaseKeyId);
  if (!key) return fail({ code: 'UNKNOWN_KEY' });
  if (!signatureValid(signatureHex.trim(), canonicalJson(manifestJson), key.publicKey)) {
    return fail({ code: 'SIGNATURE_INVALID' });
  }

  // Rule 2: every listed file is present with the right size and hash; nothing else is present.
  const listed = new Set(manifest.files.map((f) => f.path));
  for (const path of files.keys()) {
    if (!listed.has(path) && !MANIFEST_FILES.has(path))
      return fail({ code: 'UNLISTED_FILE', path });
  }
  for (const f of manifest.files) {
    const bytes = files.get(f.path);
    if (!bytes) return fail({ code: 'FILE_MISSING', path: f.path });
    if (bytes.length !== f.bytes) return fail({ code: 'SIZE_MISMATCH', path: f.path });
    if (bytesToHex(sha256(bytes)) !== f.sha256)
      return fail({ code: 'HASH_MISMATCH', path: f.path });
  }

  const lessonParsed = packLessonSchema.safeParse(parseJson(files.get('lesson.json')!));
  if (!lessonParsed.success || !curriculumRefsComplete(lessonParsed.data)) {
    return fail({ code: 'LESSON_INVALID', path: 'lesson.json' });
  }
  const lesson = lessonParsed.data;

  let courseConfig: CourseConfig | undefined;
  const configBytes = files.get('course-config.json');
  if (configBytes) {
    const c = courseConfigSchema.safeParse(parseJson(configBytes));
    const invalid = { code: 'COURSE_CONFIG_INVALID', path: 'course-config.json' } as const;
    // The target profile must be exactly the one the signed manifest names, and the outline must
    // place this pack's lesson in its unit.
    // A core lesson or review node is in its unit's lessons; a section review node or jump-ahead
    // test is named by its section (T271).
    const { lessonId, unitId, sectionId, kind } = lesson.lesson;
    const unit = c.success
      ? c.data.outline.sections
          .flatMap((s) => s.units)
          .find((u) => u.unitId === unitId && u.lessons.includes(lessonId))
      : undefined;
    const section = c.success
      ? c.data.outline.sections.find(
          (s) =>
            s.sectionId === sectionId &&
            (kind === 'sectionReview' ? s.reviewLessonId : s.jumpAheadLessonId) === lessonId,
        )
      : undefined;
    if (
      !c.success ||
      c.data.language.profile.languageCode !== manifest.profile.languageCode ||
      c.data.language.profile.version !== manifest.profile.version ||
      !(unit ?? section)
    ) {
      return fail(invalid);
    }
    // Every unit's can-do text comes from an item the signed manifest lists at that version.
    const listed = new Map(manifest.items.map((i) => [i.itemId, i.version]));
    const canDos = c.data.outline.sections.flatMap((s) => s.units.map((u) => u.canDo));
    if (canDos.some((d) => listed.get(d.itemId) !== d.version)) return fail(invalid);
    // The lesson carries every Tip of its unit (FR-072).
    const tipIds = new Set(lesson.tips.map((t) => t.tipId));
    if (unit?.tipIds.some((id) => !tipIds.has(id))) {
      return fail({ code: 'LESSON_INVALID', path: 'lesson.json' });
    }
    courseConfig = c.data;
  }

  // Rule 3: every item is approved, not withdrawn, and listed in the signed manifest.
  // The approval record is checked for presence and agreement with the signed manifest here;
  // its validity under the policy history is checked at build time and by `content verify`.
  const manifestItems = new Map(manifest.items.map((i) => [i.itemId, i]));
  for (const item of lesson.items) {
    if (item.approval.status !== 'approved' || item.withdrawn) {
      return fail({ code: 'ITEM_NOT_APPROVED', itemId: item.itemId });
    }
    const listed = manifestItems.get(item.itemId);
    if (listed?.version !== item.version) {
      return fail({ code: 'ITEM_NOT_IN_MANIFEST', itemId: item.itemId });
    }
    const policy = item.approval.policy;
    if (!policy || !item.approval.approver) {
      return fail({ code: 'APPROVAL_RECORD_MISSING', itemId: item.itemId });
    }
    if (
      policy.policyId !== listed.policy.policyId ||
      policy.policyVersion !== listed.policy.policyVersion
    ) {
      return fail({ code: 'APPROVAL_RECORD_MISMATCH', itemId: item.itemId });
    }
  }

  // Rule 4 (FR-082): every form and target-language sentence shown has its one matching clip in
  // the pack, as the builder required. The target language is the one the manifest names.
  const byId = new Map(lesson.items.map((i) => [i.itemId, i]));
  const blockClips = new Map(
    lesson.tips.flatMap((t) =>
      t.blocks.flatMap((b) => (b.audioItemId ? [[b.itemId, b.audioItemId] as const] : [])),
    ),
  );
  const [audioIssue] = checkAudioCoverage(
    byId,
    audioRequiredItemIds(lesson, byId, manifest.profile.languageCode),
    blockClips,
  );
  if (audioIssue) return fail({ code: audioIssue.code, itemId: audioIssue.itemId });

  const packItemIds = new Set(lesson.items.map((i) => i.itemId));
  const withdrawn = [...withdrawnItemIds].filter((id) => packItemIds.has(id)).sort();
  const withdrawnSet = new Set(withdrawn);
  const withdrawnExerciseIds = lesson.exercises
    .filter((e) => e.dependsOnItemIds.some((id) => withdrawnSet.has(id)))
    .map((e) => e.exerciseId);

  return {
    ok: true,
    value: {
      manifest,
      lesson,
      ...(courseConfig ? { courseConfig } : {}),
      withdrawnItemIds: withdrawn,
      withdrawnExerciseIds,
    },
  };
}

function signatureValid(sigHex: string, message: string, publicKeyHex: string): boolean {
  if (!/^[0-9a-f]{128}$/.test(sigHex) || !/^[0-9a-f]{64}$/.test(publicKeyHex)) return false;
  try {
    return ed.verify(hexToBytes(sigHex), utf8ToBytes(message), hexToBytes(publicKeyHex), {
      zip215: false,
    });
  } catch {
    return false;
  }
}

function findUnapprovedManifestItem(json: unknown): string | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const items = (json as { items?: unknown }).items;
  if (!Array.isArray(items)) return undefined;
  for (const i of items) {
    if (i && typeof i === 'object' && (i as { status?: unknown }).status !== 'approved') {
      const id = (i as { itemId?: unknown }).itemId;
      return typeof id === 'string' ? id : '(unknown)';
    }
  }
  return undefined;
}

function findManifestItemWithoutPolicy(json: unknown): string | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const items = (json as { items?: unknown }).items;
  if (!Array.isArray(items)) return undefined;
  for (const i of items) {
    if (i && typeof i === 'object' && (i as { policy?: unknown }).policy === undefined) {
      const id = (i as { itemId?: unknown }).itemId;
      return typeof id === 'string' ? id : '(unknown)';
    }
  }
  return undefined;
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}
