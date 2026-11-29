// verifyPack (content-schema, T031) runs on the device, so it must work in Hermes too: BigInt-based
// Ed25519, SHA-256, TextEncoder/TextDecoder and zod. This signs and verifies a minimal pack.
import { describe, expect, it } from 'vitest';
import { publicKeyFor, signManifest, verifyPack } from '@soro/content-schema';

// A throwaway signing seed generated at run time. The Hermes CLI has no `crypto`, so this uses
// Math.random: fine for a test that only checks sign-then-verify, never for a real key.
const seed = Array.from({ length: 32 }, () =>
  Math.floor(Math.random() * 256)
    .toString(16)
    .padStart(2, '0'),
).join('');
const enc = (s: string) => new TextEncoder().encode(s);

const item = (itemId: string, text: string) => ({
  itemId,
  version: 1,
  languageCode: 'zz-synthetic',
  kind: 'text',
  text,
  provenance: {
    origin: 'humanAuthored',
    author: 'fixture-author',
    createdAt: '2026-11-28T12:00:00Z',
  },
  approval: {
    status: 'approved',
    baseline: 'x',
    validation: {
      runId: `run.${itemId}`,
      itemId,
      itemVersion: 1,
      at: '2026-11-28T12:00:00Z',
      score: 1,
      verdict: 'approve',
      checks: [{ checkId: 'nfc', adapter: 'core', adapterVersion: '1', verdict: 'pass', score: 1 }],
    },
    approver: { kind: 'human', reviewerId: 'fixture-reviewer' },
    policy: {
      policyId: 'zz-synthetic.approval',
      policyVersion: 1,
      contentType: 'text',
      mode: 'shadow',
    },
    approvedAt: '2026-11-28T12:00:00Z',
  },
  withdrawn: false,
});
const policy = { policyId: 'zz-synthetic.approval', policyVersion: 1 };
const ids = Array.from({ length: 10 }, (_, i) => `ex-${i}`);
const lesson = {
  lesson: { lessonId: 'l1', unitId: 'u1', order: 1, exerciseIds: ids },
  exercises: ids.map((exerciseId) => ({
    exerciseId,
    type: 'chooseTranslation',
    modality: 'readWrite',
    promptItemIds: ['en.p'],
    accepted: [{ text: '\u05D1\u05BC', itemId: 'zz.a' }],
    dependsOnItemIds: ['en.p', 'zz.a'],
  })),
  items: [item('zz.a', '\u05D1\u05BC'), { ...item('en.p', 'prompt'), languageCode: 'en' }],
  learningItems: [],
  tips: [],
};

describe('verifyPack in Hermes', () => {
  it('verifies a signed pack and rejects a tampered one', () => {
    const lessonBytes = enc(JSON.stringify(lesson));
    const files = new Map([['lesson.json', lessonBytes]]);
    const manifest = {
      packFormat: 1,
      packId: 'zz.l1',
      packVersion: 1,
      courseId: 'zz-from-en',
      lessonId: 'l1',
      profile: { languageCode: 'zz-synthetic', version: '1.0.0' },
      builtAt: '2026-11-28T12:00:00Z',
      releaseKeyId: 'rel-test',
      totalBytes: lessonBytes.length,
      files: [{ path: 'lesson.json', sha256: sha256Hex(lessonBytes), bytes: lessonBytes.length }],
      items: [
        { itemId: 'zz.a', version: 1, status: 'approved', origin: 'humanAuthored', policy },
        { itemId: 'en.p', version: 1, status: 'approved', origin: 'humanAuthored', policy },
      ],
    };
    const keys = [{ keyId: 'rel-test', publicKey: publicKeyFor(seed) }];
    const sig = signManifest(manifest, seed);
    const ok = verifyPack(manifest, sig, files, keys, new Set(['zz.a']));
    expect(ok.ok).toBe(true);
    expect(ok.ok && ok.value.withdrawnExerciseIds.length).toBe(10);
    const bad = verifyPack({ ...manifest, packVersion: 2 }, sig, files, keys, new Set());
    expect(bad.ok ? 'ok' : bad.error.code).toBe('SIGNATURE_INVALID');
  });
});

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
function sha256Hex(b: Uint8Array): string {
  return bytesToHex(sha256(b));
}
