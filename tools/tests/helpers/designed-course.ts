// The designed zz-synthetic course of T256 and T272: a content root, a spine, a two-section plan
// with approved designs, items, sentences and clips, in its own git repository. Shared by the
// generate and speaking-off end-to-end tests. No AI and no network.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { designHash, generateSecretKey, TEMPLATE_IDS } from '@soro/content-schema';
import { courseGenerateCommand } from '../../src/commands/course-generate.ts';
import { buildPacks } from '../../src/commands/pack-build.ts';
import { addClip, textItem, type CourseFiles } from './course.ts';

export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const repoRoot = path.resolve(import.meta.dirname, '../../..');
export const read = <T = Json>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
export const write = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
export const secretKey = generateSecretKey();
export const key = { keyId: 'e2e', secretKey };
const GL = ['ב', 'כ', 'פ', 'ש', 'מ', 'נ', 'ל', 'ר', 'ת'];
/** Every pack of the generated course, in course order: each unit's lessons and review node, then
 * the section review node, then (from the second section) the jump-ahead test. */
export const ALL_PACKS = [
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
export function designed() {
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
