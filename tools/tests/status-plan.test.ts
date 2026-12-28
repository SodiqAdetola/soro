// Spec 002 (US3, US4; FR-010, FR-012): `soro status` for a course that has not been generated yet
// lists its approved plan's units, so they can be drafted from the dashboard. Each plan unit is in
// plan order with its can-do as the title, `generated: false` until `soro course generate` puts it
// in course.json, and its section approved only when approved as it stands with its spine section
// (the check `soro draft` makes). Units already generated keep their status. Each unit carries its
// section's CEFR level: the spine section's for a plan unit, course.json's for a generated one.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { designHash, type CoursePlan } from '@soro/content-schema';
import { main } from '../src/cli.ts';
import { courseInitCommand } from '../src/commands/course-init.ts';
import { designCommands } from '../src/commands/design.ts';
import { statusCommand } from '../src/commands/status.ts';
import type { Command, Context } from '../src/lib/command.ts';
import { contentHandler } from './console-server/content-backend.ts';
import { tempRepo } from './helpers/ai.ts';
import { planFixture, planSpine } from './helpers/design.ts';
import { backendEnv, captureIo, fakeBackend } from './helpers/fake-backend.ts';

const COURSE = 'yo-from-en-test';
const design = designCommands(() => new Date('2026-12-27T12:00:00Z'));
const run = (name: string, values: Record<string, string | boolean>, ctx: Context) =>
  (design.find((c) => c.name === name) as Command).run(values, ctx);

type Unit = {
  unitId: string;
  title: string;
  sectionId: string;
  sectionApproved: boolean;
  sectionLevel?: string;
  generated: boolean;
  ready: boolean;
  sentencePlan?: { target: number; enough: number };
  counts: Record<'items' | 'sentences' | 'clips', Record<string, number>>;
};

/** A private repository with the spine and a plan whose first section only is approved, and the
 * seed course.json from `soro course init`. */
async function planOnlyCourse() {
  const repo = tempRepo();
  const priv = mkdtempSync(path.join(tmpdir(), 'soro-content-'));
  const courses = path.join(priv, 'content/courses');
  const spineFile = path.join(priv, 'content/spine/spine.json');
  const planFile = path.join(courses, COURSE, 'plan.json');
  mkdirSync(path.dirname(spineFile), { recursive: true });
  mkdirSync(path.dirname(planFile), { recursive: true });
  writeFileSync(spineFile, JSON.stringify(planSpine('yo'), null, 2));
  writeFileSync(planFile, JSON.stringify(planFixture('yo'), null, 2));
  const ctx: Context = { repoRoot: repo, env: { SORO_COURSES_ROOT: courses }, homeDir: priv };
  for (const id of ['yosp.s1', 'yosp.s2']) {
    expect((await run('spine approve', { section: id, by: 'rev-yo-01' }, ctx)).ok).toBe(true);
  }
  expect((await run('spine approve', { settings: true, by: 'rev-yo-01' }, ctx)).ok).toBe(true);
  expect(
    (await run('plan approve', { course: COURSE, section: 's1', by: 'rev-yo-01' }, ctx)).ok,
  ).toBe(true);
  expect((await courseInitCommand.run({ courseId: COURSE }, ctx)).ok).toBe(true);
  return { repo, priv, courses, courseFile: path.join(courses, COURSE, 'course.json'), planFile };
}

async function status(c: Awaited<ReturnType<typeof planOnlyCourse>>) {
  const be = fakeBackend(contentHandler([]));
  const io = captureIo();
  const code = await main(
    ['status', '--course', COURSE, '--json'],
    { repoRoot: c.repo, env: { ...backendEnv, SORO_COURSES_ROOT: c.courses }, homeDir: c.priv },
    io.io,
    [statusCommand(be.fetchFn)],
  );
  return { code, data: io.last().data as { courseId: string; units: Unit[] } };
}

describe('soro status: a course not generated yet', () => {
  it('lists the plan’s units in plan order, not generated, with their sections’ approval', async () => {
    const c = await planOnlyCourse();
    const { code, data } = await status(c);
    expect(code).toBe(0);
    expect(data.courseId).toBe(COURSE);
    // How many sentences each plan unit should have: the shared default (2026-12-28).
    expect(data.units.map((u) => u.sentencePlan)).toEqual(
      data.units.map(() => ({ target: 24, enough: 22 })),
    );
    expect(
      data.units.map(({ unitId, title, sectionId, sectionApproved, generated, ready }) => ({
        unitId,
        title,
        sectionId,
        sectionApproved,
        generated,
        ready,
      })),
    ).toEqual([
      {
        unitId: 'u1',
        title: 'Can do test task 1.',
        sectionId: 's1',
        sectionApproved: true,
        generated: false,
        ready: false,
      },
      {
        unitId: 'u2',
        title: 'Can do test task 2.',
        sectionId: 's1',
        sectionApproved: true,
        generated: false,
        ready: false,
      },
      {
        unitId: 'u3',
        title: 'Can do test task 3.',
        sectionId: 's2',
        sectionApproved: false,
        generated: false,
        ready: false,
      },
    ]);
    const u1 = data.units[0]!;
    for (const k of ['items', 'sentences', 'clips'] as const) {
      expect(Object.values(u1.counts[k]).every((n) => n === 0)).toBe(true);
    }
  });

  it('gives each plan unit its spine section’s CEFR level', async () => {
    const c = await planOnlyCourse();
    const { data } = await status(c);
    expect(data.units.map((u) => [u.unitId, u.sectionLevel])).toEqual([
      ['u1', 'A1'],
      ['u2', 'A1'],
      ['u3', 'A2'],
    ]);
  });

  it('leaves the level out when the spine cannot be read', async () => {
    const c = await planOnlyCourse();
    writeFileSync(path.join(c.priv, 'content/spine/spine.json'), '{}');
    const { data } = await status(c);
    expect(data.units.every((u) => u.sectionLevel === undefined)).toBe(true);
  });

  it('counts a plan unit’s drafted learning items (the newest run), before generation', async () => {
    const c = await planOnlyCourse();
    const dir = path.join(path.dirname(c.courses), 'drafts', COURSE);
    mkdirSync(dir, { recursive: true });
    const run = (runId: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
      runId,
      task: 'draft.item',
      unitId: 'u1',
      createdAt,
      items: [{ itemId: `${runId}.form` }, { itemId: `${runId}.meaning` }],
      learningItems: [
        {
          learningItemId: 'li.x',
          kind: 'word',
          unitId: 'u1',
          formItemIds: [`${runId}.form`],
          meaningItemId: `${runId}.meaning`,
        },
      ],
      sentences: [],
      ...extra,
    });
    writeFileSync(path.join(dir, 'r1.json'), JSON.stringify(run('r1', '2026-12-27T19:59:58Z')));
    writeFileSync(path.join(dir, 'r2.json'), JSON.stringify(run('r2', '2026-12-27T20:04:45Z')));
    const { data } = await status(c);
    const u1 = data.units.find((u) => u.unitId === 'u1')!;
    // One learning item (r2 replaces r1), not yet submitted, so counted as drafted.
    expect(u1.counts.items).toMatchObject({ drafted: 1, inReview: 0 });
    expect(u1.generated).toBe(false);
  });

  it('a section edited since its approval is not approved as it stands', async () => {
    const c = await planOnlyCourse();
    const plan = JSON.parse(readFileSync(c.planFile, 'utf8')) as CoursePlan;
    plan.sections[0]!.units[0]!.canDo = 'Can do something else.';
    writeFileSync(c.planFile, JSON.stringify(plan, null, 2));
    const { data } = await status(c);
    expect(data.units.find((u) => u.unitId === 'u1')).toMatchObject({
      title: 'Can do something else.',
      sectionApproved: false,
    });
  });

  it('a generated unit keeps its course status; the plan’s other units follow in plan order', async () => {
    const c = await planOnlyCourse();
    const plan = JSON.parse(readFileSync(c.planFile, 'utf8')) as CoursePlan;
    const s1 = plan.sections[0]!;
    const course = JSON.parse(readFileSync(c.courseFile, 'utf8')) as Record<string, unknown>;
    // As `soro course generate` records a section: the design it was generated from.
    course.sections = [
      {
        sectionId: 's1',
        order: 1,
        cefrLevel: 'A1',
        designHash: designHash(s1),
        units: s1.units.map((u, i) => ({ unitId: u.unitId, order: i + 1, lessons: [] })),
      },
    ];
    writeFileSync(c.courseFile, JSON.stringify(course, null, 2));
    const { data } = await status(c);
    expect(
      data.units.map((u) => [u.unitId, u.generated, u.sectionApproved, u.sectionLevel]),
    ).toEqual([
      ['u1', true, true, 'A1'],
      ['u2', true, true, 'A1'],
      ['u3', false, false, 'A2'],
    ]);
  });
});
