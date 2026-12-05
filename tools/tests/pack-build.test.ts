// T032 (TDD): every build-time rule in contracts/lesson-pack.md "Build-time rules".
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateSecretKey,
  publicKeyFor,
  verifyOutlineFile,
  verifyPack,
} from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { buildPacks, type BuildOptions } from '../src/commands/pack-build.ts';
import { readPackDir } from '../src/lib/pack-files.ts';
import {
  addClip,
  addImage,
  addRecyclingUnit,
  addTip,
  defaultCourse,
  textItem,
  exercise,
  poolIds,
  writeCourse,
  type CourseFiles,
} from './helpers/course.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIXTURE_SPINE = path.join(repoRoot, 'content/fixtures/spine/spine.json');
const secretKey = generateSecretKey();
const key = { keyId: 'dev-test', secretKey };

function opts(courseDir: string, over: Partial<BuildOptions> = {}): BuildOptions {
  return {
    courseDir,
    outDir: mkdtempSync(path.join(tmpdir(), 'soro-packs-')),
    env: 'dev',
    signingKey: key,
    contentRoot: path.join(repoRoot, 'content'),
    fixturesRoot: path.join(repoRoot, 'content/fixtures'),
    spineFile: FIXTURE_SPINE,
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
  JSON.parse(readFileSync(path.join(repoRoot, 'content/languages', code, 'profile.json'), 'utf8'));

const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

describe('soro pack build', () => {
  it('writes the signed course outline next to the packs (T190)', async () => {
    const { result, outDir } = await build();
    expect(result.ok).toBe(true);
    const dirs = readdirSync(path.join(outDir, 'outlines'));
    expect(dirs).toHaveLength(1);
    const dir = path.join(outDir, 'outlines', dirs[0]!);
    const file = JSON.parse(readFileSync(path.join(dir, 'outline.json'), 'utf8'));
    const sig = readFileSync(path.join(dir, 'outline.sig'), 'utf8');
    const r = verifyOutlineFile(file, sig, [
      { keyId: key.keyId, publicKey: publicKeyFor(secretKey) },
    ]);
    expect(r.ok).toBe(true);
    expect(dirs[0]).toBe(`${file.courseId}@${file.outline.courseVersion}`);
    // The same outline the packs carry in course-config.json.
    const pack = path.join(outDir, `${result.packs[0]!.packId}@${result.packs[0]!.packVersion}`);
    const config = JSON.parse(readFileSync(path.join(pack, 'course-config.json'), 'utf8'));
    expect(file.outline).toEqual(config.outline);
  });

  it('builds a signed pack that verifyPack accepts', async () => {
    const { result, outDir } = await build((c) => {
      addImage(c, 'yo.pic1');
      c.exercises[0] = exercise('ex1', {
        type: 'matchPicture',
        optionItemIds: ['yo.pic1'],
        accepted: [{ text: 'test word one', itemId: 'yo.pic1' }],
        dependsOnItemIds: ['yo.w1', 'yo.pic1', 'en.w1'],
        introduces: ['li.w1'],
      });
    });
    expect(result.errors).toEqual([]);
    // The lesson, the unit's review node and the section review node (T271).
    expect(result.packs).toHaveLength(3);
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
      expect(verified.value.manifest.profile).toEqual({ languageCode: 'yo', version: '1.1.0' });
      // The profiles travel in the signed pack (decided 2026-11-28; contracts/lesson-pack.md).
      expect(verified.value.courseConfig).toEqual({
        courseId: 'yo-from-en-test',
        language: {
          profile: readProfile('yo'),
          speech: { source: 'none', onDeviceOnly: true },
          audio: true,
        },
        baseLanguage: { profile: readProfile('en') },
        // The whole course outline, so the course screen works offline (T059).
        outline: {
          courseVersion: expect.any(String),
          sections: expect.any(Array),
          spine: expect.any(Object),
        },
      });
      expect(verified.value.courseConfig?.outline.sections[0]).toMatchObject({
        sectionId: 's1',
        cefrLevel: 'A1',
        units: [{ unitId: 'u1', lessons: ['l1', 'r1'] }],
      });
      // Only items the lesson uses are packed (the can-do item travels in the outline), with the
      // clip of each target-language text item (FR-082).
      expect(verified.value.lesson.items.map((i) => i.itemId).sort()).toEqual([
        'en.w1',
        'en.w2',
        'yo.pic1',
        'yo.w1',
        'yo.w1.clip',
      ]);
    }
    expect(readdirSync(outDir).sort()).toEqual([
      'outlines',
      'yo-from-en-test.s1.sr1@1',
      'yo-from-en-test.u1.l1@1',
      'yo-from-en-test.u1.r1@1',
    ]);
  });

  it.each([
    ['in_review', 'ITEM_NOT_APPROVED'],
    ['drafted', 'ITEM_NOT_APPROVED'],
    ['changes_requested', 'ITEM_NOT_APPROVED'],
  ])('fails on an item with status %s', async (status) => {
    const { result } = await build((c) => {
      c.items[0]!.approval = { status, baseline: 'Standard Yoruba' };
    });
    expect(codes(result.errors)).toContain('ITEM_NOT_APPROVED');
    expect(result.errors.find((e) => e.code === 'ITEM_NOT_APPROVED')?.itemId).toBe('yo.w1');
  });

  describe('audio for target-language text (FR-082; T236)', () => {
    // Each pack that uses the item reports it; once per code and item here.
    const errs = (r: { errors: { code: string; itemId?: string }[] }) =>
      [...new Set(r.errors.map((e) => JSON.stringify([e.code, e.itemId])))].map((x) =>
        JSON.parse(x),
      );

    it('fails with AUDIO_MISSING when a form or prompt has no clip', async () => {
      const { result } = await build((c) => {
        c.clips = false;
      });
      expect(errs(result)).toEqual([['AUDIO_MISSING', 'yo.w1']]);
    });

    it('fails with AUDIO_INVALID when the clip says something else', async () => {
      const { result } = await build((c) => {
        addClip(c, 'yo.w1');
        c.items.find((i) => i.itemId === 'yo.w1.clip')!.text = 'b\u00E0s\u1ECD\u0301';
      });
      expect(errs(result)).toEqual([['AUDIO_INVALID', 'yo.w1']]);
    });

    it('fails with AUDIO_DUPLICATE when one form has two different clips', async () => {
      const { result } = await build((c) => {
        c.items.push(textItem('yo.w1b', c.items[0]!.text));
        c.exercises[1]!.optionItemIds = ['yo.w1b', 'en.w2'];
        c.exercises[1]!.dependsOnItemIds = ['yo.w1', 'yo.w1b', 'en.w1', 'en.w2'];
        addClip(c, 'yo.w1');
        addClip(c, 'yo.w1b');
      });
      expect(errs(result)).toEqual(
        expect.arrayContaining([
          ['AUDIO_DUPLICATE', 'yo.w1'],
          ['AUDIO_DUPLICATE', 'yo.w1b'],
        ]),
      );
    });

    it('packs one clip for a form used twice, and needs none for a sentence with a blank', async () => {
      const { result, outDir } = await build((c) => {
        c.items.push(textItem('yo.w1b', c.items[0]!.text), textItem('yo.blank', '___ b\u00E0'));
        c.exercises[1]!.optionItemIds = ['yo.w1b', 'en.w2'];
        c.exercises[2]!.promptItemIds = ['yo.blank'];
        c.exercises[1]!.dependsOnItemIds = ['yo.w1', 'yo.w1b', 'en.w1', 'en.w2'];
        c.exercises[2]!.dependsOnItemIds = ['yo.blank', 'en.w1', 'en.w2'];
      });
      expect(result.errors).toEqual([]);
      const lesson = JSON.parse(
        readFileSync(path.join(outDir, 'yo-from-en-test.u1.l1@1', 'lesson.json'), 'utf8'),
      );
      const clips = lesson.items.filter((i: { kind: string }) => i.kind === 'audio');
      expect(clips.map((i: { itemId: string }) => i.itemId)).toEqual(['yo.w1.clip']);
    });

    it('requires the clip itself to be approved', async () => {
      const { result } = await build((c) => {
        addClip(c, 'yo.w1');
        c.items.find((i) => i.itemId === 'yo.w1.clip')!.approval = {
          status: 'drafted',
          baseline: 'Standard Yoruba',
        };
      });
      expect(errs(result)).toContainEqual(['ITEM_NOT_APPROVED', 'yo.w1.clip']);
    });

    it('needs no clip for base-language text', async () => {
      const { result } = await build();
      expect(codes(result.errors)).not.toContain('AUDIO_MISSING');
    });
  });

  it('fails on a withdrawn item', async () => {
    const { result } = await build((c) => {
      c.items[0]!.withdrawn = true;
    });
    expect(codes(result.errors)).toContain('ITEM_WITHDRAWN');
  });

  it('ignores problems in items the pack does not use', async () => {
    const { result } = await build((c) => {
      c.items[3]!.approval = { status: 'drafted', baseline: 'Standard Yoruba' };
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

  // T292 (FR-098): the answer field takes at most 200 code points after NFC, so no typed exercise
  // may expect more. ẹ́ is two code points after NFC (ẹ U+1EB9 plus a combining acute).
  it.each([
    [200, true],
    [201, false],
  ])('a typed accepted answer of %i code points ending in ẹ́: passes %s', async (n, passes) => {
    const answer = 'a'.repeat(n - 2) + '\u1EB9\u0301';
    const { result } = await build((c) => {
      c.exercises[1] = exercise('ex2', {
        type: 'typeTranslation',
        accepted: [{ text: answer, itemId: 'en.w1' }],
      });
    });
    expect(codes(result.errors).includes('ANSWER_TOO_LONG')).toBe(!passes);
  });

  it('does not limit the accepted answers of an exercise that is not typed', async () => {
    const { result } = await build((c) => {
      c.exercises[1]!.accepted = [{ text: 'a'.repeat(201), itemId: 'en.w1' }];
    });
    expect(codes(result.errors)).not.toContain('ANSWER_TOO_LONG');
  });

  // T234 (FR-010, FR-028, FR-032): a language whose tts.json provider is "none" has no audio.
  describe('a target language with no text-to-speech provider (T234)', () => {
    /** A copy of content/ whose target bundle has `provider: "none"`. */
    function noTtsContent() {
      const root = mkdtempSync(path.join(tmpdir(), 'soro-content-'));
      cpSync(path.join(repoRoot, 'content'), root, { recursive: true });
      writeFileSync(
        path.join(root, 'languages/yo/tts.json'),
        JSON.stringify({ languageCode: 'yo', provider: 'none' }),
      );
      return { contentRoot: root, fixturesRoot: path.join(root, 'fixtures') };
    }
    const noClips = (c: CourseFiles) => {
      c.clips = false;
    };
    const config = (outDir: string) => {
      const dir = path.join(
        outDir,
        readdirSync(outDir).find((d) => d !== 'outlines')!,
      );
      return JSON.parse(readFileSync(path.join(dir, 'course-config.json'), 'utf8'));
    };

    it('builds without clips, and the signed course-config says the language has no audio', async () => {
      const { result, outDir } = await build(noClips, noTtsContent());
      expect(result.errors).toEqual([]);
      expect(config(outDir).language.audio).toBe(false);
    });

    it('a language with a provider says it has audio', async () => {
      const { result, outDir } = await build();
      expect(result.ok).toBe(true);
      expect(config(outDir).language.audio).toBe(true);
    });

    it('refuses a listening exercise', async () => {
      const { result } = await build((c) => {
        noClips(c);
        c.exercises[2] = exercise('ex3', {
          type: 'chooseWhatYouHear',
          modality: 'listening',
          accessibleAlternative: { kind: 'skip' },
        });
      }, noTtsContent());
      expect(codes(result.errors)).toContain('LISTENING_WITHOUT_TTS');
    });

    it('refuses an audio item', async () => {
      const { result } = await build((c) => {
        addClip(c, 'yo.w1');
        c.clips = false;
      }, noTtsContent());
      expect(codes(result.errors)).toContain('AUDIO_WITHOUT_TTS');
    });

    it('still requires a replacement for an audio-dependent speaking exercise', async () => {
      const { result } = await build((c) => {
        noClips(c);
        c.exercises[2] = exercise('ex3', { type: 'listenRepeat', modality: 'speaking' });
      }, noTtsContent());
      expect(codes(result.errors)).toContain('NO_REPLACEMENT');
    });
  });

  // T252: sentences are validated when present; existing courses with none still build.
  it('validates sentences.json when present, and builds without one', async () => {
    const without = await build();
    expect(without.result.ok).toBe(true);
    const c = defaultCourse();
    const dir = writeCourse(c);
    writeFileSync(
      path.join(dir, 'sentences.json'),
      JSON.stringify([{ sentenceId: 's1', text: 'x' }]),
    );
    const bad = await buildPacks(opts(dir));
    expect(bad.errors.map((e) => [e.code, e.path])).toContainEqual([
      'SCHEMA_INVALID',
      'sentences.json',
    ]);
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
        // An 11th exercise, a recall one, so the lesson keeps 10 with speaking off and li.w1 a
        // recall exercise (SPEAKING_DEPENDENT, T277).
        c.exercises.push(
          exercise('ex11', {
            type: 'typeTranslation',
            direction: 'baseToTarget',
            promptItemIds: ['en.w1'],
            optionItemIds: [],
            accepted: [{ text: 'b\u00E0\u1E63\u1ECD\u0301', itemId: 'yo.w1' }],
            dependsOnItemIds: ['en.w1', 'yo.w1'],
          }),
        );
        c.lessons[0]!.exerciseIds.push('ex11');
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
        // ex1 introduces li.w1; every other exercise but one is typed.
        c.exercises = c.exercises.map((e, i) => (i > 0 && i < 9 ? typed(e.exerciseId) : e));
      });
      expect(result.errors).toEqual([]);
      expect(result.packs).toHaveLength(3);
      expect(codes(result.warnings)).toContain('STAGE_MIX');
    });

    it('warns when a production unit is mostly recognition', async () => {
      const { result } = await build((c) => {
        c.course.sections[0].units[0].stage = 'production';
      });
      expect(codes(result.warnings)).toContain('STAGE_MIX');
    });

    it('does not warn for a mixed unit or a matching mix', async () => {
      const mixed = await build((c) => {
        c.course.sections[0].units[0].stage = 'mixed';
      });
      expect(codes(mixed.result.warnings)).not.toContain('STAGE_MIX');
      const ok = await build();
      expect(codes(ok.result.warnings)).not.toContain('STAGE_MIX');
    });
  });

  describe('profiles (carried in course-config.json, from the bundles)', () => {
    /** A content root with every committed bundle except `code`'s profile. */
    const bundlesWithoutProfile = (code: string) => {
      const root = mkdtempSync(path.join(tmpdir(), 'soro-bundles-'));
      cpSync(path.join(repoRoot, 'content/languages'), path.join(root, 'languages'), {
        recursive: true,
      });
      rmSync(path.join(root, 'languages', code, 'profile.json'));
      return root;
    };

    it('fails when the base language has no profile', async () => {
      const { result } = await build(() => {}, { contentRoot: bundlesWithoutProfile('en') });
      expect(result.errors).toContainEqual(
        expect.objectContaining({
          code: 'PROFILE_MISSING',
          message: expect.stringContaining('en'),
        }),
      );
    });

    it('fails when the target language has no profile', async () => {
      const { result } = await build(() => {}, { contentRoot: bundlesWithoutProfile('yo') });
      expect(codes(result.errors)).toContain('PROFILE_MISSING');
    });

    it('fails when a language has no bundle', async () => {
      const { result } = await build((c) => {
        c.course.targetLanguage = 'zz-none';
      });
      expect(codes(result.errors)).toContain('BUNDLE_NOT_FOUND');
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
          c.items[0]!.approval.approver = { kind: 'human', reviewerId: 'fixture-reviewer' };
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

  describe('curriculum structure and teach before test (T197; FR-069 to FR-072)', () => {
    const violation = (result: { errors: { code: string }[] }, code: string) =>
      result.errors.find((e) => e.code === code) as Record<string, unknown> | undefined;

    it('fails on a checkCurriculum violation, naming the code, lesson, exercise and item', async () => {
      const { result } = await build((c) => {
        c.lessons[0]!.exerciseIds = ['ex2', 'ex1', ...c.lessons[0]!.exerciseIds.slice(2)];
      });
      expect(result.ok).toBe(false);
      expect(violation(result, 'USED_BEFORE_INTRODUCTION')).toMatchObject({
        lessonId: 'l1',
        exerciseId: 'ex2',
        learningItemId: 'li.w1',
      });
    });

    it.each([
      [
        'NOT_INTRODUCED',
        (c: CourseFiles) => {
          c.exercises[0]!.introduces = [];
        },
      ],
      [
        'INTRODUCTION_NOT_RECOGNITION',
        (c: CourseFiles) => {
          Object.assign(c.exercises[0]!, {
            type: 'typeTranslation',
            direction: 'baseToTarget',
            promptItemIds: ['en.w1'],
            optionItemIds: [],
            accepted: [{ text: 'b\u00E0\u1E63\u1ECD\u0301', itemId: 'yo.w1' }],
          });
        },
      ],
      [
        'LEARNING_ITEM_UNKNOWN',
        (c: CourseFiles) => {
          c.exercises[3]!.practises = ['li.missing'];
        },
      ],
      [
        'PRACTISES_MISSING',
        (c: CourseFiles) => {
          c.exercises[3]!.practises = [];
        },
      ],
    ])('fails with %s', async (code, change) => {
      const { result } = await build(change);
      expect(codes(result.errors)).toContain(code);
    });

    it('builds a course with no learning items or tips files at all', async () => {
      const c = defaultCourse();
      c.learningItems = [];
      for (const e of c.exercises) {
        e.practises = [];
        e.introduces = [];
      }
      const dir = writeCourse(c);
      rmSync(path.join(dir, 'learning-items.json'));
      rmSync(path.join(dir, 'tips.json'));
      const result = await buildPacks(opts(dir));
      expect(result.errors).toEqual([]);
    });

    it.each([
      [
        'missing',
        (c: CourseFiles) => (c.items = c.items.filter((i) => i.itemId !== 'en.cando.u1')),
      ],
      [
        'unapproved',
        (c: CourseFiles) =>
          (c.items.find((i) => i.itemId === 'en.cando.u1')!.approval = {
            status: 'in_review',
            baseline: 'Standard English',
          }),
      ],
      [
        'withdrawn',
        (c: CourseFiles) => (c.items.find((i) => i.itemId === 'en.cando.u1')!.withdrawn = true),
      ],
    ])('fails when the unit can-do item is %s', async (_label, change) => {
      const { result } = await build(change);
      expect(result.ok).toBe(false);
      expect(result.errors.some((e) => e.itemId === 'en.cando.u1')).toBe(true);
    });

    it('fails when the can-do item is not base-language text', async () => {
      const { result } = await build((c) => {
        const item = c.items.find((i) => i.itemId === 'en.cando.u1')!;
        item.languageCode = 'yo';
        item.approval.policy.policyId = 'yo.approval';
      });
      expect(codes(result.errors)).toContain('CAN_DO_INVALID');
    });

    it('fails when a learning item meaning is missing, unapproved or withdrawn', async () => {
      const missing = await build((c) => (c.learningItems[0]!.meaningItemId = 'en.nope'));
      expect(codes(missing.result.errors)).toContain('ITEM_NOT_FOUND');
      const drafted = await build((c) => {
        c.items.push(textItem('en.meaning', 'test meaning', 'en'));
        c.items.at(-1)!.approval = { status: 'drafted', baseline: 'Standard English' };
        c.learningItems[0]!.meaningItemId = 'en.meaning';
        c.exercises[0]!.dependsOnItemIds.push('en.meaning');
      });
      expect(codes(drafted.result.errors)).toContain('ITEM_NOT_APPROVED');
    });

    it('fails when an introducing exercise does not depend on the meaning (FR-013)', async () => {
      const { result } = await build((c) => {
        c.items.push(textItem('en.meaning', 'test meaning', 'en'));
        c.learningItems[0]!.meaningItemId = 'en.meaning';
      });
      expect(violation(result, 'DEPENDS_ON_INCOMPLETE')).toMatchObject({
        exerciseId: 'ex1',
        itemId: 'en.meaning',
      });
    });

    it('fails when a Tip item is missing, unapproved or withdrawn', async () => {
      const missing = await build((c) => {
        addTip(c);
        c.items = c.items.filter((i) => i.itemId !== 'en.tip.body');
      });
      expect(missing.result.errors).toContainEqual(
        expect.objectContaining({ code: 'ITEM_NOT_FOUND', itemId: 'en.tip.body', tipId: 'tip1' }),
      );
      const withdrawn = await build((c) => {
        addTip(c);
        c.items.find((i) => i.itemId === 'en.tip.title')!.withdrawn = true;
      });
      expect(codes(withdrawn.result.errors)).toContain('ITEM_WITHDRAWN');
    });

    it('fails when a Tip explanation is over 400 grapheme clusters, counting clusters', async () => {
      // 400 clusters of "e" + combining acute (800 code points) is within the limit.
      const ok = await build((c) => addTip(c, {}, '\u00E9'.repeat(400)));
      expect(ok.result.errors).toEqual([]);
      const over = await build((c) => addTip(c, {}, 'x'.repeat(401)));
      expect(over.result.errors).toContainEqual(
        expect.objectContaining({ code: 'TIP_INVALID', tipId: 'tip1' }),
      );
    });

    it('fails when a Tip block is in the wrong language', async () => {
      const { result } = await build((c) =>
        addTip(c, {
          blocks: [{ kind: 'example', itemId: 'en.w1' }],
        }),
      );
      expect(codes(result.errors)).toContain('TIP_INVALID');
    });

    it('fails when the unit does not list its Tip (checkCurriculum TIP_INVALID)', async () => {
      const { result } = await build((c) => {
        addTip(c);
        c.course.sections[0].units[0].tipIds = [];
      });
      expect(codes(result.errors)).toContain('TIP_INVALID');
    });

    it("packs the outline's sections and can-do text, the learning items and the unit's Tips", async () => {
      const { result } = await build((c) => addTip(c));
      expect(result.errors).toEqual([]);
      const files = readPackDir(result.packs[0]!.dir);
      const read = (p: string) => JSON.parse(new TextDecoder().decode(files.get(p)!));
      const config = read('course-config.json');
      expect(config.outline.sections[0].units[0]).toEqual({
        unitId: 'u1',
        order: 1,
        stage: 'recognition',
        canDo: { itemId: 'en.cando.u1', version: 1, text: 'test can-do statement' },
        scenario: { itemId: 'en.scenario.u1', version: 1, text: 'test scenario' },
        spineUnitId: 'fx.u1',
        points: 10,
        tipIds: ['tip1'],
        keyPhraseIds: ['li.w1'],
        reviewLessonId: 'r1',
        lessons: ['l1', 'r1'],
      });
      // The spine's settings travel in the outline, so scores and tests work offline.
      expect(config.outline.spine).toEqual({
        bands: [{ cefrLevel: 'A1', fromScore: 0 }],
        jumpAhead: { questions: 20, passShare: 0.85, minAnswered: 10 },
        sectionReview: { questions: 20 },
      });
      const lesson = read('lesson.json');
      expect(lesson.learningItems.map((l: { learningItemId: string }) => l.learningItemId)).toEqual(
        ['li.w1'],
      );
      expect(lesson.tips.map((t: { tipId: string }) => t.tipId)).toEqual(['tip1']);
      const itemIds = lesson.items.map((i: { itemId: string }) => i.itemId);
      expect(itemIds).toEqual(expect.arrayContaining(['en.tip.title', 'en.tip.body', 'yo.w1']));
      const manifest = read('manifest.json');
      const listed = manifest.items.map((i: { itemId: string }) => i.itemId);
      expect(listed).toEqual(expect.arrayContaining([...itemIds, 'en.cando.u1', 'en.scenario.u1']));
    });

    it('never puts cefrRef in the outline', async () => {
      const { result } = await build((c) => {
        c.course.sections[0].units[0].cefrRef = 'CV2020 Overall spoken interaction A1';
      });
      expect(result.errors).toEqual([]);
      const config = readFileSync(path.join(result.packs[0]!.dir, 'course-config.json'), 'utf8');
      expect(config).not.toContain('cefrRef');
    });

    it('uses demandOf for the stage-mix warning (matchPairs counts as recognition)', async () => {
      const { result } = await build((c) => {
        c.course.sections[0].units[0].stage = 'production';
        for (const e of c.exercises) e.type = 'chooseTranslation';
      });
      expect(codes(result.warnings)).toContain('STAGE_MIX');
    });
  });

  describe('goals, scenarios, spine order and useful phrases first (T263; FR-087 to FR-091)', () => {
    it('fails without a spine, and with an unreadable one (SPINE_NOT_FOUND)', async () => {
      const missing = await build(() => {}, { spineFile: undefined });
      expect(codes(missing.result.errors)).toContain('SPINE_NOT_FOUND');
      const gone = await build(() => {}, { spineFile: path.join(tmpdir(), 'no-spine.json') });
      expect(codes(gone.result.errors)).toContain('SPINE_NOT_FOUND');
    });

    it('fails without sentences.json (SENTENCES_MISSING)', async () => {
      const { result } = await build((c) => (c.sentences = null));
      expect(codes(result.errors)).toContain('SENTENCES_MISSING');
    });

    it.each([
      [
        'missing',
        (c: CourseFiles) => (c.items = c.items.filter((i) => i.itemId !== 'en.scenario.u1')),
      ],
      [
        'not base-language text',
        (c: CourseFiles) => {
          const item = c.items.find((i) => i.itemId === 'en.scenario.u1')!;
          item.languageCode = 'yo';
          item.approval.policy.policyId = 'yo.approval';
        },
      ],
      [
        'over 200 grapheme clusters',
        (c: CourseFiles) =>
          (c.items.find((i) => i.itemId === 'en.scenario.u1')!.text = 'x'.repeat(201)),
      ],
    ])('fails when the scenario item is %s', async (_label, change) => {
      const { result } = await build(change);
      expect(result.ok).toBe(false);
      expect(result.errors.some((e) => e.itemId === 'en.scenario.u1')).toBe(true);
    });

    it('counts the scenario in grapheme clusters (200 marked letters pass)', async () => {
      const { result } = await build(
        (c) =>
          (c.items.find((i) => i.itemId === 'en.scenario.u1')!.text = '\u1EB9\u0301'.repeat(200)),
      );
      expect(result.errors).toEqual([]);
    });

    it.each([
      [
        'SPINE_UNIT_UNKNOWN',
        (c: CourseFiles) => (c.course.sections[0].units[0].spineUnitId = 'nope'),
      ],
      ['SPINE_ORDER', (c: CourseFiles) => (c.course.sections[0].units[0].spineUnitId = 'fx.u2')],
      [
        'ITEM_WITHOUT_SENTENCE',
        (c: CourseFiles) => {
          c.learningItems.push({
            learningItemId: 'li.w2',
            kind: 'word',
            unitId: 'u1',
            formItemIds: ['yo.w1'],
            meaningItemId: 'en.w2',
          });
          c.exercises[1]!.introduces = ['li.w2'];
          c.exercises[1]!.practises = ['li.w2'];
          c.exercises[1]!.dependsOnItemIds.push('en.w2');
        },
      ],
    ])('fails the build on the build-only code %s', async (code, change) => {
      const { result } = await build(change);
      expect(codes(result.errors)).toContain(code);
    });

    it('fails on PHRASES_FIRST: a course that starts with a word', async () => {
      const { result } = await build((c) => {
        c.learningItems[0]!.kind = 'word';
      });
      expect(codes(result.errors)).toContain('PHRASES_FIRST');
    });
  });

  describe('planned recycling (T294; FR-104)', () => {
    it('builds a second unit at exactly 30% with no warning', async () => {
      const { result } = await build((c) => addRecyclingUnit(c, 3));
      expect(result.errors).toEqual([]);
      expect(codes(result.warnings)).not.toContain('RECYCLE_SHARE');
    });

    it('fails when the unit is under 30%, and prints the lesson warning', async () => {
      const { result } = await build((c) => addRecyclingUnit(c, 2));
      expect(result.ok).toBe(false);
      expect(result.errors).toContainEqual(
        expect.objectContaining({ code: 'RECYCLE_SHARE', unitId: 'u2' }),
      );
      expect(result.warnings).toContainEqual(
        expect.objectContaining({ code: 'RECYCLE_SHARE', unitId: 'u2', lessonId: 'l2' }),
      );
    });

    it('fails on RECYCLE_UNUSED: a recycled item in none of the unit sentences', async () => {
      const { result } = await build((c) => {
        addRecyclingUnit(c, 3);
        c.sentences!.at(-1)!.learningItemIds = ['li.w2'];
      });
      expect(result.errors).toContainEqual(
        expect.objectContaining({ code: 'RECYCLE_UNUSED', unitId: 'u2', learningItemId: 'li.w1' }),
      );
    });
  });
});

// T271 (TDD): review nodes, section review nodes and jump-ahead tests are packs like any lesson
// (contracts/lesson-pack.md "Review and jump-ahead packs"; FR-093 to FR-095, FR-102, FR-103).
describe('unit shape, pools and the guidebook (T271)', () => {
  const lesson = (c: CourseFiles, id: string) => c.lessons.find((l) => l.lessonId === id)!;

  it('packs the review node per unit and the section review node per section, with no Tips', async () => {
    const { result, outDir } = await build(addTip);
    expect(result.errors).toEqual([]);
    expect(result.packs.map((p) => p.packId).sort()).toEqual([
      'yo-from-en-test.s1.sr1',
      'yo-from-en-test.u1.l1',
      'yo-from-en-test.u1.r1',
    ]);
    const files = (id: string) => readPackDir(result.packs.find((x) => x.packId === id)!.dir);
    const read = (id: string, p: string) => JSON.parse(new TextDecoder().decode(files(id).get(p)!));
    const keys = [{ keyId: 'dev-test', publicKey: publicKeyFor(secretKey) }];
    for (const id of ['yo-from-en-test.u1.r1', 'yo-from-en-test.s1.sr1']) {
      const f = files(id);
      const sig = new TextDecoder().decode(f.get('manifest.sig')!);
      const v = verifyPack(read(id, 'manifest.json'), sig, f, keys, new Set());
      expect(v.ok ? 'ok' : v.error).toBe('ok');
    }
    void outDir;
    const lessonOf = (id: string) => read(id, 'lesson.json');
    expect(lessonOf('yo-from-en-test.u1.r1').lesson).toMatchObject({
      kind: 'review',
      presentCount: 10,
    });
    expect(lessonOf('yo-from-en-test.u1.r1').tips.map((t: { tipId: string }) => t.tipId)).toEqual([
      'tip1',
    ]);
    expect(lessonOf('yo-from-en-test.s1.sr1').tips).toEqual([]);
    expect(lessonOf('yo-from-en-test.s1.sr1').exercises).toHaveLength(20);
  });

  it("carries the outline's key phrases and review nodes, and each lesson carries the key phrases", async () => {
    const { result, outDir } = await build((c) => {
      // A second phrase the lesson never practises, but the guidebook lists.
      c.items.push(textItem('yo.w3', 'z\u00E0v\u00ED'), textItem('en.w3', 'test word three', 'en'));
      c.learningItems.push({
        learningItemId: 'li.w3',
        kind: 'phrase',
        unitId: 'u1',
        formItemIds: ['yo.w3'],
        meaningItemId: 'en.w3',
      });
      c.exercises.find((e) => e.exerciseId === 'ex2')!.introduces = ['li.w3'];
      c.exercises.find((e) => e.exerciseId === 'ex2')!.practises = ['li.w3'];
      c.exercises.find((e) => e.exerciseId === 'ex2')!.dependsOnItemIds.push('en.w3');
      c.exercises.find((e) => e.exerciseId === 'r1.p2')!.practises = ['li.w3'];
      c.exercises.find((e) => e.exerciseId === 'sr1.p2')!.practises = ['li.w3'];
      c.course.sections[0].units[0].keyPhraseIds = ['li.w1', 'li.w3'];
    });
    expect(result.errors).toEqual([]);
    const p = result.packs.find((x) => x.packId === 'yo-from-en-test.s1.sr1')!;
    const config = JSON.parse(
      readFileSync(path.join(outDir, `${p.packId}@${p.packVersion}`, 'course-config.json'), 'utf8'),
    );
    expect(config.outline.sections[0]).toMatchObject({ reviewLessonId: 'sr1' });
    expect(config.outline.sections[0].units[0]).toMatchObject({
      keyPhraseIds: ['li.w1', 'li.w3'],
      reviewLessonId: 'r1',
      lessons: ['l1', 'r1'],
    });
    // The review pack carries li.w3 as a key phrase, though only r1.p2 practises it; and the
    // pool lesson r1's other packs too: every unit lesson can open the guidebook offline.
    const r1 = result.packs.find((x) => x.packId === 'yo-from-en-test.u1.r1')!;
    const lessonJson = JSON.parse(
      readFileSync(path.join(outDir, `${r1.packId}@${r1.packVersion}`, 'lesson.json'), 'utf8'),
    );
    expect(
      lessonJson.learningItems.map((l: { learningItemId: string }) => l.learningItemId),
    ).toEqual(expect.arrayContaining(['li.w1', 'li.w3']));
  });

  it('fails when a key phrase is not approved', async () => {
    const { result } = await build((c) => {
      c.items.find((i) => i.itemId === 'en.w1')!.withdrawn = true;
    });
    expect(codes(result.errors)).toContain('ITEM_WITHDRAWN');
  });

  it('fails on checkCurriculum pool codes, e.g. a review node that is not last', async () => {
    const { result } = await build((c) => {
      c.course.sections[0].units[0].lessons = ['r1', 'l1'];
    });
    expect(codes(result.errors)).toContain('REVIEW_NODE_INVALID');
  });

  it('warns UNIT_SHAPE for fewer than 4 core lessons, without failing', async () => {
    const { result } = await build();
    expect(result.ok).toBe(true);
    expect(codes(result.warnings)).toContain('UNIT_SHAPE');
  });

  it('fails POOL_INVALID when a section pool does not present the spine count', async () => {
    const { result } = await build((c) => {
      const sr1 = lesson(c, 'sr1');
      sr1.presentCount = 15;
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: 'POOL_INVALID', lessonId: 'sr1' }),
    );
  });

  it('fails POOL_INVALID when a section review pool has too few non-speaking exercises', async () => {
    const { result } = await build((c) => {
      for (const id of poolIds('sr1', 20).slice(0, 2)) {
        const e = c.exercises.find((x) => x.exerciseId === id)!;
        Object.assign(e, { type: 'readAloud', modality: 'speaking', optionItemIds: [] });
      }
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: 'POOL_INVALID', lessonId: 'sr1' }),
    );
  });

  it('builds the two-section dev fixture: review nodes, section review nodes and a jump-ahead test', async () => {
    const o = opts(path.join(repoRoot, 'content/fixtures/zz-synthetic-dev'));
    const dir = path.join(o.outDir, 'zz-synthetic-dev');
    cpSync(o.courseDir, dir, { recursive: true });
    const result = await buildPacks({ ...o, courseDir: dir, outDir: path.join(o.outDir, 'out') });
    expect(result.errors).toEqual([]);
    expect(result.packs.map((p) => p.packId.replace('zz-synthetic-dev.', '')).sort()).toEqual(
      [
        'a1.sr1',
        'a1b.j1b',
        'a1b.sr2',
        'u1.l1',
        'u1.l2',
        'u1.l3',
        'u1.r1',
        'u2.l4',
        'u2.r2',
        'u3.l5',
        'u3.r3',
      ].sort(),
    );
  });
});
