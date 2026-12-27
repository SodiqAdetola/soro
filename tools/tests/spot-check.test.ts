// T278 (TDD): `soro review spot-check record` and the `--env prod` build rules SPOT_CHECK_MISSING
// and SPOT_CHECK_STALE (FR-097, SC-036). A check covers the unit's introduced items, all its
// sentences and every clip they use; `sameAsApprover` is worked out from the approval records.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { spotCheckRecordCommand } from '../src/commands/spot-check.ts';
import { spotCheckRules } from '../src/lib/spot-check.ts';
import type { Issue } from '../src/lib/issues.ts';
import {
  addRecyclingUnit,
  defaultCourse,
  writeCourse,
  type CourseFiles,
} from './helpers/course.ts';

const ctx = { repoRoot: '/nowhere', env: {}, homeDir: '/home' };

function course(change: (c: CourseFiles) => void = () => {}) {
  const c = defaultCourse();
  addRecyclingUnit(c, 3);
  c.spotChecks = false;
  change(c);
  return writeCourse(c);
}
const record = (dir: string, extra: Record<string, string> = {}) =>
  spotCheckRecordCommand.run(
    {
      course: path.basename(dir),
      courses: path.dirname(dir),
      unit: 'u2',
      reviewer: 'rev-yo-01',
      result: 'passed',
      ...extra,
    },
    ctx,
  );
const checks = (dir: string) =>
  JSON.parse(readFileSync(path.join(dir, 'spot-checks.json'), 'utf8'));
const rules = (dir: string) => {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  spotCheckRules(dir, errors, warnings);
  return { errors, warnings };
};

describe('soro review spot-check record (T278)', () => {
  it("records the unit's introduced items, sentences and clips, with sameAsApprover from the approvals", async () => {
    const dir = course();
    const r = await record(dir);
    expect(r.errors).toEqual([]);
    const [c] = checks(dir);
    expect(c).toMatchObject({
      unitId: 'u2',
      reviewerId: 'rev-yo-01',
      learningItemIds: ['li.w2'],
      sentenceIds: ['st2'],
      result: 'passed',
      sameAsApprover: false, // the items were approved by test-reviewer
    });
    expect(c.audioItemIds).toContain('yo.w1.clip');
  });

  it('works out sameAsApprover: true when the checker approved any of it', async () => {
    const dir = course((c) => {
      c.items.find((i) => i.itemId === 'en.w2')!.approval.approver.reviewerId = 'rev-yo-01';
    });
    await record(dir);
    expect(checks(dir)[0].sameAsApprover).toBe(true);
  });

  it('appends, never rewrites', async () => {
    const dir = course();
    await record(dir);
    await record(dir, { result: 'problemsFixed', note: 'fixed one tone mark' });
    expect(checks(dir).map((c: { result: string }) => c.result)).toEqual([
      'passed',
      'problemsFixed',
    ]);
  });

  it('refuses an unknown unit, a non-pseudonymous reviewer and an unknown result', async () => {
    const dir = course();
    expect((await record(dir, { unit: 'nope' })).errors[0]?.code).toBe('UNIT_NOT_FOUND');
    await expect(record(dir, { reviewer: 'Jane' })).rejects.toThrow(/reviewer/);
    await expect(record(dir, { result: 'ok' })).rejects.toThrow(/result/);
  });
});

describe('spot-check build rules (T278; --env prod)', () => {
  it('SPOT_CHECK_MISSING for a unit with no check', () => {
    const dir = course();
    expect(rules(dir).errors.map((e) => [e.code, e.unitId])).toEqual([
      ['SPOT_CHECK_MISSING', 'u1'],
      ['SPOT_CHECK_MISSING', 'u2'],
    ]);
  });

  it('SPOT_CHECK_STALE when the unit gained a sentence since; a corrected version needs none', async () => {
    const dir = course();
    for (const unit of ['u1', 'u2']) await record(dir, { unit });
    expect(rules(dir).errors).toEqual([]);
    const items = JSON.parse(readFileSync(path.join(dir, 'items.json'), 'utf8'));
    items.find((i: { itemId: string }) => i.itemId === 'en.w2').version = 2; // a correction
    writeFileSync(path.join(dir, 'items.json'), JSON.stringify(items));
    expect(rules(dir).errors).toEqual([]);
    const sentences = JSON.parse(readFileSync(path.join(dir, 'sentences.json'), 'utf8'));
    sentences.push({ ...sentences[0], sentenceId: 'st3' });
    writeFileSync(path.join(dir, 'sentences.json'), JSON.stringify(sentences));
    expect(rules(dir).errors).toEqual([
      expect.objectContaining({ code: 'SPOT_CHECK_STALE', unitId: 'u2' }),
    ]);
  });

  it('warns while checker and approver are the same person (until a second speaker, T291)', async () => {
    const dir = course((c) => {
      for (const i of c.items)
        if (i.approval.approver?.kind === 'human') i.approval.approver.reviewerId = 'rev-yo-01';
    });
    for (const unit of ['u1', 'u2']) await record(dir, { unit });
    const r = rules(dir);
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.code)).toEqual([
      'SPOT_CHECK_SAME_APPROVER',
      'SPOT_CHECK_SAME_APPROVER',
    ]);
  });
});
