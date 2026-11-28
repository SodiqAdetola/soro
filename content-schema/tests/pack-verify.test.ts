// T030 (TDD): verifyPack enforces contracts/lesson-pack.md "Rules the device enforces", 1–3.
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { trustedKeysFrom, verifyPack } from '../src/pack-verify.ts';
import { buildPack, keyPair, lessonJson, sign, trusted } from './pack-helpers.ts';
import { validCourseConfig, validExercise, validItem } from './fixtures.ts';

const key = keyPair('rel-test-01');
const other = keyPair('rel-test-02');
const keys = [trusted(key), trusted(other)];
const none = new Set<string>();

const code = (r: ReturnType<typeof verifyPack>) => (r.ok ? 'ok' : r.error.code);

describe('verifyPack', () => {
  it('accepts a valid pack and returns its lesson and course config', () => {
    const { manifest, sig, files } = buildPack(key);
    const r = verifyPack(manifest, sig, files, keys, none);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.manifest.packId).toBe('xx-from-en.u1.l1');
      expect(r.value.lesson.exercises).toHaveLength(10);
      expect(r.value.courseConfig?.language.speech.source).toBe('none');
      expect(r.value.courseConfig?.language.profile.languageCode).toBe('xx-test');
      expect(r.value.courseConfig?.baseLanguage.profile.languageCode).toBe('en');
      expect(r.value.withdrawnExerciseIds).toEqual([]);
    }
  });

  it('accepts a pack signed by any trusted key (rotation)', () => {
    const { manifest, sig, files } = buildPack(other);
    expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('ok');
  });

  describe('rule 1: signature', () => {
    it('rejects a bad signature', () => {
      const { manifest, sig, files } = buildPack(key);
      const flipped = (sig[0] === '0' ? '1' : '0') + sig.slice(1);
      expect(code(verifyPack(manifest, flipped, files, keys, none))).toBe('SIGNATURE_INVALID');
    });

    it('rejects a malformed signature', () => {
      const { manifest, files } = buildPack(key);
      for (const bad of ['', 'zz', 'ab'.repeat(32)]) {
        expect(code(verifyPack(manifest, bad, files, keys, none))).toBe('SIGNATURE_INVALID');
      }
    });

    it('rejects a manifest changed after signing', () => {
      const { manifest, sig, files } = buildPack(key);
      expect(code(verifyPack({ ...manifest, packVersion: 2 }, sig, files, keys, none))).toBe(
        'SIGNATURE_INVALID',
      );
    });

    it('rejects a signature made by a different key under a trusted key ID', () => {
      const impostor = keyPair('rel-test-01');
      const { manifest, sig, files } = buildPack(impostor);
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('SIGNATURE_INVALID');
    });

    it('rejects an unknown key', () => {
      const { manifest, sig, files } = buildPack(keyPair('rel-unknown'));
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('UNKNOWN_KEY');
    });

    it('trusts active and retired keys, never revoked ones', () => {
      const list = trustedKeysFrom({
        keys: [
          { keyId: 'a', publicKey: key.publicKey, status: 'active', addedAt: '2026-11-28' },
          { keyId: 'b', publicKey: other.publicKey, status: 'retired', addedAt: '2026-11-28' },
          { keyId: 'c', publicKey: other.publicKey, status: 'revoked', addedAt: '2026-11-28' },
        ],
      });
      expect(list.map((k) => k.keyId)).toEqual(['a', 'b']);
    });
  });

  describe('course-config.json (profiles carried in the signed pack, decided 2026-11-28)', () => {
    it('rejects a target profile that is not the one the manifest names', () => {
      const config = validCourseConfig();
      config.language.profile.version = '9.9.9';
      const { manifest, sig, files } = buildPack(key, lessonJson(), config);
      const r = verifyPack(manifest, sig, files, keys, none);
      expect(r.ok ? null : r.error).toEqual({
        code: 'COURSE_CONFIG_INVALID',
        path: 'course-config.json',
      });
    });

    it('rejects an outline that does not place the pack lesson in its unit', () => {
      const config = validCourseConfig();
      config.outline.units[0]!.lessons = ['l2'];
      const { manifest, sig, files } = buildPack(key, lessonJson(), config);
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('COURSE_CONFIG_INVALID');
    });

    it('rejects an invalid profile', () => {
      const config = validCourseConfig();
      (config.baseLanguage.profile as { segmentation: string }).segmentation = 'words';
      const { manifest, sig, files } = buildPack(key, lessonJson(), config);
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('COURSE_CONFIG_INVALID');
    });

    it('rejects the old shape without profiles', () => {
      const { manifest, sig, files } = buildPack(key, lessonJson(), {
        courseId: 'xx-from-en',
        speech: { 'xx-test': { source: 'none' } },
      });
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('COURSE_CONFIG_INVALID');
    });
  });

  describe('rule 2: hashes', () => {
    it('rejects a hash mismatch, naming the file', () => {
      const { manifest, sig, files } = buildPack(key);
      files.set('media/abc.webp', new Uint8Array([1, 2, 3, 5]));
      const r = verifyPack(manifest, sig, files, keys, none);
      expect(r.ok ? null : r.error).toEqual({ code: 'HASH_MISMATCH', path: 'media/abc.webp' });
    });

    it('rejects a size mismatch', () => {
      const { manifest, sig, files } = buildPack(key);
      files.set('media/abc.webp', new Uint8Array([1, 2, 3, 4, 0]));
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('SIZE_MISMATCH');
    });

    it('rejects a missing file', () => {
      const { manifest, sig, files } = buildPack(key);
      files.delete('lesson.json');
      const r = verifyPack(manifest, sig, files, keys, none);
      expect(r.ok ? null : r.error).toEqual({ code: 'FILE_MISSING', path: 'lesson.json' });
    });

    it('rejects a file the manifest does not list', () => {
      const { manifest, sig, files } = buildPack(key);
      files.set('media/extra.m4a', new Uint8Array([9]));
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('UNLISTED_FILE');
    });

    it('ignores manifest.json and manifest.sig in the file set', () => {
      const { manifest, sig, files } = buildPack(key);
      files.set('manifest.json', utf8ToBytes('{}'));
      files.set('manifest.sig', utf8ToBytes(sig));
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('ok');
    });
  });

  describe('rule 3: approval', () => {
    it('rejects a signed manifest that lists an item that is not approved', () => {
      const { manifest, files } = buildPack(key);
      const bad = {
        ...manifest,
        items: manifest.items.map((i, n) => (n === 0 ? { ...i, status: 'in_review' } : i)),
      };
      const r = verifyPack(bad, sign(bad, key.secretKey), files, keys, none);
      expect(r.ok ? null : r.error).toEqual({ code: 'ITEM_NOT_APPROVED', itemId: 'xx.word.one' });
    });

    it('rejects a lesson item whose review status is not approved, even if the manifest says so', () => {
      const lesson = lessonJson();
      (lesson.items[0] as { review: unknown }).review = {
        status: 'in_review',
        baseline: 'Standard Test',
      };
      const { manifest, sig, files } = buildPack(key, lesson);
      const r = verifyPack(manifest, sig, files, keys, none);
      expect(r.ok ? null : r.error).toEqual({ code: 'ITEM_NOT_APPROVED', itemId: 'xx.word.one' });
    });

    it('rejects a lesson item marked withdrawn', () => {
      const lesson = lessonJson();
      (lesson.items[0] as { withdrawn: boolean }).withdrawn = true;
      const { manifest, sig, files } = buildPack(key, lesson);
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('ITEM_NOT_APPROVED');
    });

    it('rejects a lesson item that the manifest does not list at the same version', () => {
      const { manifest, files } = buildPack(key);
      const bad = {
        ...manifest,
        items: manifest.items.map((i, n) => (n === 0 ? { ...i, version: 2 } : i)),
      };
      const r = verifyPack(bad, sign(bad, key.secretKey), files, keys, none);
      expect(r.ok ? null : r.error).toEqual({
        code: 'ITEM_NOT_IN_MANIFEST',
        itemId: 'xx.word.one',
      });
    });

    it('marks exercises that depend on a withdrawn item (FR-013), without rejecting the pack', () => {
      const lesson = lessonJson();
      lesson.exercises[3] = validExercise({
        exerciseId: 'ex-4',
        promptItemIds: ['en.p3', 'xx.gone'],
        dependsOnItemIds: ['en.p3', 'xx.gone', 'xx.word.one'],
      });
      lesson.items.push(validItem({ itemId: 'xx.gone' }));
      const { manifest, sig, files } = buildPack(key, lesson);
      const r = verifyPack(manifest, sig, files, keys, new Set(['xx.gone', 'not-in-pack']));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.value.withdrawnExerciseIds).toEqual(['ex-4']);
        expect(r.value.withdrawnItemIds).toEqual(['xx.gone']);
      }
    });

    it('withdrawing an item used by every exercise marks them all', () => {
      const { manifest, sig, files } = buildPack(key);
      const r = verifyPack(manifest, sig, files, keys, new Set(['xx.word.one']));
      expect(r.ok && r.value.withdrawnExerciseIds.length).toBe(10);
    });
  });

  describe('malformed input', () => {
    it('rejects a manifest that fails the schema', () => {
      const { sig, files } = buildPack(key);
      for (const bad of [null, 'x', {}, { packFormat: 2 }]) {
        expect(code(verifyPack(bad, sig, files, keys, none))).toBe('MANIFEST_INVALID');
      }
    });

    it('rejects lesson.json that is not valid JSON or fails the schema', () => {
      for (const content of ['{not json', JSON.stringify({ lesson: {} })]) {
        const { manifest, files } = buildPack(key);
        files.set('lesson.json', utf8ToBytes(content));
        const resigned = refreshFile(manifest, 'lesson.json', files.get('lesson.json')!);
        expect(code(verifyPack(resigned, sign(resigned, key.secretKey), files, keys, none))).toBe(
          'LESSON_INVALID',
        );
      }
    });
  });
});

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

function refreshFile<
  M extends { files: { path: string; sha256: string; bytes: number }[]; totalBytes: number },
>(m: M, path: string, bytes: Uint8Array): M {
  const files = m.files.map((f) =>
    f.path === path ? { path, sha256: bytesToHex(sha256(bytes)), bytes: bytes.length } : f,
  );
  return { ...m, files, totalBytes: files.reduce((n, f) => n + f.bytes, 0) };
}
