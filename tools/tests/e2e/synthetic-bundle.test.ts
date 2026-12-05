// T185 (TDD): the end-to-end synthetic-language proof (SC-023, FR-051). A complete synthetic bundle
// goes through validation (`soro check` against recorded backend fixtures), shadow approvals with
// agreement, `pack build`, `verifyPack` and an engine session to the end of a lesson. Then a second
// synthetic language is added with `soro language add` in a temporary content root and the same
// steps repeat, including finer content types as data. Only files under the temporary root change:
// a new language needs no code change.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  automatedVerdict,
  generateSecretKey,
  isApprovalValid,
  policyEntryFor,
  publicKeyFor,
  verifyPack,
  type ContentItem,
  type Exercise,
} from '@soro/content-schema';
import { attributeItemOutcomes, createLessonSession, validateAnswer } from '@soro/engine';
import { describe, expect, it } from 'vitest';
import { checkCommand } from '../../src/commands/check.ts';
import { languageAddCommand } from '../../src/commands/language-add.ts';
import { buildPacks } from '../../src/commands/pack-build.ts';
import { loadBundle } from '../../src/lib/bundle.ts';
import { readPackDir } from '../../src/lib/pack-files.ts';
import { registryOf } from '../../src/validators/registry.ts';
import { stubValidator } from '../../src/validators/stub.ts';
import { backendEnv, fakeBackend, type Call } from '../helpers/fake-backend.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const secretKey = generateSecretKey();
const key = { keyId: 'e2e', secretKey };
const NOW = () => new Date('2026-12-04T12:00:00Z');
const read = <T = Json>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
const write = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n');

/** A registry for the second language: the stub, plus a non-test-only copy so the finer
 * `text.word` type can be automated (auto_with_audit refuses test-only adapters). */
const registry = registryOf({
  stub: { testOnly: true, create: () => stubValidator() },
  'fixture-check': {
    testOnly: false,
    create: () => ({ ...stubValidator(), adapter: 'fixture-check', testOnly: false }),
  },
});

/** A temporary content root with the repository's bundles, keys and fixtures. */
function contentRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'soro-e2e-'));
  for (const d of ['languages', 'keys', 'fixtures']) {
    cpSync(path.join(repoRoot, 'content', d), path.join(root, d), { recursive: true });
  }
  return root;
}

/** A row as the backend's content_items returns it, from a fixture item, now drafted. */
const draftRow = (i: ContentItem): Json => ({
  item_id: i.itemId,
  version: i.version,
  language_code: i.languageCode,
  kind: i.kind,
  content_type: i.contentType ?? i.kind,
  text: i.text ?? null,
  media_path: i.mediaPath ?? null,
  provenance: i.provenance,
  approval: { status: 'drafted', baseline: i.approval.baseline },
  withdrawn: false,
});

/** Step 2: `soro check` over the course's target-language text items, with the backend's effective
 * policy taken from the bundle. Returns which items it asked to auto-approve. */
async function check(root: string, code: string, items: ContentItem[]) {
  const policy = read(path.join(root, 'languages', code, 'approval-policy.json'));
  const state = Object.entries(policy.contentTypes as Record<string, { mode: string }>).map(
    ([content_type, e]) => ({ content_type, effective_mode: e.mode }),
  );
  const drafts = items.filter((i) => i.kind === 'text' && i.languageCode === code);
  const backend = fakeBackend((call: Call) => {
    if (call.url.includes('approval_status=eq.drafted')) return { body: drafts.map(draftRow) };
    if (call.url.includes('/rest/v1/content_items')) return { body: [] };
    if (call.url.endsWith('/rpc/content_policy_state')) return { body: state };
    if (call.url.endsWith('/rpc/content_auto_approve'))
      return { body: { approved: true, sampled: false } };
    return { body: null };
  });
  const r = await checkCommand(backend.fetchFn, NOW, registry).run(
    { language: code, content: root },
    { repoRoot, env: backendEnv, homeDir: root },
  );
  const rpc = (n: string) =>
    backend.calls.filter((c) => c.url.endsWith(`/rpc/${n}`)).map((c) => c.body as Json);
  return {
    r,
    recorded: rpc('content_record_checks'),
    autoApproved: rpc('content_auto_approve').map((b) => b.item_id),
  };
}

/** Steps 2 to 5 for one course. */
async function proveCourse(root: string, courseId: string, code: string) {
  const courseDir = path.join(root, 'fixtures', courseId);
  const items = read<ContentItem[]>(path.join(courseDir, 'items.json'));

  // 2. Validation: every draft gets the core checks and the bundle's validator, recorded.
  const checked = await check(root, code, items);
  expect(checked.r.errors).toEqual([]);
  expect(checked.recorded.length).toBe(
    items.filter((i) => i.kind === 'text' && i.languageCode === code).length,
  );
  for (const rec of checked.recorded) {
    const ids = rec.validation.checks.map((c: Json) => c.checkId);
    expect(ids).toEqual(expect.arrayContaining(['nfc', 'schema', 'marks', 'lexicon']));
  }

  // 3. Shadow approvals by the fixture reviewer, valid under the policy history, with agreement
  //    between the automated verdict and the human decision.
  const bundle = loadBundle(root, code, { registry });
  expect(bundle.ok).toBe(true);
  if (!bundle.ok) return;
  for (const i of items.filter((x) => x.languageCode === code)) {
    const v = isApprovalValid(i.approval, bundle.value.history);
    expect(v.valid ? 'valid' : `${i.itemId}: ${v.reason}`).toBe('valid');
    const entry = policyEntryFor(i, bundle.value.approvalPolicy);
    expect(entry.ok).toBe(true);
    if (entry.ok && i.approval.validation) {
      expect(automatedVerdict(i.approval.validation, entry.entry)).toBe('approve');
    }
  }

  // 4. Build (dev, the local key) and verify every pack.
  const out = mkdtempSync(path.join(tmpdir(), 'soro-e2e-packs-'));
  const built = await buildPacks({
    courseDir,
    outDir: out,
    env: 'dev',
    signingKey: key,
    contentRoot: root,
    fixturesRoot: path.join(root, 'fixtures'),
    registry,
    now: NOW,
  });
  expect(built.errors).toEqual([]);
  expect(built.packs.length).toBeGreaterThan(0);

  // 5. Play the first lesson to the end, with per-item outcomes for every answer (FR-073).
  const pack = built.packs[0]!;
  const files = readPackDir(pack.dir);
  const text = (p: string) => new TextDecoder().decode(files.get(p)!);
  const verified = verifyPack(
    JSON.parse(text('manifest.json')),
    text('manifest.sig'),
    files,
    [{ keyId: key.keyId, publicKey: publicKeyFor(secretKey) }],
    new Set(),
  );
  expect(verified.ok).toBe(true);
  if (!verified.ok) return;
  const { lesson, courseConfig } = verified.value;
  const profile = courseConfig!.language.profile;
  const exercises = lesson.exercises as Exercise[];
  const formTexts = Object.fromEntries(
    lesson.items.filter((i) => i.text).map((i) => [i.itemId, i.text!]),
  );
  let session = createLessonSession(lesson.lesson, exercises, { speechSource: 'none' });
  let answers = 0;
  for (let guard = 0; !session.isComplete() && guard < 100; guard++) {
    const e = session.next()!;
    const accepted = e.accepted.map((a) => a.text);
    const graded = validateAnswer({
      input: accepted[0]!,
      accepted,
      profile,
      strictness: {},
      asBaseLanguage: e.direction === 'targetToBase',
    });
    const outcome = 'outcome' in graded ? graded.outcome : 'correct';
    const perItem = attributeItemOutcomes({
      exercise: e,
      learningItems: lesson.learningItems,
      formTexts,
      result: { outcome },
      profile,
    });
    expect(perItem.length, e.exerciseId).toBeGreaterThan(0);
    expect(perItem.map((o) => o.learningItemId)).toEqual(e.practises);
    session = session.submit(e.exerciseId, outcome === 'incorrect' ? 'correct' : outcome);
    answers++;
  }
  expect(session.isComplete()).toBe(true);
  expect(answers).toBeGreaterThan(0);
  return { built, items, courseDir, check: checked };
}

describe('the synthetic-language proof (T185; SC-023, FR-051)', () => {
  it('zz-synthetic, then a second synthetic language added as data only', async () => {
    const before = execFileSync('git', ['status', '--porcelain'], { cwd: repoRoot }).toString();
    const root = contentRoot();

    // 1. The complete zz-synthetic bundle: a stub validator, shadow policy, no speech, resources.
    const zz = loadBundle(root, 'zz-synthetic', { registry });
    expect(zz.ok).toBe(true);
    if (zz.ok) {
      expect(zz.value.validators.validators.map((v) => v.adapter)).toEqual(['stub']);
      expect(
        Object.values(zz.value.approvalPolicy.contentTypes).every((e) => e.mode === 'shadow'),
      ).toBe(true);
      expect(zz.value.speech.source).toBe('none');
      expect(zz.value.resources.resources.map((r) => r.audit.status)).toEqual(['cleared']);
    }
    // 2–5 for zz-synthetic. The build ran checkCurriculum: moving a use ahead of its introduction
    // is refused (checked by the content-verify fixture tests); here a clean build is required.
    await proveCourse(root, 'zz-synthetic-dev', 'zz-synthetic');

    // 6. Add a second synthetic language in the temporary root, as data only.
    const added = await languageAddCommand.run(
      { code: 'zz-second', synthetic: true, content: root, docs: path.join(root, 'docs') },
      { repoRoot, env: {}, homeDir: root },
    );
    expect(added.errors).toEqual([]);
    const lang = path.join(root, 'languages', 'zz-second');
    // Fill the profile from the fixture (zz-synthetic's, under the new code) and copy the bundle's
    // other data; date the policy before the fixture approvals.
    write(path.join(lang, 'profile.json'), {
      ...read<Json>(path.join(root, 'languages/zz-synthetic/profile.json')),
      languageCode: 'zz-second',
    });
    for (const f of ['speech.json', 'tts.json']) {
      write(path.join(lang, f), {
        ...read<Json>(path.join(root, 'languages/zz-synthetic', f)),
        languageCode: 'zz-second',
      });
    }
    write(
      path.join(lang, 'resources.json'),
      read(path.join(root, 'languages/zz-synthetic/resources.json')),
    );
    write(path.join(lang, 'validators.json'), {
      validators: [
        {
          id: 'fixture-check',
          adapter: 'fixture-check',
          contentTypes: ['text'],
          weight: 1,
          options: { failContains: 'FAIL' },
          resources: ['zz-synthetic-corpus'],
        },
      ],
    });
    const log = read<Json[]>(path.join(lang, 'policy-changelog.json')).map((c) => ({
      ...c,
      at: '2026-11-01T00:00:00Z',
    }));
    write(path.join(lang, 'policy-changelog.json'), log);

    // Copy the fixture course under the new language: only data changes.
    const src = path.join(root, 'fixtures/zz-synthetic-dev');
    const dst = path.join(root, 'fixtures/zz-second-dev');
    cpSync(src, dst, { recursive: true });
    const course = read(path.join(dst, 'course.json'));
    write(path.join(dst, 'course.json'), {
      ...course,
      courseId: 'zz-second-dev',
      targetLanguage: 'zz-second',
    });
    const relabel = (i: ContentItem): ContentItem =>
      i.languageCode !== 'zz-synthetic'
        ? i
        : ({
            ...i,
            languageCode: 'zz-second',
            approval: {
              ...i.approval,
              policy: { ...i.approval.policy!, policyId: 'zz-second.approval' },
            },
          } as ContentItem);
    write(
      path.join(dst, 'items.json'),
      read<ContentItem[]>(path.join(dst, 'items.json')).map(relabel),
    );
    await proveCourse(root, 'zz-second-dev', 'zz-second');

    // 7. Finer content types as data: text.word automated (with evidence meeting its bar), and
    //    text.sentence human. Words are the single-word target items; the rest are sentences.
    const policyFile = path.join(lang, 'approval-policy.json');
    const policy = read(policyFile);
    const bar = { minAgreement: 0.9, minSample: 10, maxFalseApprove: 0.05, auditWindow: 20 };
    const word = { mode: 'auto_with_audit', threshold: 0.9, auditRate: 0.2, bar };
    const sentence = { mode: 'human', threshold: 0.9, bar };
    write(policyFile, {
      ...policy,
      version: 2,
      contentTypes: { ...policy.contentTypes, 'text.word': word, 'text.sentence': sentence },
    });
    const evidence = {
      reportId: 'report-fixture-1',
      window: { from: '2026-11-02T00:00:00Z', to: '2026-11-20T00:00:00Z' },
      threshold: 0.9,
      sampleSize: 50,
      agreement: 0.98,
      falseApproveRate: 0.01,
      perCheck: {},
    };
    const v2 = (contentType: string, entry: Json, to: string, ev: Json | null) => ({
      ...log[0],
      changeId: `zz-second.v2.${contentType}`,
      at: '2026-11-21T00:00:00Z',
      policyVersion: 2,
      contentType,
      from: null,
      to,
      entry,
      reason: 'manual',
      rationale: 'T185: finer content types as data',
      evidence: ev,
    });
    write(path.join(lang, 'policy-changelog.json'), [
      ...log,
      v2('text.word', word, 'auto_with_audit', evidence),
      v2('text.sentence', sentence, 'human', null),
    ]);

    // Tag the course's target text items and re-date their approvals under version 2.
    const isWord = (i: ContentItem) => /^zz\.w[A-H]$/.test(i.itemId);
    const tag = (i: ContentItem): ContentItem => {
      if (i.languageCode !== 'zz-second') return i;
      if (i.kind !== 'text') {
        // Audio and images keep their type; their approvals move to version 2 as well.
        return {
          ...i,
          approval: {
            ...i.approval,
            approvedAt: '2026-11-22T00:00:00Z',
            policy: { ...i.approval.policy!, policyVersion: 2 },
          },
        } as ContentItem;
      }
      const contentType = isWord(i) ? 'text.word' : 'text.sentence';
      return {
        ...i,
        contentType,
        approval: {
          ...i.approval,
          approvedAt: '2026-11-22T00:00:00Z',
          policy: {
            policyId: 'zz-second.approval',
            policyVersion: 2,
            contentType,
            mode: contentType === 'text.word' ? 'auto_with_audit' : 'human',
          },
        },
      } as ContentItem;
    };
    const tagged = read<ContentItem[]>(path.join(dst, 'items.json')).map(tag);
    write(path.join(dst, 'items.json'), tagged);

    const fine = await check(root, 'zz-second', tagged);
    expect(fine.r.errors).toEqual([]);
    const words = tagged.filter((i) => i.contentType === 'text.word').map((i) => i.itemId);
    expect(fine.autoApproved.sort()).toEqual(words.sort());
    expect(fine.autoApproved.some((id) => !isWord(tagged.find((i) => i.itemId === id)!))).toBe(
      false,
    );
    // Both types pack.
    await proveCourse(root, 'zz-second-dev', 'zz-second');

    // An item tagged with an undeclared type is refused, by check and by the build.
    const phrase = tagged.map((i) =>
      i.itemId === 'zz.p1'
        ? ({
            ...i,
            contentType: 'text.phrase',
            approval: {
              ...i.approval,
              policy: { ...i.approval.policy!, contentType: 'text.phrase' },
            },
          } as ContentItem)
        : i,
    );
    write(path.join(dst, 'items.json'), phrase);
    const refused = await check(root, 'zz-second', phrase);
    expect(refused.r.errors).toContainEqual(
      expect.objectContaining({ code: 'UNDECLARED_CONTENT_TYPE', itemId: 'zz.p1' }),
    );
    const badBuild = await buildPacks({
      courseDir: dst,
      outDir: mkdtempSync(path.join(tmpdir(), 'soro-e2e-bad-')),
      env: 'dev',
      signingKey: key,
      contentRoot: root,
      fixturesRoot: path.join(root, 'fixtures'),
      registry,
    });
    expect(badBuild.ok).toBe(false);

    // Nothing outside the temporary root changed.
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: repoRoot }).toString()).toBe(
      before,
    );
    expect(readdirSync(path.join(repoRoot, 'content/languages'))).not.toContain('zz-second');
  });
});
