// T034: `soro content verify` re-checks every built pack and fails on any problem.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { generateSecretKey, publicKeyFor, signManifest } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { verifyPacks } from '../src/commands/content-verify.ts';
import { buildPacks } from '../src/commands/pack-build.ts';
import { addImage, addRecyclingUnit, defaultCourse, writeCourse } from './helpers/course.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const secretKey = generateSecretKey();
const trustedKeys = [{ keyId: 'k1', publicKey: publicKeyFor(secretKey) }];

async function built() {
  const c = defaultCourse();
  addImage(c, 'yo.pic1');
  c.exercises[0]!.optionItemIds = ['en.w1', 'en.w2', 'yo.pic1'];
  c.exercises[0]!.dependsOnItemIds = ['yo.w1', 'en.w1', 'en.w2', 'yo.pic1'];
  const outDir = mkdtempSync(path.join(tmpdir(), 'soro-verify-'));
  const r = await buildPacks({
    courseDir: writeCourse(c),
    outDir,
    env: 'dev',
    signingKey: { keyId: 'k1', secretKey },
    contentRoot: path.join(repoRoot, 'content'),
    fixturesRoot: path.join(repoRoot, 'content/fixtures'),
    spineFile: path.join(repoRoot, 'content/fixtures/spine/spine.json'),
  });
  expect(r.errors).toEqual([]);
  return { outDir, pack: r.packs[0]!, packs: r.packs };
}

const codes = (o: { errors: { code: string }[] }) => o.errors.map((e) => e.code);

describe('verifyPacks', () => {
  it('verifies the course outline file, and refuses a tampered one (T190)', async () => {
    const { outDir } = await built();
    expect(
      verifyPacks({
        contentRoot: path.join(repoRoot, 'content'),
        packsDir: outDir,
        trustedKeys,
        revokedKeyIds: [],
      }).errors,
    ).toEqual([]);
    const dir = path.join(outDir, 'outlines', readdirSync(path.join(outDir, 'outlines'))[0]!);
    const file = JSON.parse(readFileSync(path.join(dir, 'outline.json'), 'utf8'));
    file.builtAt = '2000-01-01T00:00:00Z';
    writeFileSync(path.join(dir, 'outline.json'), JSON.stringify(file));
    expect(
      codes(
        verifyPacks({
          contentRoot: path.join(repoRoot, 'content'),
          packsDir: outDir,
          trustedKeys,
          revokedKeyIds: [],
        }),
      ),
    ).toEqual(['SIGNATURE_INVALID']);
  });

  it('re-checks every approval against the repository’s policy history (T173)', async () => {
    // Build with a bundle whose text policy moved to auto_with_audit at v2, with an automated
    // approval under it, then verify against the committed bundles, where v2 does not exist.
    const root = mkdtempSync(path.join(tmpdir(), 'soro-verify-content-'));
    cpSync(path.join(repoRoot, 'content/languages'), path.join(root, 'languages'), {
      recursive: true,
    });
    const yo = (f: string) => path.join(root, 'languages/yo', f);
    const policy = JSON.parse(readFileSync(yo('approval-policy.json'), 'utf8'));
    const log = JSON.parse(readFileSync(yo('policy-changelog.json'), 'utf8'));
    const auto = {
      mode: 'auto_with_audit',
      threshold: 0.9,
      auditRate: 0.1,
      bar: policy.contentTypes.text.bar,
    };
    log.push({
      ...log[0],
      changeId: 'v2',
      at: '2026-12-01T00:00:00Z',
      policyVersion: 2,
      from: 'shadow',
      to: 'auto_with_audit',
      entry: auto,
      reason: 'manual',
      evidence: {
        reportId: 'r',
        window: { from: '2026-11-01T00:00:00Z', to: '2026-11-30T00:00:00Z' },
        threshold: 0.9,
        sampleSize: 400,
        agreement: 0.99,
        falseApproveRate: 0,
        perCheck: {},
      },
    });
    writeFileSync(
      yo('approval-policy.json'),
      JSON.stringify({
        ...policy,
        version: 2,
        contentTypes: { ...policy.contentTypes, text: auto },
      }),
    );
    writeFileSync(yo('policy-changelog.json'), JSON.stringify(log));
    writeFileSync(
      yo('validators.json'),
      JSON.stringify({
        validators: [{ id: 'v', adapter: 'stub', contentTypes: ['text'], weight: 1 }],
      }),
    );
    const c = defaultCourse();
    const item = c.items.find((i) => i.itemId === 'yo.w1')!;
    item.approval.approver = { kind: 'automated', policyId: 'yo.approval', policyVersion: 2 };
    item.approval.policy = { ...item.approval.policy, policyVersion: 2, mode: 'auto_with_audit' };
    item.approval.approvedAt = '2026-12-05T00:00:00Z';
    const outDir = mkdtempSync(path.join(tmpdir(), 'soro-verify-'));
    const r = await buildPacks({
      courseDir: writeCourse(c),
      outDir,
      env: 'dev',
      signingKey: { keyId: 'k1', secretKey },
      contentRoot: root,
      fixturesRoot: path.join(repoRoot, 'content/fixtures'),
      spineFile: path.join(repoRoot, 'content/fixtures/spine/spine.json'),
    });
    expect(r.errors).toEqual([]);
    expect(
      verifyPacks({ contentRoot: root, packsDir: outDir, trustedKeys, revokedKeyIds: [] }).errors,
    ).toEqual([]);
    const o = verifyPacks({
      contentRoot: path.join(repoRoot, 'content'),
      packsDir: outDir,
      trustedKeys,
      revokedKeyIds: [],
    });
    // Reported by each of the three packs that carry it (T271).
    expect(o.errors).toEqual(
      Array.from({ length: 3 }, () =>
        expect.objectContaining({
          code: 'APPROVAL_INVALID',
          itemId: 'yo.w1',
          message: 'POLICY_NOT_IN_FORCE',
        }),
      ),
    );
  });

  it('passes for freshly built packs', async () => {
    const { outDir } = await built();
    const o = verifyPacks({
      contentRoot: path.join(repoRoot, 'content'),
      packsDir: outDir,
      trustedKeys,
      revokedKeyIds: [],
    });
    expect(o.errors).toEqual([]);
    expect(o.ok).toBe(true);
    // The lesson, the review node and the section review node (T271).
    expect((o.data as { verified: unknown[] }).verified).toHaveLength(3);
  });

  it('fails on a tampered file', async () => {
    const { outDir, pack } = await built();
    const lesson = path.join(pack.dir, 'lesson.json');
    writeFileSync(lesson, readFileSync(lesson, 'utf8').replace('test word one', 'test word 1!!'));
    expect(
      codes(
        verifyPacks({
          contentRoot: path.join(repoRoot, 'content'),
          packsDir: outDir,
          trustedKeys,
          revokedKeyIds: [],
        }),
      ),
    ).toEqual(['HASH_MISMATCH']);
  });

  it('fails on an untrusted or revoked key', async () => {
    const { outDir } = await built();
    // Once for each of the three packs and once for the course outline file (T190).
    expect(
      codes(
        verifyPacks({
          contentRoot: path.join(repoRoot, 'content'),
          packsDir: outDir,
          trustedKeys: [],
          revokedKeyIds: [],
        }),
      ),
    ).toEqual(['UNKNOWN_KEY', 'UNKNOWN_KEY', 'UNKNOWN_KEY', 'UNKNOWN_KEY']);
    expect(
      codes(
        verifyPacks({
          contentRoot: path.join(repoRoot, 'content'),
          packsDir: outDir,
          trustedKeys,
          revokedKeyIds: ['k1'],
        }),
      ),
    ).toEqual(['KEY_REVOKED', 'KEY_REVOKED', 'KEY_REVOKED', 'KEY_REVOKED']);
  });

  it('fails when the directory name does not match the manifest', async () => {
    const { outDir, pack } = await built();
    cpSync(pack.dir, path.join(outDir, 'renamed@9'), { recursive: true });
    expect(
      codes(
        verifyPacks({
          contentRoot: path.join(repoRoot, 'content'),
          packsDir: outDir,
          trustedKeys,
          revokedKeyIds: [],
        }),
      ),
    ).toEqual(['PACK_DIR_MISMATCH']);
  });

  it('fails when a pack has no manifest, and when there are no packs at all', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'soro-verify-'));
    expect(
      codes(
        verifyPacks({
          contentRoot: path.join(repoRoot, 'content'),
          packsDir: dir,
          trustedKeys,
          revokedKeyIds: [],
        }),
      ),
    ).toEqual(['NO_PACKS']);
    mkdirSync(path.join(dir, 'x@1'));
    expect(
      codes(
        verifyPacks({
          contentRoot: path.join(repoRoot, 'content'),
          packsDir: dir,
          trustedKeys,
          revokedKeyIds: [],
        }),
      ),
    ).toEqual(['MANIFEST_INVALID']);
  });
});

/** Changes a built pack's lesson.json, then re-hashes and re-signs it with the test key, so only
 * the curriculum check can catch the change (the signature and hashes are valid). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resignLesson(dir: string, mutate: (lesson: Record<string, any>) => void) {
  const lessonPath = path.join(dir, 'lesson.json');
  const lesson = JSON.parse(readFileSync(lessonPath, 'utf8'));
  mutate(lesson);
  const bytes = Buffer.from(JSON.stringify(lesson));
  writeFileSync(lessonPath, bytes);
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const entry = manifest.files.find((f: { path: string }) => f.path === 'lesson.json');
  entry.sha256 = createHash('sha256').update(bytes).digest('hex');
  manifest.totalBytes += bytes.length - entry.bytes;
  entry.bytes = bytes.length;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  writeFileSync(path.join(dir, 'manifest.sig'), signManifest(manifest, secretKey));
}

describe('verifyPacks: teach before test over the signed packs (T197)', () => {
  it('re-runs checkCurriculum on the curriculum the packs carry', async () => {
    const { outDir, pack } = await built();
    resignLesson(pack.dir, (l) => {
      const ids: string[] = l.lesson.exerciseIds;
      l.lesson.exerciseIds = [ids[1], ids[0], ...ids.slice(2)];
    });
    const o = verifyPacks({
      contentRoot: path.join(repoRoot, 'content'),
      packsDir: outDir,
      trustedKeys,
      revokedKeyIds: [],
    });
    expect(o.errors).toContainEqual(
      expect.objectContaining({
        code: 'USED_BEFORE_INTRODUCTION',
        lessonId: 'l1',
        exerciseId: 'ex2',
        learningItemId: 'li.w1',
      }),
    );
  });

  it('reports PHRASES_FIRST, GRAMMAR_FIRST_UNIT and GRAMMAR_ONLY over the packs, without the spine (T263)', async () => {
    const { outDir, packs } = await built();
    // Every pack carries the item; change it in each, as a release would.
    for (const p of packs) {
      resignLesson(p.dir, (l) => {
        l.learningItems[0].kind = 'grammar';
      });
    }
    const o = verifyPacks({
      contentRoot: path.join(repoRoot, 'content'),
      packsDir: outDir,
      trustedKeys,
      revokedKeyIds: [],
    });
    expect(codes(o)).toEqual(
      expect.arrayContaining(['PHRASES_FIRST', 'GRAMMAR_FIRST_UNIT', 'GRAMMAR_ONLY']),
    );
    // Build-only codes are never reported here: packs carry no spine or sentences.
    expect(codes(o)).not.toContain('SPINE_UNIT_UNKNOWN');
    expect(codes(o)).not.toContain('ITEM_WITHOUT_SENTENCE');
  });

  it('runs RECYCLE_SHARE over what the packs carry: a unit error and a lesson warning (T294)', async () => {
    const c = defaultCourse();
    addRecyclingUnit(c, 3);
    const outDir = mkdtempSync(path.join(tmpdir(), 'soro-verify-'));
    const r = await buildPacks({
      courseDir: writeCourse(c),
      outDir,
      env: 'dev',
      signingKey: { keyId: 'k1', secretKey },
      contentRoot: path.join(repoRoot, 'content'),
      fixturesRoot: path.join(repoRoot, 'content/fixtures'),
      spineFile: path.join(repoRoot, 'content/fixtures/spine/spine.json'),
    });
    expect(r.errors).toEqual([]);
    const opts = {
      contentRoot: path.join(repoRoot, 'content'),
      packsDir: outDir,
      trustedKeys,
      revokedKeyIds: [],
    };
    expect(codes(verifyPacks(opts))).not.toContain('RECYCLE_SHARE');
    resignLesson(r.packs.find((p) => p.lessonId === 'l2')!.dir, (l) => {
      for (const e of l.exercises) e.practises = e.practises.filter((p: string) => p !== 'li.w1');
    });
    const o = verifyPacks(opts);
    expect(o.errors).toContainEqual(
      expect.objectContaining({ code: 'RECYCLE_SHARE', unitId: 'u2' }),
    );
    expect(o.warnings).toContainEqual(
      expect.objectContaining({ code: 'RECYCLE_SHARE', unitId: 'u2', lessonId: 'l2' }),
    );
  });

  it('passes the curriculum check for freshly built packs', async () => {
    const { outDir } = await built();
    expect(
      verifyPacks({
        contentRoot: path.join(repoRoot, 'content'),
        packsDir: outDir,
        trustedKeys,
        revokedKeyIds: [],
      }).errors,
    ).toEqual([]);
  });
});

describe('pnpm soro pack build → content verify (dev)', () => {
  it('builds a course with the local dev key and verifies it, exiting 0', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'soro-home-'));
    const content = mkdtempSync(path.join(tmpdir(), 'soro-content-'));
    cpSync(path.join(repoRoot, 'content/languages'), path.join(content, 'languages'), {
      recursive: true,
    });
    cpSync(path.join(repoRoot, 'content/keys'), path.join(content, 'keys'), { recursive: true });
    writeCourse(defaultCourse(), path.join(content, 'courses'));
    const out = path.join(home, 'packs');
    const ctx = { repoRoot, env: {}, homeDir: home };
    const io = { out: () => {}, err: () => {} };

    expect(
      await main(
        [
          'pack',
          'build',
          '--course',
          'yo-from-en-test',
          '--content',
          content,
          '--out',
          out,
          '--spine',
          path.join(repoRoot, 'content/fixtures/spine/spine.json'),
        ],
        ctx,
        io,
      ),
    ).toBe(0);
    expect(
      await main(
        ['content', 'verify', '--env', 'dev', '--content', content, '--packs', out],
        ctx,
        io,
      ),
    ).toBe(0);
    // The dev key is never trusted by a prod verify.
    expect(
      await main(
        ['content', 'verify', '--env', 'prod', '--content', content, '--packs', out],
        ctx,
        io,
      ),
    ).toBe(1);
  });

  it('refuses a prod build without the release key environment variables', async () => {
    const lines: string[] = [];
    const io = { out: (s: string) => lines.push(s), err: () => {} };
    const ctx = { repoRoot, env: {}, homeDir: mkdtempSync(path.join(tmpdir(), 'soro-home-')) };
    expect(
      await main(
        ['pack', 'build', '--course', 'yo-from-en-dev', '--env', 'prod', '--json'],
        ctx,
        io,
      ),
    ).toBe(1);
    expect(JSON.parse(lines[0]!).errors[0].code).toMatch(/SIGNING_KEY_MISSING|COURSE_NOT_FOUND/);
  });
});

describe('dev fixtures (T036, T037)', () => {
  it.each(['yo-from-en-dev', 'zz-synthetic-dev'])(
    '%s builds with no errors or warnings and verifies',
    async (courseId) => {
      const content = mkdtempSync(path.join(tmpdir(), 'soro-fixtures-'));
      for (const d of ['languages', 'keys', 'fixtures/spine', `fixtures/${courseId}`]) {
        cpSync(path.join(repoRoot, 'content', d), path.join(content, d), { recursive: true });
      }
      const out = mkdtempSync(path.join(tmpdir(), 'soro-fixture-packs-'));
      const r = await buildPacks({
        courseDir: path.join(content, 'fixtures', courseId),
        outDir: out,
        env: 'dev',
        signingKey: { keyId: 'k1', secretKey },
        contentRoot: content,
        fixturesRoot: path.join(content, 'fixtures'),
        spineFile: path.join(content, 'fixtures/spine/spine.json'),
      });
      // The fixture's units are shorter than the 4–6 core lessons a real unit has (FR-093).
      expect(r.errors).toEqual([]);
      expect(new Set(r.warnings.map((w) => w.code))).toEqual(new Set(['UNIT_SHAPE']));
      expect(r.packs.map((p) => p.lessonId)).toEqual([
        'l1',
        'l2',
        'l3',
        'r1',
        'l4',
        'r2',
        'sr1',
        'l5',
        'r3',
        'sr2',
        'j1b',
      ]);
      expect(
        verifyPacks({
          contentRoot: path.join(repoRoot, 'content'),
          packsDir: out,
          trustedKeys,
          revokedKeyIds: [],
        }).errors,
      ).toEqual([]);
    },
  );

  it.each(['yo-from-en-dev', 'zz-synthetic-dev'])(
    '%s: the build rejects a use moved ahead of its introduction (T197, SC-024)',
    async (courseId) => {
      const content = mkdtempSync(path.join(tmpdir(), 'soro-fixtures-'));
      for (const d of ['languages', 'keys', 'fixtures/spine', `fixtures/${courseId}`]) {
        cpSync(path.join(repoRoot, 'content', d), path.join(content, d), { recursive: true });
      }
      const dir = path.join(content, 'fixtures', courseId);
      const lessons = JSON.parse(readFileSync(path.join(dir, 'lessons.json'), 'utf8'));
      // l1.e01 (word bank, practises A and B) moved ahead of l1.e10, which introduces A.
      lessons[0].exerciseIds = [
        'l1.e01',
        ...lessons[0].exerciseIds.filter((id: string) => id !== 'l1.e01'),
      ];
      writeFileSync(path.join(dir, 'lessons.json'), JSON.stringify(lessons));
      const r = await buildPacks({
        courseDir: dir,
        outDir: mkdtempSync(path.join(tmpdir(), 'soro-fixture-packs-')),
        env: 'dev',
        signingKey: { keyId: 'k1', secretKey },
        contentRoot: content,
        fixturesRoot: path.join(content, 'fixtures'),
        spineFile: path.join(content, 'fixtures/spine/spine.json'),
      });
      expect(r.ok).toBe(false);
      expect(r.errors).toEqual([
        {
          code: 'USED_BEFORE_INTRODUCTION',
          lessonId: 'l1',
          exerciseId: 'l1.e01',
          learningItemId: 'li.wA',
        },
        {
          code: 'USED_BEFORE_INTRODUCTION',
          lessonId: 'l1',
          exerciseId: 'l1.e01',
          learningItemId: 'li.wB',
        },
      ]);
    },
  );

  it.each(['yo-from-en-dev', 'zz-synthetic-dev'])(
    '%s covers every reading/writing and listening type and is approved by the fixture reviewer',
    (courseId) => {
      const dir = path.join(repoRoot, 'content/fixtures', courseId);
      const exercises = JSON.parse(readFileSync(path.join(dir, 'exercises.json'), 'utf8')) as {
        type: string;
      }[];
      const items = JSON.parse(readFileSync(path.join(dir, 'items.json'), 'utf8')) as {
        approval: { approver: { reviewerId: string } };
      }[];
      expect(new Set(exercises.map((e) => e.type))).toEqual(
        new Set([
          'wordBankBuild',
          'typeTranslation',
          'typeMissingWord',
          'selectMissingWord',
          'chooseTranslation',
          'matchPicture',
          'matchPairs',
          // Lesson l3 (Phase 6, FR-007).
          'typeWhatYouHear',
          'chooseWhatYouHear',
          'buildWhatYouHear',
          // l3.e11 listen and repeat, replaced by l3.e12 read aloud (Phase 7, FR-008, FR-032).
          'listenRepeat',
          'readAloud',
        ]),
      );
      expect(new Set(items.map((i) => i.approval.approver.reviewerId))).toEqual(
        new Set(['fixture-reviewer']),
      );
    },
  );
});
