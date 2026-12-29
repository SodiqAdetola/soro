// Spec 002 T084 (SC-005; FR-030; research D13): the design operations. Approving matches
// `soro spine approve` and `soro plan approve` (with `--by` the caller); the views say whether each
// part is approved as it stands and, from the private repository's git history, what changed
// since its last approval.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CoursePlan, Spine } from '@soro/content-schema';
import { designCommands } from '../../src/commands/design.ts';
import { diffParts } from '../../src/console-server/ops/design.ts';
import { planFixture, planSpine } from '../helpers/design.ts';
import { maintainerToken, reviewerToken } from './auth-fixtures.ts';
import { parity } from './parity.ts';

const COURSE = 'zz-from-en-test';
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd, stdio: 'pipe' },
  );

/** A private content repository with a spine and one course plan, committed. */
function privateRepo() {
  const priv = mkdtempSync(path.join(tmpdir(), 'soro-private-'));
  const courses = path.join(priv, 'content/courses');
  const spineFile = path.join(priv, 'content/spine/spine.json');
  const courseDir = path.join(courses, COURSE);
  mkdirSync(path.dirname(spineFile), { recursive: true });
  mkdirSync(courseDir, { recursive: true });
  writeFileSync(spineFile, JSON.stringify(planSpine('zz'), null, 2));
  writeFileSync(path.join(courseDir, 'plan.json'), JSON.stringify(planFixture('zz'), null, 2));
  writeFileSync(
    path.join(courseDir, 'course.json'),
    JSON.stringify({
      courseId: COURSE,
      targetLanguage: 'zz-synthetic',
      baseLanguage: 'en',
      version: '0.1.0',
      sections: [],
    }),
  );
  git(priv, 'init', '-q');
  git(priv, 'add', '-A');
  git(priv, 'commit', '-q', '-m', 'design');
  return { priv, courses, spineFile, planFile: path.join(courseDir, 'plan.json') };
}

const commands = () => designCommands(() => new Date('2026-12-27T12:00:00Z'));
const read = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

describe('design operations', () => {
  it('approving a spine section matches soro spine approve, as the caller', async () => {
    const roots: { courses: string }[] = [];
    const spineId = planSpine('zz').sections[0]!.spineSectionId;
    const r = await parity({
      argv: ['spine', 'approve', '--section', spineId, '--by', 'rev-owner'],
      request: {
        method: 'POST',
        path: '/design/approve',
        body: { kind: 'spineSection', id: spineId },
      },
      commands,
      setup: () => {
        const p = privateRepo();
        roots.push({ courses: p.courses });
        return { courses: p.courses };
      },
      token: maintainerToken,
    });
    expect(r.cli.outcome.ok).toBe(true);
    expect(r.bridge.outcome.ok).toBe(true);
    const approvals = roots.map(
      (x) => read<Spine>(path.join(x.courses, '../spine/spine.json')).sections[0]!.approvals,
    );
    expect(approvals[1]).toEqual(approvals[0]);
    expect(approvals[0]![0]).toMatchObject({ approvedBy: 'rev-owner' });
  });

  it('a refused approval carries the command’s refusal (the spine is not approved yet)', async () => {
    const sectionId = planFixture('zz').sections[0]!.sectionId;
    const r = await parity({
      argv: ['plan', 'approve', '--course', COURSE, '--section', sectionId, '--by', 'rev-owner'],
      request: {
        method: 'POST',
        path: '/design/approve',
        body: { kind: 'planSection', courseId: COURSE, id: sectionId },
      },
      commands,
      setup: () => ({ courses: privateRepo().courses }),
      token: maintainerToken,
    });
    expect(r.cli.outcome.ok).toBe(false);
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
  });

  it('the spine view: never approved, approved as it stands, then changed since, with what changed', async () => {
    const p = privateRepo();
    const backend = await import('./bridge.ts');
    const { fakeSupabase, USERS } = await import('./auth-fixtures.ts');
    const { OPERATIONS } = await import('../../src/console-server/routes.ts');
    const be = fakeSupabase(USERS);
    const api = backend.testApi({
      fetch: be.fetchFn,
      commands: commands(),
      operations: OPERATIONS,
      roots: { courses: p.courses },
    });
    type View = {
      kind: string;
      id: string;
      approvedAsItStands: boolean;
      changedSince?: { path: string; before?: unknown; after?: unknown }[];
    };
    const views = async () =>
      backend.outcomeOf(await api('GET', '/design/spine', maintainerToken)).data as View[];
    const first = planSpine('zz').sections[0]!.spineSectionId;
    expect((await views()).find((v) => v.id === first)).toMatchObject({
      kind: 'spineSection',
      approvedAsItStands: false,
    });
    expect(
      backend.outcomeOf(
        await api('POST', '/design/approve', maintainerToken, { kind: 'spineSection', id: first }),
      ).ok,
    ).toBe(true);
    expect((await views()).find((v) => v.id === first)).toMatchObject({ approvedAsItStands: true });
    git(p.priv, 'commit', '-qam', 'approved');
    const spine = read<Spine>(p.spineFile);
    const before = spine.sections[0]!.units[0]!.canDo;
    spine.sections[0]!.units[0]!.canDo = 'Can greet a neighbour.';
    writeFileSync(p.spineFile, JSON.stringify(spine, null, 2));
    const changed = (await views()).find((v) => v.id === first)!;
    expect(changed.approvedAsItStands).toBe(false);
    expect(changed.changedSince).toEqual([
      { path: 'units[0].canDo', before, after: 'Can greet a neighbour.' },
    ]);
    expect((await api('GET', '/design/spine', reviewerToken)).status).toBe(403);
  });

  it('the plan view lists its sections and the names list', async () => {
    const p = privateRepo();
    const plan = read<CoursePlan>(p.planFile);
    writeFileSync(p.planFile, JSON.stringify({ ...plan, personalNames: { names: ['Ade'] } }));
    const backend = await import('./bridge.ts');
    const { fakeSupabase, USERS } = await import('./auth-fixtures.ts');
    const { OPERATIONS } = await import('../../src/console-server/routes.ts');
    const api = backend.testApi({
      fetch: fakeSupabase(USERS).fetchFn,
      commands: commands(),
      operations: OPERATIONS,
      roots: { courses: p.courses },
    });
    const views = backend.outcomeOf(await api('GET', `/design/plans/${COURSE}`, maintainerToken))
      .data as { kind: string }[];
    expect(views.map((v) => v.kind)).toEqual([...plan.sections.map(() => 'planSection'), 'names']);
  });

  it('diffParts lists changed fields by JSON path and ignores approvals', () => {
    expect(
      diffParts({ a: 1, b: { c: 2 }, approvals: [1] }, { a: 1, b: { c: 3 }, d: 4, approvals: [] }),
    ).toEqual([
      { path: 'b.c', before: 2, after: 3 },
      { path: 'd', after: 4 },
    ]);
  });
});
