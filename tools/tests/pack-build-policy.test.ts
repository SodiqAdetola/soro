// T172 (TDD): pack build under the approval policy (contracts/lesson-pack.md; contracts/
// language-bundle.md; data-model.md ApprovalRecord; FR-061 to FR-066; constitution Principle IV
// v2.0.0). Nothing can be packed without an approval record that is valid under the policy in
// force when it was approved, and the builder never branches on who approved.
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateSecretKey, publicKeyFor, verifyPack } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { buildPacks, type BuildOptions } from '../src/commands/pack-build.ts';
import { readPackDir } from '../src/lib/pack-files.ts';
import { registryOf } from '../src/validators/registry.ts';
import { autoEntry, evidence, repoRoot, shadowEntry } from './helpers/bundle.ts';
import { defaultCourse, writeCourse, type CourseFiles } from './helpers/course.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const secretKey = generateSecretKey();
const key = { keyId: 'dev-test', secretKey };
const trusted = [{ keyId: 'dev-test', publicKey: publicKeyFor(secretKey) }];
const releaseKeys = {
  keys: [
    {
      keyId: 'dev-test',
      publicKey: publicKeyFor(secretKey),
      status: 'active' as const,
      addedAt: '2026-11-28',
    },
  ],
};
const registry = registryOf({ stub: { testOnly: true }, real: { testOnly: false } });

const T_AUTO = '2026-12-01T00:00:00Z';
const T_REVERT = '2026-12-10T00:00:00Z';

/** A content root with copies of the committed bundles, so a test can change one. */
function contentRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'soro-policy-content-'));
  cpSync(path.join(repoRoot, 'content/languages'), path.join(root, 'languages'), {
    recursive: true,
  });
  return root;
}

const file = (root: string, code: string, name: string) => path.join(root, 'languages', code, name);
const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const writeJson = (p: string, v: unknown) => writeFileSync(p, JSON.stringify(v, null, 2));

/** Moves `code`'s `text` to auto_with_audit at version 2 (with a validator), and optionally
 * reverts it automatically at version 3. */
function enableAuto(
  root: string,
  code: string,
  {
    revert = false,
    validators = [{ id: 'v', adapter: 'stub', contentTypes: ['text'], weight: 1 }],
  } = {},
) {
  const policy = readJson(file(root, code, 'approval-policy.json'));
  const log = readJson(file(root, code, 'policy-changelog.json'));
  log.push({
    changeId: `${code}.v2`,
    at: T_AUTO,
    policyVersion: 2,
    contentType: 'text',
    from: 'shadow',
    to: 'auto_with_audit',
    entry: autoEntry(),
    reason: 'manual',
    rationale: 'test',
    evidence: evidence(),
    actor: 'maintainer',
  });
  policy.version = 2;
  policy.contentTypes.text = autoEntry();
  if (revert) {
    log.push({
      changeId: `${code}.v3`,
      at: T_REVERT,
      policyVersion: 3,
      contentType: 'text',
      from: 'auto_with_audit',
      to: 'shadow',
      entry: shadowEntry(),
      reason: 'autoRevert',
      rationale: 'Audited agreement fell below the bar.',
      evidence: null,
      actor: 'backend',
    });
    policy.version = 3;
    policy.contentTypes.text = shadowEntry();
  }
  writeJson(file(root, code, 'approval-policy.json'), policy);
  writeJson(file(root, code, 'policy-changelog.json'), log);
  writeJson(file(root, code, 'validators.json'), { validators });
}

/** Turns an item's human approval into an automated one under version `v`. */
function automate(item: Json, v = 2, approvedAt = '2026-12-05T00:00:00Z') {
  const policyId = `${item.languageCode}.approval`;
  item.approval = {
    ...item.approval,
    approver: { kind: 'automated', policyId, policyVersion: v },
    policy: { ...item.approval.policy, policyVersion: v, mode: 'auto_with_audit' },
    approvedAt,
  };
}

function opts(courseDir: string, root: string, over: Partial<BuildOptions> = {}): BuildOptions {
  return {
    courseDir,
    outDir: mkdtempSync(path.join(tmpdir(), 'soro-packs-')),
    env: 'dev',
    signingKey: key,
    contentRoot: root,
    registry,
    fixturesRoot: path.join(repoRoot, 'content/fixtures'),
    spineFile: path.join(repoRoot, 'content/fixtures/spine/spine.json'),
    now: () => new Date('2026-12-20T12:00:00Z'),
    ...over,
  };
}

async function build(
  change: (c: CourseFiles) => void = () => {},
  root = contentRoot(),
  over: Partial<BuildOptions> = {},
) {
  const c = defaultCourse();
  change(c);
  const o = opts(writeCourse(c), root, over);
  return { result: await buildPacks(o), outDir: o.outDir };
}

const codes = (issues: { code: string }[]) => issues.map((i) => i.code);
const yoItem = (c: CourseFiles) => c.items.find((i) => i.itemId === 'yo.w1')!;

function packFiles(outDir: string) {
  const dir = readdirSync(outDir).find((d) => d.includes('@'))!;
  return readPackDir(path.join(outDir, dir));
}
const decode = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b));

describe('pack build: approval records (Principle IV)', () => {
  it('a human approval under shadow packs, and the manifest names its policy', async () => {
    const { result, outDir } = await build();
    expect(result.errors).toEqual([]);
    const manifest = decode(packFiles(outDir).get('manifest.json')!);
    expect(manifest.items.find((i: Json) => i.itemId === 'yo.w1').policy).toEqual({
      policyId: 'yo.approval',
      policyVersion: 1,
    });
  });

  it('fails for an approved item with no approval record', async () => {
    for (const strip of ['approver', 'policy', 'approvedAt', 'validation']) {
      const { result } = await build((c) => delete yoItem(c).approval[strip]);
      expect(result.errors).toContainEqual(
        expect.objectContaining({ code: 'APPROVAL_RECORD_MISSING', itemId: 'yo.w1' }),
      );
    }
  });

  it('fails for an automated approval whose policy version in force was not auto_with_audit', async () => {
    // Under shadow (the committed bundles), nothing automated can approve.
    const { result } = await build((c) => automate(yoItem(c), 1, '2026-11-29T00:00:00Z'));
    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: 'APPROVAL_INVALID', itemId: 'yo.w1' }),
    );
    // Claiming version 2 while version 1 was in force at approvedAt fails too.
    const root = contentRoot();
    enableAuto(root, 'yo');
    const early = await build((c) => automate(yoItem(c), 2, '2026-11-29T00:00:00Z'), root);
    expect(codes(early.result.errors)).toContain('APPROVAL_INVALID');
  });

  it('fails for an automated approval whose verdict was not approve', async () => {
    const root = contentRoot();
    enableAuto(root, 'yo');
    const low = await build((c) => {
      automate(yoItem(c));
      yoItem(c).approval.validation.score = 0.5;
    }, root);
    expect(low.result.errors).toContainEqual(
      expect.objectContaining({ code: 'APPROVAL_INVALID', itemId: 'yo.w1' }),
    );
    const failedCheck = await build((c) => {
      automate(yoItem(c));
      yoItem(c).approval.validation.checks[0].verdict = 'fail';
    }, root);
    expect(codes(failedCheck.result.errors)).toContain('APPROVAL_INVALID');
  });

  it('a valid automated approval packs', async () => {
    const root = contentRoot();
    enableAuto(root, 'yo');
    const { result } = await build((c) => automate(yoItem(c)), root);
    expect(result.errors).toEqual([]);
  });

  it('an item approved under v1 still packs after v2 changes the mode, and after a reversion', async () => {
    const root = contentRoot();
    enableAuto(root, 'yo');
    expect((await build(() => {}, root)).result.errors).toEqual([]);
    const reverted = contentRoot();
    enableAuto(reverted, 'yo', { revert: true });
    expect((await build(() => {}, reverted)).result.errors).toEqual([]);
    // An automated approval made under v2 stays valid after the v3 reversion (FR-064).
    expect((await build((c) => automate(yoItem(c)), reverted)).result.errors).toEqual([]);
    // But one made after the reversion is refused.
    const after = await build((c) => automate(yoItem(c), 2, '2026-12-15T00:00:00Z'), reverted);
    expect(codes(after.result.errors)).toContain('APPROVAL_INVALID');
  });

  it('fails for an item whose content type the policy does not declare', async () => {
    const { result } = await build((c) => {
      const i = yoItem(c);
      i.contentType = 'text.sentnce';
      i.approval.policy.contentType = 'text.sentnce';
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: 'UNDECLARED_CONTENT_TYPE', itemId: 'yo.w1' }),
    );
  });

  it('builds the same lesson from human and automated approvals, apart from the records', async () => {
    const root = contentRoot();
    enableAuto(root, 'yo');
    enableAuto(root, 'en');
    const human = await build(() => {}, root);
    const automated = await build((c) => {
      // Audio stays under human review here (enableAuto covers text), so the clip keeps its
      // human approval in both builds.
      for (const i of c.items) if (i.kind !== 'audio') automate(i);
    }, root);
    expect([human.result.errors, automated.result.errors]).toEqual([[], []]);
    const strip = (lesson: Json) => ({
      ...lesson,
      items: lesson.items.map(({ approval: _a, ...rest }: Json) => rest),
    });
    const a = decode(packFiles(human.outDir).get('lesson.json')!);
    const b = decode(packFiles(automated.outDir).get('lesson.json')!);
    expect(strip(b)).toEqual(strip(a));
    expect(b.exercises).toEqual(a.exercises);
    expect(b.items.map((i: Json) => i.approval.approver.kind)).toEqual(
      b.items.map((i: Json) => (i.kind === 'audio' ? 'human' : 'automated')),
    );
    expect(packFiles(automated.outDir).get('course-config.json')).toEqual(
      packFiles(human.outDir).get('course-config.json'),
    );
  });
});

describe('pack build: course-config.json from the bundle', () => {
  it('carries the bundle’s profile and its speech setting', async () => {
    const root = contentRoot();
    writeJson(file(root, 'yo', 'speech.json'), {
      languageCode: 'yo',
      source: 'platform',
      locale: 'yo-NG',
      onDeviceOnly: true,
    });
    const { result, outDir } = await build(() => {}, root);
    expect(result.errors).toEqual([]);
    const config = decode(packFiles(outDir).get('course-config.json')!);
    expect(config.language.speech).toEqual({
      source: 'platform',
      locale: 'yo-NG',
      onDeviceOnly: true,
    });
    expect(config.language.profile).toEqual(readJson(file(root, 'yo', 'profile.json')));
    expect(config.baseLanguage.profile).toEqual(readJson(file(root, 'en', 'profile.json')));
  });

  it('fails closed when a bundle is invalid', async () => {
    const root = contentRoot();
    writeJson(file(root, 'yo', 'speech.json'), { languageCode: 'yo', source: 'cloud' });
    const { result } = await build(() => {}, root);
    expect(codes(result.errors)).toContain('PART_INVALID');
  });
});

describe('pack build --env prod', () => {
  const prod = { env: 'prod' as const, releaseKeys };
  const pendingResource = {
    id: 'res',
    kind: 'tool',
    name: 'r',
    source: 's',
    licence: { id: 'x', commercialUse: 'unknown', shareAlike: 'unknown', attribution: 'unknown' },
    audit: { status: 'pending', auditedAt: null, auditor: null, notes: '' },
    allowedUses: [],
  };

  it('builds the default course with the committed bundles', async () => {
    expect((await build(() => {}, contentRoot(), prod)).result.errors).toEqual([]);
  });

  it('refuses a synthetic (zz-*) language', async () => {
    const { result } = await build(
      (c) => {
        c.course.targetLanguage = 'zz-synthetic';
        for (const i of c.items.filter((x) => x.languageCode === 'yo')) {
          i.languageCode = 'zz-synthetic';
          i.approval.policy.policyId = 'zz-synthetic.approval';
        }
      },
      contentRoot(),
      prod,
    );
    expect(codes(result.errors)).toContain('SYNTHETIC_IN_PROD');
    // A dev build of the same course is fine.
    const dev = await build((c) => {
      c.course.targetLanguage = 'zz-synthetic';
      for (const i of c.items.filter((x) => x.languageCode === 'yo')) {
        i.languageCode = 'zz-synthetic';
        i.approval.policy.policyId = 'zz-synthetic.approval';
      }
    });
    expect(dev.result.errors).toEqual([]);
  });

  it('refuses a testOnly validator', async () => {
    const root = contentRoot();
    writeJson(file(root, 'yo', 'validators.json'), {
      validators: [{ id: 'v', adapter: 'stub', contentTypes: ['text'], weight: 1 }],
    });
    expect(codes((await build(() => {}, root, prod)).result.errors)).toEqual([
      'TEST_ONLY_VALIDATOR',
    ]);
    expect((await build(() => {}, root)).result.errors).toEqual([]);
  });

  it('refuses a validator using a resource that is not cleared', async () => {
    const root = contentRoot();
    writeJson(file(root, 'yo', 'resources.json'), { resources: [pendingResource] });
    writeJson(file(root, 'yo', 'validators.json'), {
      validators: [
        { id: 'v', adapter: 'real', contentTypes: ['text'], weight: 1, resources: ['res'] },
      ],
    });
    expect(codes((await build(() => {}, root, prod)).result.errors)).toEqual([
      'RESOURCE_NOT_CLEARED',
    ]);
    expect((await build(() => {}, root)).result.errors).toEqual([]);
  });
});

describe('verifyPack and approval records', () => {
  async function built(change: (c: CourseFiles) => void = () => {}, root = contentRoot()) {
    const { result, outDir } = await build(change, root);
    expect(result.errors).toEqual([]);
    const files = packFiles(outDir);
    return {
      files,
      manifest: decode(files.get('manifest.json')!),
      sig: new TextDecoder().decode(files.get('manifest.sig')!),
    };
  }

  it('accepts human and automated approvals alike', async () => {
    const human = await built();
    expect(verifyPack(human.manifest, human.sig, human.files, trusted, new Set()).ok).toBe(true);
    const root = contentRoot();
    enableAuto(root, 'yo');
    const automated = await built((c) => automate(yoItem(c)), root);
    expect(
      verifyPack(automated.manifest, automated.sig, automated.files, trusted, new Set()).ok,
    ).toBe(true);
  });
});
