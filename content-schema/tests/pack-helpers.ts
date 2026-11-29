// Builds signed packs in memory for verifyPack tests. Keys are generated per test run.
import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { canonicalJson } from '../src/canonical-json.ts';
import { validCourseConfig, validExercise, validItem, exerciseIds } from './fixtures.ts';

ed.hashes.sha512 = sha512;

export function keyPair(keyId: string) {
  const secretKey = ed.utils.randomSecretKey();
  return { keyId, secretKey, publicKey: bytesToHex(ed.getPublicKey(secretKey)) };
}

export const trusted = (k: { keyId: string; publicKey: string }) => ({
  keyId: k.keyId,
  publicKey: k.publicKey,
});

export function lessonJson(
  overrides: {
    items?: unknown[];
    exercises?: unknown[];
    learningItems?: unknown[];
    tips?: unknown[];
  } = {},
) {
  const ids = exerciseIds(10);
  const exercises =
    overrides.exercises ??
    ids.map((id, i) =>
      validExercise({
        exerciseId: id,
        promptItemIds: [`en.p${i}`],
        dependsOnItemIds: [`en.p${i}`, 'xx.word.one'],
      }),
    );
  const items = overrides.items ?? [
    validItem(),
    ...ids.map((_, i) =>
      validItem({ itemId: `en.p${i}`, languageCode: 'en', text: `prompt ${i}` }),
    ),
  ];
  return {
    lesson: { lessonId: 'l1', unitId: 'u1', order: 1, exerciseIds: ids },
    exercises,
    items,
    learningItems: overrides.learningItems ?? [],
    tips: overrides.tips ?? [],
  };
}

type Item = {
  itemId: string;
  version: number;
  provenance: { origin: string };
  approval: { policy?: { policyId: string; policyVersion: number } };
};
type OutlineUnit = { canDo?: { itemId: string; version: number } };

/** The outline's can-do items, which the manifest lists so the signature covers them. */
function canDoItems(courseConfig: unknown) {
  const sections =
    (courseConfig as { outline?: { sections?: { units?: OutlineUnit[] }[] } })?.outline?.sections ??
    [];
  return sections
    .flatMap((s) => s.units ?? [])
    .flatMap((u) => (u.canDo ? [u.canDo] : []))
    .map((c) => ({
      itemId: c.itemId,
      version: c.version,
      status: 'approved',
      origin: 'humanAuthored',
      policy: { policyId: 'en.approval', policyVersion: 1 },
    }));
}

/** Builds the files, manifest and signature of a valid pack. */
export function buildPack(
  key: { keyId: string; secretKey: Uint8Array },
  lesson = lessonJson(),
  courseConfig: unknown = validCourseConfig(),
) {
  const files = new Map<string, Uint8Array>([
    ['lesson.json', utf8ToBytes(JSON.stringify(lesson))],
    ['course-config.json', utf8ToBytes(JSON.stringify(courseConfig))],
    ['media/abc.webp', new Uint8Array([1, 2, 3, 4])],
  ]);
  const entries = [...files].map(([path, bytes]) => ({
    path,
    sha256: bytesToHex(sha256(bytes)),
    bytes: bytes.length,
  }));
  const manifest = {
    packFormat: 1,
    packId: 'xx-from-en.u1.l1',
    packVersion: 1,
    courseId: 'xx-from-en',
    lessonId: 'l1',
    profile: { languageCode: 'xx-test', version: '1.0.0' },
    builtAt: '2026-11-28T12:00:00Z',
    releaseKeyId: key.keyId,
    totalBytes: entries.reduce((n, e) => n + e.bytes, 0),
    files: entries,
    items: [
      ...(lesson.items as Item[]).map((i) => ({
        itemId: i.itemId,
        version: i.version,
        status: 'approved',
        origin: i.provenance.origin,
        // A test that strips the record still gets a well-formed manifest entry.
        policy: {
          policyId: i.approval.policy?.policyId ?? 'xx-test.approval',
          policyVersion: i.approval.policy?.policyVersion ?? 1,
        },
      })),
      ...canDoItems(courseConfig),
    ],
  };
  return { manifest, sig: sign(manifest, key.secretKey), files };
}

export const sign = (manifest: unknown, secretKey: Uint8Array) =>
  bytesToHex(ed.sign(utf8ToBytes(canonicalJson(manifest)), secretKey));
