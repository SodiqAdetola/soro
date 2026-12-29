// T264 (TDD): `soro spine check|approve` and `soro plan check|approve` (contracts/tools-cli.md;
// data-model.md "Spine", "CoursePlan", "DesignApproval"). Only `approve` adds an approval, to one
// section or to the spine settings; it needs a pseudonymous `--by`, refuses a file that fails its
// check, refuses a plan section with an incomplete syllabus, and refuses a plan section whose spine
// section or the spine settings are not approved as they stand.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { designHash, isSectionApproved, type CoursePlan, type Spine } from '@soro/content-schema';
import { designCommands } from '../src/commands/design.ts';
import type { Command, Context } from '../src/lib/command.ts';
import { planFixture, planSpine } from './helpers/design.ts';
import { tempRepo } from './helpers/ai.ts';

const NOW = new Date('2026-12-04T12:00:00Z');
const cmds = designCommands(() => NOW);
const cmd = (name: string) => cmds.find((c) => c.name === name) as Command;
const read = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

function setup() {
  const repo = tempRepo();
  const priv = mkdtempSync(path.join(tmpdir(), 'soro-content-'));
  const courses = path.join(priv, 'content/courses');
  const spineFile = path.join(priv, 'content/spine/spine.json');
  const planFile = path.join(courses, 'yo-from-en-test/plan.json');
  mkdirSync(path.dirname(spineFile), { recursive: true });
  mkdirSync(path.dirname(planFile), { recursive: true });
  writeFileSync(spineFile, JSON.stringify(planSpine('yo'), null, 2));
  writeFileSync(planFile, JSON.stringify(planFixture('yo'), null, 2));
  // The plan's course, for its target language (names come from its characters).
  writeFileSync(
    path.join(path.dirname(planFile), 'course.json'),
    JSON.stringify({ courseId: 'yo-from-en-test', targetLanguage: 'yo', baseLanguage: 'en' }),
  );
  const ctx: Context = { repoRoot: repo, env: { SORO_COURSES_ROOT: courses }, homeDir: priv };
  const run = (name: string, values: Record<string, string | boolean>) =>
    cmd(name).run(values, ctx);
  const approveSpineAll = async () => {
    for (const s of read<Spine>(spineFile).sections) {
      expect((await run('spine approve', { section: s.spineSectionId, by: 'rev-yo-01' })).ok).toBe(
        true,
      );
    }
    expect((await run('spine approve', { settings: true, by: 'rev-yo-01' })).ok).toBe(true);
  };
  return { repo, courses, spineFile, planFile, ctx, run, approveSpineAll };
}

describe('soro spine check', () => {
  it('passes a conforming spine found beside the courses root', async () => {
    const s = setup();
    const r = await s.run('spine check', {});
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('reports SPINE_NAMES_LANGUAGE for the name of a language with a bundle', async () => {
    const s = setup();
    const spine = read<Spine>(s.spineFile);
    spine.sections[0]!.units[0]!.canDo = 'Can say hello in zz-synthetic.';
    writeFileSync(s.spineFile, JSON.stringify(spine));
    const r = await s.run('spine check', {});
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.code)).toContain('SPINE_NAMES_LANGUAGE');
  });

  it('reports schema problems', async () => {
    const s = setup();
    const spine = read<Spine>(s.spineFile);
    spine.settings.sectionReview.questions = 30;
    writeFileSync(s.spineFile, JSON.stringify(spine));
    const r = await s.run('spine check', {});
    expect(r.errors.map((e) => e.code)).toContain('SPINE_SCHEMA');
  });

  it('checks against the previous released version given with --previous', async () => {
    const s = setup();
    const prev = path.join(path.dirname(s.spineFile), 'released.json');
    writeFileSync(prev, readFileSync(s.spineFile));
    const spine = read<Spine>(s.spineFile);
    spine.sections[0]!.units[0]!.points = 1;
    writeFileSync(s.spineFile, JSON.stringify(spine));
    const r = await s.run('spine check', { previous: prev });
    expect(r.errors.map((e) => e.code)).toContain('SPINE_POINTS_LOWERED');
  });

  it('a missing spine is an error', async () => {
    const s = setup();
    const r = await cmd('spine check').run({}, { ...s.ctx, env: {} });
    expect(r.errors.map((e) => e.code)).toEqual(['SPINE_NOT_FOUND']);
  });
});

describe('soro spine approve', () => {
  it('appends an approval with the current hash to one section only', async () => {
    const s = setup();
    const r = await s.run('spine approve', { section: 'yosp.s1', by: 'rev-yo-01' });
    expect(r.ok).toBe(true);
    const spine = read<Spine>(s.spineFile);
    expect(spine.sections[0]!.approvals).toEqual([
      {
        contentHash: designHash(spine.sections[0]!),
        approvedBy: 'rev-yo-01',
        approvedAt: NOW.toISOString(),
      },
    ]);
    expect(isSectionApproved(spine.sections[0]!)).toBe(true);
    expect(spine.sections[1]!.approvals).toEqual([]);
    expect(spine.settings.approvals).toEqual([]);
  });

  it('approves the settings with --settings', async () => {
    const s = setup();
    expect((await s.run('spine approve', { settings: true, by: 'rev-yo-01' })).ok).toBe(true);
    expect(isSectionApproved(read<Spine>(s.spineFile).settings)).toBe(true);
  });

  it('needs exactly one of --section and --settings, and a pseudonymous --by', async () => {
    const s = setup();
    await expect(s.run('spine approve', { by: 'rev-yo-01' })).rejects.toThrow();
    await expect(
      s.run('spine approve', { section: 'yosp.s1', settings: true, by: 'rev-yo-01' }),
    ).rejects.toThrow();
    await expect(s.run('spine approve', { section: 'yosp.s1' })).rejects.toThrow();
    const r = await s.run('spine approve', { section: 'yosp.s1', by: 'someone@example.com' });
    expect(r.errors.map((e) => e.code)).toEqual(['APPROVER_INVALID']);
  });

  it('refuses a spine that fails its check, and an unknown section', async () => {
    const s = setup();
    const spine = read<Spine>(s.spineFile);
    spine.settings.bands[0]!.fromScore = 3;
    writeFileSync(s.spineFile, JSON.stringify(spine));
    const r = await s.run('spine approve', { section: 'yosp.s1', by: 'rev-yo-01' });
    expect(r.ok).toBe(false);
    expect(read<Spine>(s.spineFile).sections[0]!.approvals).toEqual([]);
    const t = setup();
    const u = await t.run('spine approve', { section: 'nope', by: 'rev-yo-01' });
    expect(u.errors.map((e) => e.code)).toEqual(['SECTION_UNKNOWN']);
  });

  it('spine check never adds an approval', async () => {
    const s = setup();
    const before = readFileSync(s.spineFile, 'utf8');
    await s.run('spine check', {});
    expect(readFileSync(s.spineFile, 'utf8')).toBe(before);
  });
});

describe('soro plan check', () => {
  it('passes a conforming plan against the spine', async () => {
    const s = setup();
    const r = await s.run('plan check', { course: 'yo-from-en-test' });
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('reports checkPlan codes', async () => {
    const s = setup();
    const plan = read<CoursePlan>(s.planFile);
    plan.sections[0]!.units[1]!.keyPhraseIds = ['nope'];
    writeFileSync(s.planFile, JSON.stringify(plan));
    const r = await s.run('plan check', { course: 'yo-from-en-test' });
    expect(r.errors.map((e) => e.code)).toContain('KEY_PHRASE_UNKNOWN');
  });

  it('takes --spine', async () => {
    const s = setup();
    const other = path.join(path.dirname(s.spineFile), 'other.json');
    const spine = read<Spine>(s.spineFile);
    spine.spineId = 'other-spine';
    writeFileSync(other, JSON.stringify(spine));
    const r = await s.run('plan check', { course: 'yo-from-en-test', spine: other });
    expect(r.errors.map((e) => e.code)).toContain('PLAN_SPINE_MISMATCH');
  });

  it('an unknown course is an error', async () => {
    const s = setup();
    const r = await s.run('plan check', { course: 'nope' });
    expect(r.errors.map((e) => e.code)).toEqual(['PLAN_NOT_FOUND']);
  });
});

describe('soro plan approve', () => {
  it('refuses a section whose spine section or settings are not approved as they stand', async () => {
    const s = setup();
    const r = await s.run('plan approve', {
      course: 'yo-from-en-test',
      section: 's1',
      by: 'rev-yo-01',
    });
    expect(r.errors.map((e) => e.code)).toContain('SPINE_NOT_APPROVED');
    await s.run('spine approve', { section: 'yosp.s1', by: 'rev-yo-01' });
    const t = await s.run('plan approve', {
      course: 'yo-from-en-test',
      section: 's1',
      by: 'rev-yo-01',
    });
    expect(t.errors.map((e) => e.code)).toContain('SPINE_NOT_APPROVED'); // settings still not
    await s.run('spine approve', { settings: true, by: 'rev-yo-01' });
    // An edit to the spine section after approval unapproves it.
    const spine = read<Spine>(s.spineFile);
    spine.sections[0]!.units[0]!.scenarioBrief = 'Changed.';
    writeFileSync(s.spineFile, JSON.stringify(spine));
    const u = await s.run('plan approve', {
      course: 'yo-from-en-test',
      section: 's1',
      by: 'rev-yo-01',
    });
    expect(u.errors.map((e) => e.code)).toContain('SPINE_NOT_APPROVED');
  });

  it('appends an approval bound to the section and its spine section', async () => {
    const s = setup();
    await s.approveSpineAll();
    const r = await s.run('plan approve', {
      course: 'yo-from-en-test',
      section: 's1',
      by: 'rev-yo-01',
    });
    expect(r.errors).toEqual([]);
    const plan = read<CoursePlan>(s.planFile);
    const spine = read<Spine>(s.spineFile);
    expect(plan.sections[0]!.approvals).toEqual([
      {
        contentHash: designHash(plan.sections[0]!),
        spineSectionHash: designHash(spine.sections[0]!),
        approvedBy: 'rev-yo-01',
        approvedAt: NOW.toISOString(),
      },
    ]);
    expect(isSectionApproved(plan.sections[0]!, spine.sections[0]!)).toBe(true);
    expect(plan.sections[1]!.approvals).toEqual([]);
  });

  it('refuses a section with an incomplete syllabus (SYLLABUS_INCOMPLETE)', async () => {
    const s = setup();
    await s.approveSpineAll();
    const plan = read<CoursePlan>(s.planFile);
    plan.sections[1]!.units[0]!.recycledItems = [];
    writeFileSync(s.planFile, JSON.stringify(plan));
    const r = await s.run('plan approve', {
      course: 'yo-from-en-test',
      section: 's2',
      by: 'rev-yo-01',
    });
    expect(r.errors.map((e) => e.code)).toContain('SYLLABUS_INCOMPLETE');
    expect(read<CoursePlan>(s.planFile).sections[1]!.approvals).toEqual([]);
  });

  it('refuses a plan that fails its check elsewhere too', async () => {
    const s = setup();
    await s.approveSpineAll();
    const plan = read<CoursePlan>(s.planFile);
    plan.sections[1]!.units[0]!.keyPhraseIds = ['nope'];
    writeFileSync(s.planFile, JSON.stringify(plan));
    const r = await s.run('plan approve', {
      course: 'yo-from-en-test',
      section: 's1',
      by: 'rev-yo-01',
    });
    expect(r.ok).toBe(false);
  });

  it('refuses to write a plan inside the public repository', async () => {
    const s = setup();
    const inside = path.join(s.repo, 'content/courses');
    mkdirSync(path.join(inside, 'yo-from-en-test'), { recursive: true });
    writeFileSync(path.join(inside, 'yo-from-en-test/plan.json'), readFileSync(s.planFile));
    const r = await cmd('plan approve').run(
      {
        course: 'yo-from-en-test',
        section: 's1',
        by: 'rev-yo-01',
        courses: inside,
        spine: s.spineFile,
      },
      s.ctx,
    );
    expect(r.errors.map((e) => e.code)).toContain('PUBLIC_REPOSITORY');
  });
});

// Spec 002 T082 (FR-030; research D13), written first: the plan's names list is approved like a
// section, with the content hash it has now, and only when the plan passes its check.
describe('soro plan approve --names', () => {
  const withNames = (planFile: string, names = ['Tola', 'Bisi']) => {
    const plan = read<CoursePlan>(planFile);
    writeFileSync(planFile, JSON.stringify({ ...plan, personalNames: { names } }, null, 2));
  };

  it('appends a DesignApproval with the names list’s current hash', async () => {
    const s = setup();
    withNames(s.planFile);
    const r = await s.run('plan approve', {
      course: 'yo-from-en-test',
      names: true,
      by: 'rev-yo-01',
    });
    expect(r.ok).toBe(true);
    const names = read<CoursePlan>(s.planFile).personalNames!;
    expect(names.approvals).toEqual([
      { contentHash: designHash(names), approvedBy: 'rev-yo-01', approvedAt: NOW.toISOString() },
    ]);
    expect(isSectionApproved(names)).toBe(true);
    // Approving again as it stands adds nothing; a changed list needs a new approval.
    await s.run('plan approve', { course: 'yo-from-en-test', names: true, by: 'rev-yo-01' });
    expect(read<CoursePlan>(s.planFile).personalNames!.approvals).toHaveLength(1);
  });

  it('is refused when plan check fails, and when the plan has no names list', async () => {
    const s = setup();
    const r = await s.run('plan approve', {
      course: 'yo-from-en-test',
      names: true,
      by: 'rev-yo-01',
    });
    expect(r.errors[0]!.code).toBe('NAMES_NOT_FOUND');
    withNames(s.planFile);
    const plan = read<CoursePlan & { sections: { units: unknown[] }[] }>(s.planFile);
    plan.sections[0]!.units = [];
    writeFileSync(s.planFile, JSON.stringify(plan));
    const bad = await s.run('plan approve', {
      course: 'yo-from-en-test',
      names: true,
      by: 'rev-yo-01',
    });
    expect(bad.ok).toBe(false);
    expect(read<CoursePlan>(s.planFile).personalNames!.approvals ?? []).toEqual([]);
  });

  // Decided 2026-12-27: names come only from the language's characters (the profile's
  // properNames), so a list with any other name cannot be approved, and plan check says so.
  it('refuses a name that is not one of the language’s characters', async () => {
    const s = setup();
    withNames(s.planFile, ['Tola', 'Ade']);
    const r = await s.run('plan approve', {
      course: 'yo-from-en-test',
      names: true,
      by: 'rev-yo-01',
    });
    expect(r.ok).toBe(false);
    expect(r.errors).toContainEqual(
      expect.objectContaining({ code: 'NAME_NOT_A_CHARACTER', message: 'Ade' }),
    );
    expect(read<CoursePlan>(s.planFile).personalNames!.approvals ?? []).toEqual([]);
    expect((await s.run('plan check', { course: 'yo-from-en-test' })).ok).toBe(false);
    // The marked form is how the name is spoken, not a name in the list.
    withNames(s.planFile, ['Bísí'.normalize('NFC')]);
    expect((await s.run('plan check', { course: 'yo-from-en-test' })).ok).toBe(false);
    withNames(s.planFile, ['Tola', 'Kemi', 'Bisi']);
    expect((await s.run('plan check', { course: 'yo-from-en-test' })).errors).toEqual([]);
  });

  it('needs --by, and exactly one of --section and --names', async () => {
    const s = setup();
    withNames(s.planFile);
    await expect(s.run('plan approve', { course: 'yo-from-en-test', names: true })).rejects.toThrow(
      /--by/,
    );
    await expect(
      s.run('plan approve', {
        course: 'yo-from-en-test',
        names: true,
        section: 's1',
        by: 'rev-yo-01',
      }),
    ).rejects.toThrow(/--section or --names/);
  });
});
