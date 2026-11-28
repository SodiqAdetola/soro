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
  packLessonSchema,
  packManifestSchema,
  type CourseConfig,
  type PackLesson,
  type PackManifest,
} from './pack.ts';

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
  | 'ITEM_NOT_IN_MANIFEST';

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

/** Files the manifest describes but does not list. */
const MANIFEST_FILES = new Set(['manifest.json', 'manifest.sig']);

/** Keys the app and `content verify` trust: every key that is not revoked. */
export function trustedKeysFrom(releaseKeys: ReleaseKeys): TrustedKey[] {
  return releaseKeys.keys
    .filter((k) => k.status !== 'revoked')
    .map(({ keyId, publicKey }) => ({ keyId, publicKey }));
}

const fail = (error: PackError): VerifyResult => ({ ok: false, error });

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
  if (!lessonParsed.success) return fail({ code: 'LESSON_INVALID', path: 'lesson.json' });
  const lesson = lessonParsed.data;

  let courseConfig: CourseConfig | undefined;
  const configBytes = files.get('course-config.json');
  if (configBytes) {
    const c = courseConfigSchema.safeParse(parseJson(configBytes));
    // The target profile must be exactly the one the signed manifest names, and the outline must
    // place this pack's lesson in its unit.
    if (
      !c.success ||
      c.data.language.profile.languageCode !== manifest.profile.languageCode ||
      c.data.language.profile.version !== manifest.profile.version ||
      !c.data.outline.units.some(
        (u) => u.unitId === lesson.lesson.unitId && u.lessons.includes(lesson.lesson.lessonId),
      )
    ) {
      return fail({ code: 'COURSE_CONFIG_INVALID', path: 'course-config.json' });
    }
    courseConfig = c.data;
  }

  // Rule 3: every item is approved, not withdrawn, and listed in the signed manifest.
  const manifestItems = new Map(manifest.items.map((i) => [i.itemId, i.version]));
  for (const item of lesson.items) {
    if (item.review.status !== 'approved' || item.withdrawn) {
      return fail({ code: 'ITEM_NOT_APPROVED', itemId: item.itemId });
    }
    if (manifestItems.get(item.itemId) !== item.version) {
      return fail({ code: 'ITEM_NOT_IN_MANIFEST', itemId: item.itemId });
    }
  }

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

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}
