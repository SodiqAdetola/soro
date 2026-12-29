// Spec 002 T072 (FR-025, FR-026; research D12; data-model.md `SpotCheckStatus`), written first:
// `soro review spot-check status` shows a unit's scope, its last check, what was added and what was
// corrected since, and whether the checker approved any of it; "nothing added" agrees with the
// build's coverage rule.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spotCheckCoverage, type SpotCheck } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { spotCheckStatusCommand } from '../src/commands/spot-check.ts';
import { readCourseForSpotCheck, unitScope } from '../src/lib/spot-check.ts';
import { buildConsoleFixtures, COURSE_ID } from './fixtures/console/build.ts';
import { captureIo } from './helpers/fake-backend.ts';
import { repoRoot } from './console-server/bridge.ts';

type Status = {
  unitId: string;
  scope: { learningItemIds: string[]; sentenceIds: string[]; audioItemIds: string[] };
  last?: SpotCheck;
  addedSince: string[];
  correctedSince: string[];
  sameAsApprover: boolean;
};

async function status(courses: string, unit: string, reviewer?: string) {
  const io = captureIo();
  const code = await main(
    [
      'review',
      'spot-check',
      'status',
      '--course',
      COURSE_ID,
      '--unit',
      unit,
      ...(reviewer ? ['--reviewer', reviewer] : []),
      '--json',
    ],
    { repoRoot, env: { SORO_COURSES_ROOT: courses }, homeDir: '/nonexistent' },
    io.io,
    [spotCheckStatusCommand],
  );
  return { code, out: io.last(), data: io.last().data as Status };
}

const dir = (courses: string) => path.join(courses, COURSE_ID);
const readJson = (f: string) => JSON.parse(readFileSync(f, 'utf8'));

describe('soro review spot-check status', () => {
  it('u3: covered as it stands, nothing added or corrected; agrees with the build rule', async () => {
    const fx = buildConsoleFixtures();
    const { code, data } = await status(fx.courses, 'u3');
    expect(code).toBe(0);
    const c = readCourseForSpotCheck(dir(fx.courses));
    const scope = unitScope(c, 'u3');
    expect(data.scope).toEqual({
      learningItemIds: scope.learningItemIds,
      sentenceIds: scope.sentenceIds,
      audioItemIds: scope.audioItemIds,
    });
    expect(data.last).toMatchObject({ unitId: 'u3', reviewerId: 'rev-zz-01', result: 'passed' });
    expect(data.addedSince).toEqual([]);
    expect(data.correctedSince).toEqual([]);
    expect(spotCheckCoverage(scope, c.checks as SpotCheck[]).status).toBe('covered');
  });

  it('lists what was added to the unit since (in scope, not covered): the build calls it stale', async () => {
    const fx = buildConsoleFixtures();
    const f = path.join(dir(fx.courses), 'spot-checks.json');
    const checks = readJson(f) as SpotCheck[];
    const u3 = checks.find((c) => c.unitId === 'u3')!;
    const dropped = u3.learningItemIds[0]!;
    u3.learningItemIds = u3.learningItemIds.slice(1);
    writeFileSync(f, JSON.stringify(checks));
    const { data } = await status(fx.courses, 'u3');
    expect(data.addedSince).toEqual([dropped]);
    const c = readCourseForSpotCheck(dir(fx.courses));
    expect(spotCheckCoverage(unitScope(c, 'u3'), c.checks as SpotCheck[])).toEqual({
      status: 'stale',
      added: [dropped],
    });
  });

  it('lists what was corrected since (covered, with a version approved after the check)', async () => {
    const fx = buildConsoleFixtures();
    const itemsFile = path.join(dir(fx.courses), 'items.json');
    const items = readJson(itemsFile) as {
      itemId: string;
      version: number;
      approval: Record<string, unknown>;
    }[];
    const form = items.find((i) => i.itemId === 'zz.wH')!;
    form.version = 2;
    form.approval = { ...form.approval, status: 'approved', approvedAt: '2026-12-24T09:00:00Z' };
    writeFileSync(itemsFile, JSON.stringify(items));
    const { data } = await status(fx.courses, 'u3');
    expect(data.correctedSince).toEqual(['li.wH']);
    expect(data.addedSince).toEqual([]);
  });

  it('works out whether the would-be checker approved any of it, never typed', async () => {
    const fx = buildConsoleFixtures();
    const itemsFile = path.join(dir(fx.courses), 'items.json');
    const items = readJson(itemsFile) as { itemId: string; approval: Record<string, unknown> }[];
    const form = items.find((i) => i.itemId === 'zz.wH')!;
    form.approval = { ...form.approval, approver: { kind: 'human', reviewerId: 'rev-zz-02' } };
    writeFileSync(itemsFile, JSON.stringify(items));
    expect((await status(fx.courses, 'u3', 'rev-zz-99')).data.sameAsApprover).toBe(false);
    expect((await status(fx.courses, 'u3', 'rev-zz-02')).data.sameAsApprover).toBe(true);
  });

  it('a unit never checked has no last check and everything in scope added', async () => {
    const fx = buildConsoleFixtures();
    const { data } = await status(fx.courses, 'u2');
    expect(data.last).toBeUndefined();
    expect(data.addedSince.sort()).toEqual(
      [...data.scope.learningItemIds, ...data.scope.sentenceIds, ...data.scope.audioItemIds].sort(),
    );
  });

  it('refuses an unknown unit and course', async () => {
    const fx = buildConsoleFixtures();
    expect((await status(fx.courses, 'u9')).out.errors[0].code).toBe('UNIT_NOT_FOUND');
  });
});
