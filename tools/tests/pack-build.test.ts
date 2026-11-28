// T032 (TDD): every build-time rule in contracts/lesson-pack.md "Build-time rules".
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSecretKey, publicKeyFor, verifyPack } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { buildPacks, type BuildOptions } from '../src/commands/pack-build.ts';
import { readPackDir } from '../src/lib/pack-files.ts';
import {
  addImage,
  defaultCourse,
  exercise,
  writeCourse,
  type CourseFiles,
} from './helpers/course.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const secretKey = generateSecretKey();
const key = { keyId: 'dev-test', secretKey };

function opts(courseDir: string, over: Partial<BuildOptions> = {}): BuildOptions {
  return {
    courseDir,
    outDir: mkdtempSync(path.join(tmpdir(), 'soro-packs-')),
    env: 'dev',
    signingKey: key,
    profilesDir: path.join(repoRoot, 'content/profiles'),
    routing: { speech: { yo: { source: 'none' } } },
    fixturesRoot: path.join(repoRoot, 'content/fixtures'),
    now: () => new Date('2026-11-28T12:00:00Z'),
    ...over,
  };
}

async function build(
  change: (c: CourseFiles) => void = () => {},
  over: Partial<BuildOptions> = {},
) {
  const c = defaultCourse();
  change(c);
  const o = opts(writeCourse(c), over);
  return { result: await buildPacks(o), outDir: o.outDir, courseDir: o.courseDir };
}

const readProfile = (code: string): unknown =>
  JSON.parse(readFileSync(path.join(repoRoot, 'content/profiles', `${code}.json`), 'utf8'));

const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

describe('soro pack build', () => {
  it('builds a signed pack that verifyPack accepts', async () => {
    const { result, outDir } = await build((c) => {
      addImage(c, 'yo.pic1');
      c.exercises[0] = exercise('ex1', {
        type: 'matchPicture',
        optionItemIds: ['yo.pic1'],
        accepted: [{ text: 'test word one', itemId: 'yo.pic1' }],
        dependsOnItemIds: ['yo.w1', 'yo.pic1'],
      });
    });
    expect(result.errors).toEqual([]);
    expect(result.packs).toHaveLength(1);
    const pack = result.packs[0]!;
    expect(pack.packId).toBe('yo-from-en-test.u1.l1');
    expect(pack.packVersion).toBe(1);
    expect(path.basename(pack.dir)).toBe('yo-from-en-test.u1.l1@1');

    const files = readPackDir(pack.dir);
    expect([...files.keys()].sort()).toEqual(
      expect.arrayContaining([
        'course-config.json',
        'lesson.json',
        'manifest.json',
        'manifest.sig',
      ]),
    );
    expect([...files.keys()].some((p) => /^media\/[0-9a-f]{64}\.webp$/.test(p))).toBe(true);

    const manifest = JSON.parse(new TextDecoder().decode(files.get('manifest.json')!));
    const sig = new TextDecoder().decode(files.get('manifest.sig')!);
    const verified = verifyPack(
      manifest,
      sig,
      files,
      [{ keyId: 'dev-test', publicKey: publicKeyFor(secretKey) }],
      new Set(),
    );
    expect(verified.ok ? 'ok' : verified.error).toBe('ok');
    if (verified.ok) {
      expect(verified.value.manifest.profile).toEqual({ languageCode: 'yo', version: '1.0.0' });
      // The profiles travel in the signed pack (decided 2026-11-28; contracts/lesson-pack.md).
      expect(verified.value.courseConfig).toEqual({
        courseId: 'yo-from-en-test',
        language: { profile: readProfile('yo'), speech: { source: 'none' } },
        baseLanguage: { profile: readProfile('en') },
        // The whole course outline, so the course screen works offline (T059).
        outline: { courseVersion: expect.any(String), units: expect.any(Array) },
      });
      expect(verified.value.courseConfig?.outline.units[0]).toMatchObject({
        unitId: 'u1',
        lessons: ['l1'],
      });
      // Only items the lesson uses are packed.
      expect(verified.value.lesson.items.map((i) => i.itemId).sort()).toEqual([
        'en.w1',
        'en.w2',
        'yo.pic1',
        'yo.w1',
      ]);
    }
    expect(readdirSync(outDir)).toEqual(['yo-from-en-test.u1.l1@1']);
  });

  it.each([
    ['in_review', 'ITEM_NOT_APPROVED'],
    ['drafted', 'ITEM_NOT_APPROVED'],
    ['changes_requested', 'ITEM_NOT_APPROVED'],
  ])('fails on an item with status %s', async (status) => {
    const { result } = await build((c) => {
      c.items[0]!.review = { status, baseline: 'Standard Yoruba' };
    });
    expect(codes(result.errors)).toContain('ITEM_NOT_APPROVED');
    expect(result.errors.find((e) => e.code === 'ITEM_NOT_APPROVED')?.itemId).toBe('yo.w1');
  });

  it('fails on a withdrawn item', async () => {
    const { result } = await build((c) => {
      c.items[0]!.withdrawn = true;
    });
    expect(codes(result.errors)).toContain('ITEM_WITHDRAWN');
  });

  it('ignores problems in items the pack does not use', async () => {
    const { result } = await build((c) => {
      c.items[3]!.review = { status: 'drafted', baseline: 'Standard Yoruba' };
    });
    expect(result.errors).toEqual([]);
  });

  it('fails on text that is not NFC', async () => {
    const { result } = await build((c) => {
      c.items[0]!.text = 'ba\u0300s\u0323o\u0323\u0301';
    });
    expect(codes(result.errors)).toContain('TEXT_NOT_NFC');
  });

  it('fails on accepted-answer text that is not NFC', async () => {
    const { result } = await build((c) => {
      c.exercises[1]!.accepted = [{ text: 'bo\u0323', itemId: 'en.w1' }];
    });
    expect(codes(result.errors)).toContain('TEXT_NOT_NFC');
  });

  it.each([9, 16])('fails on a lesson with %i exercises', async (n) => {
    const { result } = await build((c) => {
      const ids = Array.from({ length: n }, (_, i) => `ex${i + 1}`);
      c.lessons[0]!.exerciseIds = ids;
      c.exercises = ids.map((id) => exercise(id));
    });
    expect(codes(result.errors)).toContain('EXERCISE_COUNT');
  });

  it('fails on a listening exercise without an accessible alternative', async () => {
    const { result } = await build((c) => {
      c.exercises[2] = exercise('ex3', { type: 'chooseWhatYouHear', modality: 'listening' });
    });
    expect(codes(result.errors)).toContain('NO_ACCESSIBLE_ALTERNATIVE');
  });

  it('fails on a pack over 3 MB, and warns above 2.5 MB', async () => {
    const big = await build((c) => {
      addImage(c, 'yo.big', new Uint8Array(3 * 1024 * 1024 + 1));
      c.exercises[0]!.optionItemIds = ['en.w1', 'en.w2', 'yo.big'];
      c.exercises[0]!.dependsOnItemIds = ['yo.w1', 'en.w1', 'en.w2', 'yo.big'];
    });
    expect(codes(big.result.errors)).toContain('PACK_TOO_LARGE');

    const large = await build((c) => {
      addImage(c, 'yo.large', new Uint8Array(2.6 * 1024 * 1024));
      c.exercises[0]!.optionItemIds = ['en.w1', 'en.w2', 'yo.large'];
      c.exercises[0]!.dependsOnItemIds = ['yo.w1', 'en.w1', 'en.w2', 'yo.large'];
    });
    expect(large.result.errors).toEqual([]);
    expect(codes(large.result.warnings)).toContain('PACK_LARGE');
  });

  it('fails on an item with no provenance', async () => {
    const { result } = await build((c) => {
      delete c.items[1]!.provenance;
    });
    expect(codes(result.errors)).toContain('NO_PROVENANCE');
  });

  describe('audio-dependent speaking exercises (FR-032)', () => {
    const speaking = (type: string, over = {}) =>
      exercise('ex4', {
        type,
        modality: 'speaking',
        optionItemIds: [],
        accepted: [{ text: 'b\u00E0\u1E63\u1ECD\u0301', itemId: 'yo.w1' }],
        dependsOnItemIds: ['yo.w1'],
        ...over,
      });

    it.each(['listenRepeat', 'dialogueRespond'])('%s without a replacement fails', async (type) => {
      const { result } = await build((c) => {
        c.exercises[3] = speaking(type);
      });
      expect(codes(result.errors)).toContain('NO_REPLACEMENT');
    });

    it.each([
      ['typeWhatYouHear', 'listening'],
      ['dialogueRespond', 'speaking'],
    ])('a replacement of type %s (depends on audio) fails', async (type, modality) => {
      const { result } = await build((c) => {
        c.exercises[3] = speaking('listenRepeat', { replacementExerciseId: 'alt1' });
        c.exercises.push(
          exercise('alt1', {
            type,
            modality,
            accessibleAlternative: { kind: 'skip' },
            replacementExerciseId: type === 'dialogueRespond' ? 'ex1' : undefined,
          }),
        );
      });
      expect(codes(result.errors)).toContain('REPLACEMENT_NEEDS_AUDIO');
    });

    it('a replacement that does not exist fails', async () => {
      const { result } = await build((c) => {
        c.exercises[3] = speaking('listenRepeat', { replacementExerciseId: 'missing' });
      });
      expect(codes(result.errors)).toContain('REPLACEMENT_NOT_FOUND');
    });

    it('a non-audio replacement passes and is packed with the lesson', async () => {
      const { result } = await build((c) => {
        c.exercises[3] = speaking('listenRepeat', { replacementExerciseId: 'alt1' });
        c.exercises.push(speaking('readAloud', { exerciseId: 'alt1' }));
      });
      expect(result.errors).toEqual([]);
      const lesson = JSON.parse(
        readFileSync(path.join(result.packs[0]!.dir, 'lesson.json'), 'utf8'),
      );
      expect(lesson.exercises.map((e: { exerciseId: string }) => e.exerciseId)).toContain('alt1');
    });
  });

  describe('stage mix (FR-004)', () => {
    const typed = (id: string) =>
      exercise(id, {
        type: 'typeTranslation',
        direction: 'baseToTarget',
        promptItemIds: ['en.w1'],
        optionItemIds: [],
        accepted: [{ text: 'b\u00E0\u1E63\u1ECD\u0301', itemId: 'yo.w1' }],
        dependsOnItemIds: ['en.w1', 'yo.w1'],
      });

    it('warns, without failing, when a recognition unit is mostly production', async () => {
      const { result } = await build((c) => {
        c.exercises = c.exercises.map((e, i) => (i < 8 ? typed(e.exerciseId) : e));
      });
      expect(result.errors).toEqual([]);
      expect(result.packs).toHaveLength(1);
      expect(codes(result.warnings)).toContain('STAGE_MIX');
    });

    it('warns when a production unit is mostly recognition', async () => {
      const { result } = await build((c) => {
        c.course.units[0].stage = 'production';
      });
      expect(codes(result.warnings)).toContain('STAGE_MIX');
    });

    it('does not warn for a mixed unit or a matching mix', async () => {
      const mixed = await build((c) => {
        c.course.units[0].stage = 'mixed';
      });
      expect(codes(mixed.result.warnings)).not.toContain('STAGE_MIX');
      const ok = await build();
      expect(codes(ok.result.warnings)).not.toContain('STAGE_MIX');
    });
  });

  describe('profiles (carried in course-config.json)', () => {
    const profilesWithout = (code: string) => {
      const dir = mkdtempSync(path.join(tmpdir(), 'soro-profiles-'));
      for (const f of readdirSync(path.join(repoRoot, 'content/profiles'))) {
        if (f.endsWith('.json') && f !== `${code}.json`) {
          writeFileSync(
            path.join(dir, f),
            readFileSync(path.join(repoRoot, 'content/profiles', f)),
          );
        }
      }
      return dir;
    };

    it('fails when the base language has no valid profile', async () => {
      const { result } = await build(() => {}, { profilesDir: profilesWithout('en') });
      expect(result.errors).toContainEqual(
        expect.objectContaining({
          code: 'PROFILE_INVALID',
          message: expect.stringContaining('en'),
        }),
      );
    });

    it('fails when the target language has no valid profile', async () => {
      const { result } = await build(() => {}, { profilesDir: profilesWithout('yo') });
      expect(codes(result.errors)).toContain('PROFILE_INVALID');
    });
  });

  describe('references', () => {
    it('fails when an exercise refers to a missing item', async () => {
      const { result } = await build((c) => {
        c.exercises[0]!.promptItemIds = ['yo.nope'];
        c.exercises[0]!.dependsOnItemIds = ['yo.nope', 'en.w1', 'en.w2'];
      });
      expect(codes(result.errors)).toContain('ITEM_NOT_FOUND');
    });

    it('fails when a lesson refers to a missing exercise', async () => {
      const { result } = await build((c) => {
        c.exercises.pop();
      });
      expect(codes(result.errors)).toContain('EXERCISE_NOT_FOUND');
    });

    it('fails when a media file does not match its item hash', async () => {
      const { result } = await build((c) => {
        addImage(c, 'yo.pic1');
        c.media['media/yo.pic1.webp'] = new Uint8Array([0, 1, 2]);
        c.exercises[0]!.optionItemIds = ['en.w1', 'en.w2', 'yo.pic1'];
        c.exercises[0]!.dependsOnItemIds = ['yo.w1', 'en.w1', 'en.w2', 'yo.pic1'];
      });
      expect(codes(result.errors)).toContain('MEDIA_HASH_MISMATCH');
    });
  });

  it('writes nothing when the build fails', async () => {
    const { result, outDir } = await build((c) => {
      c.items[0]!.withdrawn = true;
    });
    expect(result.ok).toBe(false);
    expect(result.packs).toEqual([]);
    expect(readdirSync(outDir)).toEqual([]);
  });

  describe('--env prod', () => {
    const releaseKeys = (status: 'active' | 'retired' | 'revoked') => ({
      keys: [
        { keyId: 'dev-test', publicKey: publicKeyFor(secretKey), status, addedAt: '2026-11-28' },
      ],
    });

    it('refuses anything under content/fixtures/', async () => {
      const result = await buildPacks(
        opts(path.join(repoRoot, 'content/fixtures/yo-from-en-dev'), {
          env: 'prod',
          releaseKeys: releaseKeys('active'),
        }),
      );
      expect(codes(result.errors)).toEqual(['FIXTURE_IN_PROD']);
    });

    it('refuses items approved by the fixture reviewer', async () => {
      const { result } = await build(
        (c) => {
          c.items[0]!.review = { ...c.items[0]!.review, reviewerId: 'fixture-reviewer' };
        },
        { env: 'prod', releaseKeys: releaseKeys('active') },
      );
      expect(codes(result.errors)).toContain('FIXTURE_IN_PROD');
    });

    it.each(['retired', 'revoked'] as const)('refuses a signing key that is %s', async (status) => {
      const { result } = await build(() => {}, { env: 'prod', releaseKeys: releaseKeys(status) });
      expect(codes(result.errors)).toContain('SIGNING_KEY_NOT_ACTIVE');
    });

    it('refuses a key whose public key does not match the trusted list', async () => {
      const { result } = await build(() => {}, {
        env: 'prod',
        releaseKeys: {
          keys: [
            {
              keyId: 'dev-test',
              publicKey: publicKeyFor(generateSecretKey()),
              status: 'active' as const,
              addedAt: '2026-11-28',
            },
          ],
        },
      });
      expect(codes(result.errors)).toContain('SIGNING_KEY_NOT_ACTIVE');
    });

    it('builds with an active release key', async () => {
      const { result } = await build(() => {}, { env: 'prod', releaseKeys: releaseKeys('active') });
      expect(result.errors).toEqual([]);
    });
  });

  describe('pack versions', () => {
    it('keeps the version for unchanged content and bumps it when content changes', async () => {
      const c = defaultCourse();
      const dir = writeCourse(c);
      const first = await buildPacks(opts(dir));
      const again = await buildPacks(opts(dir, { now: () => new Date('2026-12-01T00:00:00Z') }));
      expect([first.packs[0]!.packVersion, again.packs[0]!.packVersion]).toEqual([1, 1]);

      const items = JSON.parse(readFileSync(path.join(dir, 'items.json'), 'utf8'));
      items[1].text = 'test word one, corrected';
      items[1].version = 2;
      writeFileSync(path.join(dir, 'items.json'), JSON.stringify(items));
      const bumped = await buildPacks(opts(dir));
      expect(bumped.packs[0]!.packVersion).toBe(2);
      expect(existsSync(path.join(dir, 'pack-versions.json'))).toBe(true);
    });
  });
});
