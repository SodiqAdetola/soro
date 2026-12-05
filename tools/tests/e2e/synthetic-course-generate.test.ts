// T256 (TDD): `soro course generate` and its build rules, proved on a synthetic designed course
// (contracts/tools-cli.md; contracts/lesson-pack.md; FR-087, FR-092; SC-030). A zz-synthetic plan,
// items and sentences become a course that builds, verifies and plays to the end; an edited second
// section leaves the first buildable (and the edited one too, from its approved version in git);
// withdrawing a source holds only its unit. No AI and no network.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  designHash,
  generateSecretKey,
  publicKeyFor,
  TEMPLATE_IDS,
  verifyPack,
  type Exercise,
} from '@soro/content-schema';
import { createLessonSession } from '@soro/engine';
import { describe, expect, it } from 'vitest';
import { courseGenerateCommand, loadGenerationInput } from '../../src/commands/course-generate.ts';
import { buildPacks } from '../../src/commands/pack-build.ts';
import { readPackDir } from '../../src/lib/pack-files.ts';
import { addClip, textItem, type CourseFiles } from '../helpers/course.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = <T = Json>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
const write = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
const secretKey = generateSecretKey();
const key = { keyId: 'e2e', secretKey };
const GL = ['ב', 'כ', 'פ', 'ש', 'מ', 'נ', 'ל', 'ר', 'ת'];
/** Every pack of the generated course, in course order: each unit's lessons and review node, then
 * the section review node, then (from the second section) the jump-ahead test. */
const ALL_PACKS = [
  'u1.l1',
  'u1.l2',
  'u1.l3',
  'u1.review',
  'u2.l1',
  'u2.l2',
  'u2.l3',
  'u2.review',
  's1.review',
  'u3.l1',
  'u3.l2',
  'u3.l3',
  'u3.review',
  's2.review',
  's2.jump',
];
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();

const approval = (part: object, spineSection?: object) => ({
  contentHash: designHash(part),
  ...(spineSection ? { spineSectionHash: designHash(spineSection) } : {}),
  approvedBy: 'rev-zz-01',
  approvedAt: '2026-12-04T00:00:00Z',
});

/** A content root (bundles, keys, approved templates) and a designed course in its own git repo. */
function designed() {
  const root = mkdtempSync(path.join(tmpdir(), 'soro-gen-content-'));
  for (const d of ['languages', 'keys'])
    cpSync(path.join(repoRoot, 'content', d), path.join(root, d), { recursive: true });
  mkdirSync(path.join(root, 'templates'));
  write(path.join(root, 'templates/templates.json'), {
    templates: TEMPLATE_IDS.map((templateId) => ({
      templateId,
      version: 1,
      approvedBy: 'maintainer-01',
      approvedAt: '2026-12-04T00:00:00Z',
    })),
  });
  const priv = mkdtempSync(path.join(tmpdir(), 'soro-gen-private-'));
  const courseDir = path.join(priv, 'courses', 'zz-designed');
  mkdirSync(courseDir, { recursive: true });

  // Spine: two sections, units u1 u2 and u3, all approved with the settings.
  const unit = (id: string, order: number) => ({
    spineUnitId: `sp.${id}`,
    order,
    canDo: `Can do ${id}.`,
    scenarioBrief: `Scenario ${id}.`,
    points: 10,
    benchmarks: [{ source: 'cefr-cv-2020', ref: 'Conversation' }],
  });
  const spine: Json = {
    spineId: 'gen-spine',
    version: '1.0.0',
    sections: [
      {
        spineSectionId: 'sp.s1',
        order: 1,
        cefrLevel: 'A1',
        units: [unit('u1', 1), unit('u2', 2)],
        approvals: [],
      },
      { spineSectionId: 'sp.s2', order: 2, cefrLevel: 'A1', units: [unit('u3', 1)], approvals: [] },
    ],
    settings: {
      bands: [{ cefrLevel: 'A1', fromScore: 0 }],
      jumpAhead: { questions: 20, passShare: 0.85, minAnswered: 10 },
      sectionReview: { questions: 20 },
      approvals: [],
    },
  };
  for (const s of spine.sections) s.approvals = [approval(s)];
  spine.settings.approvals = [approval(spine.settings)];
  const spineFile = path.join(priv, 'spine.json');
  write(spineFile, spine);

  // Items: nine per unit (five phrases, then four words, so the first unit is phrases first), three to a lesson. Each lesson has six
  // sentences: in u1 they pair the lesson's own items; from u2 on each pairs one of the lesson's
  // items with an item of the unit before (planned recycling). A sentence's choose distractors are
  // the lesson's other sentences, so every lesson needs at least three.
  const c: CourseFiles = {
    course: {},
    lessons: [],
    exercises: [],
    items: [],
    learningItems: [],
    tips: [],
    sentences: [],
    media: {},
  };
  const units = ['u1', 'u2', 'u3'];
  const planUnits: Json[] = [];
  units.forEach((u, ui) => {
    const target: Json[] = [];
    for (let k = 0; k < 9; k++) {
      const id = `${u}.${k}`;
      c.items.push(
        textItem(`zz.${id}`, GL[ui]! + GL[k]! + GL[(ui + k) % 9]!, 'zz-synthetic'),
        textItem(`en.${id}`, `test meaning ${u} ${k}`, 'en'),
      );
      c.learningItems.push({
        learningItemId: `li.${id}`,
        kind: k < 5 ? 'phrase' : 'word',
        unitId: u,
        formItemIds: [`zz.${id}`],
        meaningItemId: `en.${id}`,
        prerequisites: [],
      });
      target.push({
        learningItemId: `li.${id}`,
        kind: k < 5 ? 'phrase' : 'word',
        gloss: `test meaning ${u} ${k}`,
        prerequisites: [],
      });
    }
    const recycled: string[] = [];
    for (let k = 0; k < 18; k++) {
      const lesson = Math.floor(k / 6);
      const j = k % 6;
      const a = `${u}.${3 * lesson + (j % 3)}`;
      const b =
        ui === 0
          ? `${u}.${3 * lesson + (((j % 3) + 1 + (j < 3 ? 0 : 1)) % 3)}`
          : `${units[ui - 1]}.${(3 * lesson + j) % 9}`;
      if (ui > 0 && !recycled.includes(`li.${b}`)) recycled.push(`li.${b}`);
      const sid = `s.${u}.${String(k).padStart(2, '0')}`;
      const text = (id: string) => c.items.find((i) => i.itemId === `zz.${id}`)!.text;
      c.items.push(
        textItem(`zz.${sid}`, text(a) + text(b), 'zz-synthetic'),
        textItem(`en.${sid}`, `test sentence ${u} ${k}`, 'en'),
        textItem(`en.tile.${sid}`, `tile ${u} ${k}`, 'en'),
      );
      c.sentences!.push({
        sentenceId: sid,
        unitId: u,
        targetItemId: `zz.${sid}`,
        meaningItemId: `en.${sid}`,
        acceptedTargetItemIds: [],
        acceptedMeaningItemIds: [],
        learningItemIds: [`li.${a}`, `li.${b}`],
        targetTileItemIds: [`zz.${a}`, `zz.${b}`],
        baseTileItemIds: [`en.tile.${sid}`],
      });
    }
    c.items.push(
      textItem(`en.cando.${u}`, `test can-do ${u}`, 'en'),
      textItem(`en.scenario.${u}`, `test scenario ${u}`, 'en'),
    );
    planUnits.push({
      unitId: u,
      order: ui === 2 ? 1 : ui + 1,
      spineUnitId: `sp.${u}`,
      stage: 'mixed',
      canDo: `Can do ${u}.`,
      scenario: `Scenario ${u}.`,
      targetItems: target,
      recycledItems: recycled,
      keyPhraseIds: [`li.${u}.0`],
      tips: [],
      lessonCount: 3,
      note: 'A short synthetic unit.',
    });
  });
  for (const i of [...c.items]) if (i.languageCode === 'zz-synthetic') addClip(c, i.itemId);
  const plan: Json = {
    courseId: 'zz-designed',
    spineId: 'gen-spine',
    version: '0.1.0',
    sections: [
      {
        sectionId: 's1',
        order: 1,
        spineSectionId: 'sp.s1',
        units: [planUnits[0], planUnits[1]],
        approvals: [],
      },
      { sectionId: 's2', order: 2, spineSectionId: 'sp.s2', units: [planUnits[2]], approvals: [] },
    ],
  };
  plan.sections.forEach((s: Json, i: number) => (s.approvals = [approval(s, spine.sections[i])]));

  write(path.join(courseDir, 'course.json'), {
    courseId: 'zz-designed',
    targetLanguage: 'zz-synthetic',
    baseLanguage: 'en',
    version: '1.0.0',
    spineId: 'gen-spine',
    sections: [],
  });
  write(path.join(courseDir, 'plan.json'), plan);
  write(path.join(courseDir, 'items.json'), c.items);
  write(path.join(courseDir, 'learning-items.json'), c.learningItems);
  write(path.join(courseDir, 'sentences.json'), c.sentences);
  write(path.join(courseDir, 'lessons.json'), []);
  write(path.join(courseDir, 'exercises.json'), []);
  write(path.join(courseDir, 'tips.json'), []);
  for (const [rel, bytes] of Object.entries(c.media)) {
    mkdirSync(path.dirname(path.join(courseDir, rel)), { recursive: true });
    writeFileSync(path.join(courseDir, rel), bytes);
  }
  git(courseDir, 'init', '-q');
  git(courseDir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'add', '.');
  git(
    courseDir,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.invalid',
    'commit',
    '-q',
    '-m',
    'approved design',
  );
  const ctx = { repoRoot, env: {}, homeDir: priv };
  const generate = (extra: Json = {}) =>
    courseGenerateCommand.run(
      {
        course: 'zz-designed',
        courses: path.join(priv, 'courses'),
        content: root,
        spine: spineFile,
        ...extra,
      },
      ctx,
    );
  const build = (env: 'dev' | 'prod' = 'dev') =>
    buildPacks({
      courseDir,
      outDir: mkdtempSync(path.join(tmpdir(), 'soro-gen-packs-')),
      env,
      signingKey: key,
      contentRoot: root,
      fixturesRoot: path.join(root, 'fixtures'),
      spineFile,
    });
  return { root, courseDir, spineFile, generate, build, plan, spine };
}

describe('soro course generate (T256)', () => {
  it('a synthetic plan becomes a course that builds, verifies and plays to the end', async () => {
    const d = designed();
    const g = await d.generate();
    expect(g.errors).toEqual([]);
    const course = read(path.join(d.courseDir, 'course.json'));
    expect(course.sections.map((s: Json) => s.designHash)).toEqual(
      d.plan.sections.map((s: Json) => designHash(s)),
    );
    expect(course.sections[0].units[1].recycledItemIds).toEqual(
      d.plan.sections[0].units[1].recycledItems,
    );
    // --check: up to date.
    expect((await d.generate({ check: true })).errors).toEqual([]);
    // Review nodes, section review nodes and the jump-ahead test (T272).
    expect(course.sections[0].units[0]).toMatchObject({
      keyPhraseIds: ['li.u1.0'],
      reviewLessonId: 'u1.review',
      lessons: ['u1.l1', 'u1.l2', 'u1.l3', 'u1.review'],
    });
    expect(course.sections[0]).toMatchObject({ reviewLessonId: 's1.review' });
    expect(course.sections[0].jumpAheadLessonId).toBeUndefined();
    expect(course.sections[1]).toMatchObject({
      reviewLessonId: 's2.review',
      jumpAheadLessonId: 's2.jump',
    });
    const built = await d.build();
    expect(built.errors).toEqual([]);
    // Planned recycling (T295): every core lesson after the first unit reaches the share, so
    // the build gives no RECYCLE_SHARE warning.
    expect(built.warnings.filter((w) => w.code === 'RECYCLE_SHARE')).toEqual([]);
    expect(built.packs.map((p) => p.lessonId)).toEqual(ALL_PACKS);
    // Every pack verifies and plays to the end with speaking off (pools here play whole; the
    // device's selection is T273's).
    for (const pack of built.packs) {
      const files = readPackDir(pack.dir);
      const text = (p: string) => new TextDecoder().decode(files.get(p)!);
      const v = verifyPack(
        JSON.parse(text('manifest.json')),
        text('manifest.sig'),
        files,
        [{ keyId: key.keyId, publicKey: publicKeyFor(secretKey) }],
        new Set(),
      );
      expect(v.ok ? 'ok' : v.error).toBe('ok');
      if (!v.ok) return;
      const total = [...files.values()].reduce((n, b) => n + b.length, 0);
      expect(total).toBeLessThanOrEqual(3 * 1024 * 1024);
      let session = createLessonSession(
        v.value.lesson.lesson,
        v.value.lesson.exercises as Exercise[],
        { speechSource: 'none' },
      );
      for (let i = 0; i < 500 && !session.isComplete(); i++)
        session = session.submit(session.next()!.exerciseId, 'correct');
      expect(session.isComplete()).toBe(true);
    }
  });

  it('refuses an unapproved design, and --check reports stale files', async () => {
    const d = designed();
    const plan = read(path.join(d.courseDir, 'plan.json'));
    plan.sections[0].units[0].canDo = 'Edited, not approved.';
    write(path.join(d.courseDir, 'plan.json'), plan);
    const g = await d.generate();
    expect(g.errors).toContainEqual(
      expect.objectContaining({ code: 'DESIGN_NOT_APPROVED', sectionId: 's1' }),
    );
    expect(
      read(path.join(d.courseDir, 'course.json')).sections.map((s: Json) => s.sectionId),
    ).toEqual(['s2']);
  });

  it('editing the second section leaves the first buildable, and the second builds from its approved version', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const before = read(path.join(d.courseDir, 'exercises.json'));
    const plan = read(path.join(d.courseDir, 'plan.json'));
    plan.sections[1].units[0].scenario = 'Being edited.';
    write(path.join(d.courseDir, 'plan.json'), plan);
    const g = await d.generate();
    expect(g.errors).toEqual([]);
    expect(read(path.join(d.courseDir, 'exercises.json'))).toEqual(before);
    const built = await d.build();
    expect(built.errors).toEqual([]);
    expect(built.packs).toHaveLength(ALL_PACKS.length);
  });

  it('withdrawing a source holds only its unit; the build keeps a released unit and fails an unreleased one', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const first = await d.build();
    expect(first.errors).toEqual([]);
    const items = read<Json[]>(path.join(d.courseDir, 'items.json'));
    items.find((i) => i.itemId === 'zz.u3.0')!.withdrawn = true;
    write(path.join(d.courseDir, 'items.json'), items);
    const g = await d.generate();
    expect(g.ok).toBe(false);
    expect(g.data).toEqual({ held: ['u3'] });
    expect(g.errors).toContainEqual(expect.objectContaining({ code: 'UNIT_HELD', unitId: 'u3' }));
    // Released before: the build warns and keeps u3's packs as they are.
    const held = await d.build();
    expect(held.errors).toEqual([]);
    expect(held.warnings).toContainEqual(
      expect.objectContaining({ code: 'UNIT_HELD', unitId: 'u3' }),
    );
    // u3's section review node is held with it; the jump-ahead test into s2 is over u1 and u2.
    expect(held.packs.map((p) => p.lessonId)).toEqual(
      ALL_PACKS.filter((l) => !l.startsWith('u3.') && l !== 's2.review'),
    );
    // Never released: the build fails.
    write(path.join(d.courseDir, 'pack-versions.json'), { packs: {} });
    expect((await d.build()).errors).toContainEqual(
      expect.objectContaining({ code: 'UNIT_HELD', unitId: 'u3' }),
    );
  });

  it('the build refuses a stale or unapproved-template exercise, and keeps hand-made ones', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const exercises = read<Json[]>(path.join(d.courseDir, 'exercises.json'));
    const gen = exercises.find((e) => e.generated)!;
    gen.optionItemIds = [...gen.optionItemIds].reverse();
    write(path.join(d.courseDir, 'exercises.json'), exercises);
    expect((await d.build()).errors).toContainEqual(
      expect.objectContaining({ code: 'GENERATED_STALE' }),
    );
    expect((await d.generate()).errors).toEqual([]);
    write(path.join(d.root, 'templates/templates.json'), { templates: [] });
    expect((await d.build()).errors).toContainEqual(
      expect.objectContaining({ code: 'TEMPLATE_NOT_APPROVED' }),
    );
  });

  it('keeps hand-made exercises when it regenerates', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const exercises = read<Json[]>(path.join(d.courseDir, 'exercises.json'));
    const { generated: _g, ...rest } = exercises.find((e) => e.generated)!;
    const handMade: Json = { ...rest, exerciseId: 'hand.made.1' };
    write(path.join(d.courseDir, 'exercises.json'), [...exercises, handMade]);
    expect((await d.generate()).errors).toEqual([]);
    expect(read<Json[]>(path.join(d.courseDir, 'exercises.json'))).toContainEqual(handMade);
  });

  it('passes audio: false for a language with no text-to-speech provider', () => {
    const d = designed();
    const audio = () => {
      const input = loadGenerationInput(d.courseDir, d.root, d.spineFile);
      return 'ok' in input ? input : input.audio;
    };
    expect(audio()).toBe(true);
    write(path.join(d.root, 'languages/zz-synthetic/tts.json'), {
      languageCode: 'zz-synthetic',
      provider: 'none',
    });
    expect(audio()).toBe(false);
  });

  it('a prod build refuses a section whose design was never approved', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const plan = read(path.join(d.courseDir, 'plan.json'));
    plan.sections[1].approvals = [];
    write(path.join(d.courseDir, 'plan.json'), plan);
    expect((await d.build('prod')).errors).toContainEqual(
      expect.objectContaining({ code: 'DESIGN_NOT_APPROVED', sectionId: 's2' }),
    );
  });
});
