// T030 (TDD): verifyPack enforces contracts/lesson-pack.md "Rules the device enforces", 1–3.
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { trustedKeysFrom, verifyPack } from '../src/pack-verify.ts';
import { buildPack, keyPair, lessonJson, sign, trusted } from './pack-helpers.ts';
import {
  automatedApproval,
  humanApproval,
  validCourseConfig,
  exerciseIds,
  validExercise,
  validItem,
  validLearningItem,
  validTip,
} from './fixtures.ts';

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
      config.outline.sections[0]!.units[0]!.lessons = ['l2'];
      const { manifest, sig, files } = buildPack(key, lessonJson(), config);
      expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('COURSE_CONFIG_INVALID');
    });

    it('accepts a section review node or jump-ahead pack placed on its section (T271)', () => {
      for (const kind of ['sectionReview', 'jumpAhead'] as const) {
        const config = validCourseConfig();
        const field = kind === 'sectionReview' ? 'reviewLessonId' : 'jumpAheadLessonId';
        Object.assign(config.outline.sections[0]!, { [field]: 'p1' });
        const base = lessonJson();
        const lesson = {
          ...base,
          lesson: {
            lessonId: 'p1',
            kind,
            sectionId: 's1',
            order: 1,
            exerciseIds: base.lesson.exerciseIds,
            presentCount: kind === 'sectionReview' ? 15 : 10,
          },
        };
        // 10 exercises cannot present 15: give the section review a 15-exercise pool.
        if (kind === 'sectionReview') {
          const more = lessonJson();
          lesson.lesson.exerciseIds = [
            ...base.lesson.exerciseIds,
            'ex-11',
            'ex-12',
            'ex-13',
            'ex-14',
            'ex-15',
          ];
          lesson.exercises = [
            ...base.exercises,
            ...(more.exercises as Record<string, unknown>[])
              .slice(0, 5)
              .map((e, i) => ({ ...e, exerciseId: `ex-${11 + i}` })),
          ];
        }
        type L = ReturnType<typeof lessonJson>;
        const ok = buildPack(key, lesson as unknown as L, config);
        expect(code(verifyPack(ok.manifest, ok.sig, ok.files, keys, none))).toBe('ok');
        // On another section, or not named by its section: refused.
        const wrong = { ...lesson, lesson: { ...lesson.lesson, sectionId: 's9' } };
        const bad = buildPack(key, wrong as unknown as L, config);
        expect(code(verifyPack(bad.manifest, bad.sig, bad.files, keys, none))).toBe(
          'COURSE_CONFIG_INVALID',
        );
      }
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
    it('rejects a manifest item without its policy (T172)', () => {
      const { manifest, files } = buildPack(key);
      const bad = { ...manifest, items: manifest.items.map(({ policy: _p, ...i }) => i) };
      const r = verifyPack(bad, sign(bad, key.secretKey), files, keys, none);
      expect(r.ok ? null : r.error).toEqual({
        code: 'APPROVAL_RECORD_MISSING',
        itemId: 'xx.word.one',
      });
    });

    it('rejects a lesson item whose approval policy differs from the manifest', () => {
      const { manifest, files } = buildPack(key);
      const bad = {
        ...manifest,
        items: manifest.items.map((i, n) =>
          n === 0 ? { ...i, policy: { ...i.policy, policyVersion: 9 } } : i,
        ),
      };
      const r = verifyPack(bad, sign(bad, key.secretKey), files, keys, none);
      expect(r.ok ? null : r.error).toEqual({
        code: 'APPROVAL_RECORD_MISMATCH',
        itemId: 'xx.word.one',
      });
    });

    it('accepts human and automated approvals alike', () => {
      for (const approval of [humanApproval(), automatedApproval()]) {
        const lesson = lessonJson();
        (lesson.items[0] as { approval: unknown }).approval = approval;
        const { manifest, sig, files } = buildPack(key, lesson);
        const r = verifyPack(manifest, sig, files, keys, none);
        expect(r.ok ? 'ok' : r.error).toBe('ok');
      }
    });

    it('rejects a signed manifest that lists an item that is not approved', () => {
      const { manifest, files } = buildPack(key);
      const bad = {
        ...manifest,
        items: manifest.items.map((i, n) => (n === 0 ? { ...i, status: 'in_review' } : i)),
      };
      const r = verifyPack(bad, sign(bad, key.secretKey), files, keys, none);
      expect(r.ok ? null : r.error).toEqual({ code: 'ITEM_NOT_APPROVED', itemId: 'xx.word.one' });
    });

    it('rejects a lesson item whose approval status is not approved, even if the manifest says so', () => {
      const lesson = lessonJson();
      const { approver: _a, policy: _p, approvedAt: _t, ...rest } = humanApproval();
      (lesson.items[0] as { approval: unknown }).approval = { ...rest, status: 'in_review' };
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
      // The same form as xx.word.one, so it reuses that clip (one clip per form, FR-082).
      lesson.items.push(validItem({ itemId: 'xx.gone', audioItemId: 'xx.word.one.clip' }));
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

  describe('rule 4: audio coverage (FR-082; T236)', () => {
    const targetPrompts = (clips: boolean, over: Record<string, unknown> = {}) =>
      lessonJson({
        clips,
        exercises: exerciseIds(10).map((id) =>
          validExercise({
            exerciseId: id,
            promptItemIds: ['xx.word.one'],
            dependsOnItemIds: ['xx.word.one'],
          }),
        ),
        items: [validItem(over)],
      });

    it('accepts a pack whose target-language prompts each have their clip', () => {
      const { manifest, sig, files } = buildPack(key, targetPrompts(true));
      expect(verifyPack(manifest, sig, files, keys, new Set()).ok).toBe(true);
    });

    it('rejects a target-language prompt with no clip (AUDIO_MISSING)', () => {
      const { manifest, sig, files } = buildPack(key, targetPrompts(false));
      expect(verifyPack(manifest, sig, files, keys, new Set())).toEqual({
        ok: false,
        error: { code: 'AUDIO_MISSING', itemId: 'xx.word.one' },
      });
    });

    it('rejects a clip that says different text (AUDIO_INVALID)', () => {
      const lesson = targetPrompts(true);
      const clip = (lesson.items as Record<string, unknown>[]).find((i) => i.kind === 'audio')!;
      clip.text = 'b\u1ECD\u0300'; // another tone is another word
      const { manifest, sig, files } = buildPack(key, lesson);
      expect(verifyPack(manifest, sig, files, keys, new Set())).toEqual({
        ok: false,
        error: { code: 'AUDIO_INVALID', itemId: 'xx.word.one' },
      });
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

describe('verifyPack: curriculum data in the pack (T197; amended 2026-11-29)', () => {
  const tipItems = [
    validItem({ itemId: 'en.tip.title', languageCode: 'en', text: 'tip title' }),
    validItem({ itemId: 'en.tip.body', languageCode: 'en', text: 'tip body' }),
    validItem({ itemId: 'xx.audio.one', languageCode: 'xx-test', text: 'audio caption' }),
  ];
  /** A lesson whose exercises practise li.one, carrying its learning item and the unit's Tip. */
  const curriculumLesson = (over: { learningItems?: unknown[]; tips?: unknown[] } = {}) => {
    const base = lessonJson();
    return lessonJson({
      exercises: (base.exercises as Record<string, unknown>[]).map((e, i) => ({
        ...e,
        practises: ['li.one'],
        introduces: i === 0 ? ['li.one'] : [],
        dependsOnItemIds: [...(e.dependsOnItemIds as string[]), 'en.one'],
      })),
      items: [
        ...(base.items as unknown[]),
        validItem({ itemId: 'en.one', languageCode: 'en', text: 'one' }),
        ...tipItems,
      ],
      learningItems: over.learningItems ?? [validLearningItem()],
      tips: over.tips ?? [validTip()],
    });
  };
  const configWithTip = () => {
    const c = validCourseConfig();
    c.outline.sections[0]!.units[0]!.tipIds = ['tip.one'];
    return c;
  };

  it("accepts a lesson that carries its learning items and its unit's Tips", () => {
    const { manifest, sig, files } = buildPack(key, curriculumLesson(), configWithTip());
    const r = verifyPack(manifest, sig, files, keys, none);
    expect(r.ok ? 'ok' : r.error).toBe('ok');
    if (r.ok) {
      expect(r.value.lesson.learningItems.map((l) => l.learningItemId)).toEqual(['li.one']);
      expect(r.value.lesson.tips.map((t) => t.tipId)).toEqual(['tip.one']);
      expect(r.value.courseConfig?.outline.sections[0]?.units[0]?.canDo.text).toBe(
        'test can-do one',
      );
    }
  });

  it('LESSON_INVALID when an exercise practises a learning item lesson.json lacks', () => {
    const { manifest, sig, files } = buildPack(
      key,
      curriculumLesson({ learningItems: [] }),
      configWithTip(),
    );
    const r = verifyPack(manifest, sig, files, keys, none);
    expect(r.ok ? null : r.error).toEqual({ code: 'LESSON_INVALID', path: 'lesson.json' });
  });

  it('LESSON_INVALID when the unit lists a Tip lesson.json lacks', () => {
    const { manifest, sig, files } = buildPack(
      key,
      curriculumLesson({ tips: [] }),
      configWithTip(),
    );
    expect(code(verifyPack(manifest, sig, files, keys, none))).toBe('LESSON_INVALID');
  });

  it('LESSON_INVALID when a learning item or Tip names an item lesson.json lacks', () => {
    const a = buildPack(
      key,
      curriculumLesson({ learningItems: [validLearningItem({ meaningItemId: 'en.missing' })] }),
      configWithTip(),
    );
    expect(code(verifyPack(a.manifest, a.sig, a.files, keys, none))).toBe('LESSON_INVALID');
    const b = buildPack(
      key,
      curriculumLesson({ tips: [validTip({ titleItemId: 'en.missing' })] }),
      configWithTip(),
    );
    expect(code(verifyPack(b.manifest, b.sig, b.files, keys, none))).toBe('LESSON_INVALID');
  });

  it('COURSE_CONFIG_INVALID when an outline can-do item is not in the manifest', () => {
    const { manifest, sig: _s, files } = buildPack(key, curriculumLesson(), configWithTip());
    const m = structuredClone(manifest);
    m.items = m.items.filter((i) => i.itemId !== 'en.cando.u1');
    const r = verifyPack(m, sign(m, key.secretKey), files, keys, none);
    expect(r.ok ? null : r.error).toEqual({
      code: 'COURSE_CONFIG_INVALID',
      path: 'course-config.json',
    });
  });

  it('COURSE_CONFIG_INVALID when the can-do version differs from the manifest', () => {
    const { manifest, files } = buildPack(key, curriculumLesson(), configWithTip());
    const m = structuredClone(manifest);
    m.items = m.items.map((i) => (i.itemId === 'en.cando.u1' ? { ...i, version: 2 } : i));
    expect(code(verifyPack(m, sign(m, key.secretKey), files, keys, none))).toBe(
      'COURSE_CONFIG_INVALID',
    );
  });

  it('marks exercises that introduce an item whose meaning is withdrawn (FR-013)', () => {
    const { manifest, sig, files } = buildPack(key, curriculumLesson(), configWithTip());
    const r = verifyPack(manifest, sig, files, keys, new Set(['en.one']));
    expect(r.ok && r.value.withdrawnExerciseIds).toHaveLength(10);
  });
});
