// `soro pack test` (spec 002 FR-046): one finished unit, on a phone, before the plan is ready. The
// release rule and the course's own files stay exactly as they are.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { packTestCommand } from '../src/commands/pack-test.ts';
import { verifyPacks } from '../src/commands/content-verify.ts';
import { designed, read, repoRoot, write, type Json } from './helpers/designed-course.ts';
import { captureIo } from './helpers/fake-backend.ts';

/** A designed course in which only u1's lessons are made; nothing after it is even drafted. */
async function firstUnitOnly() {
  const d = designed();
  for (const f of ['learning-items.json', 'sentences.json']) {
    const file = path.join(d.courseDir, f);
    write(
      file,
      read<Json[]>(file).filter((x) => x.unitId === 'u1'),
    );
  }
  await d.generate({ unit: 'u1' });
  return d;
}

const files = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => !f.startsWith('.git') && statSync(path.join(dir, f)).isFile())
      .map((f) => [f, readFileSync(path.join(dir, f), 'base64')]),
  );

async function packTest(d: Awaited<ReturnType<typeof firstUnitOnly>>, unit: string, home?: string) {
  const homeDir = home ?? mkdtempSync(path.join(tmpdir(), 'soro-home-'));
  const out = mkdtempSync(path.join(tmpdir(), 'soro-out-'));
  const io = captureIo();
  await main(
    ['pack', 'test', '--course', 'zz-designed', '--unit', unit, '--out', out, '--json'].concat([
      '--content',
      d.root,
      '--spine',
      d.spineFile,
      '--courses',
      path.dirname(d.courseDir),
    ]),
    { repoRoot, env: {}, homeDir },
    io.io,
    [packTestCommand],
  );
  return { r: io.last() as Json, out, homeDir };
}

describe('soro pack test', () => {
  it('builds a finished unit while the rest of the plan is not started', async () => {
    const d = await firstUnitOnly();
    // The release rule is unchanged: the course cannot be built.
    expect((await d.build()).ok).toBe(false);
    const before = files(d.courseDir);
    const { r, out } = await packTest(d, 'u1');
    expect(r.errors).toEqual([]);
    expect(r.data.units).toEqual(['u1']);
    expect(r.data.packs.map((p: Json) => p.lessonId)).toEqual([
      'u1.l1',
      'u1.l2',
      'u1.l3',
      'u1.review',
      's1.review',
    ]);
    // A unit may be tried before its spot check, but the answer says it has none.
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: 'SPOT_CHECK_MISSING' }));
    // The course is only read: above all, nothing in it says a pack was released.
    expect(files(d.courseDir)).toEqual(before);
    // Signed with the dev key, so it can never pass as a release.
    const asRelease = verifyPacks({
      packsDir: out,
      contentRoot: d.root,
      trustedKeys: [],
      revokedKeyIds: [],
    });
    expect(asRelease.ok).toBe(false);
  });

  it('keeps a version when nothing changed, in its own file', async () => {
    const d = await firstUnitOnly();
    const first = await packTest(d, 'u1');
    const versions = (r: Json) => r.data.packs.map((p: Json) => p.packVersion);
    expect(versions(first.r)).toEqual([1, 1, 1, 1, 1]);
    expect(versions((await packTest(d, 'u1', first.homeDir)).r)).toEqual([1, 1, 1, 1, 1]);
    expect(existsSync(path.join(first.homeDir, '.soro/test-builds', 'zz-designed.json'))).toBe(
      true,
    );
    // A change to the course gives new versions, so the phone replaces the old packs.
    const file = path.join(d.courseDir, 'course.json');
    write(file, { ...read<Json>(file), version: '1.0.1' });
    expect(versions((await packTest(d, 'u1', first.homeDir)).r)).toEqual([2, 2, 2, 2, 2]);
  });

  it('refuses a unit without lessons, with lessons out of date, or not in the plan', async () => {
    const d = await firstUnitOnly();
    expect((await packTest(d, 'u2')).r.errors).toEqual([
      expect.objectContaining({ code: 'LESSONS_NOT_MADE', unitId: 'u2' }),
    ]);
    expect((await packTest(d, 'u99')).r.errors).toEqual([
      expect.objectContaining({ code: 'UNIT_NOT_IN_PLAN', unitId: 'u99' }),
    ]);
    const file = path.join(d.courseDir, 'exercises.json');
    write(file, read<Json[]>(file).slice(1));
    expect((await packTest(d, 'u1')).r.errors).toEqual([
      expect.objectContaining({ code: 'GENERATED_STALE', unitId: 'u1' }),
    ]);
  });

  it('a later unit comes with those before it, and with a jump-ahead test of its section', async () => {
    const d = designed();
    await d.generate();
    const all = read(path.join(d.courseDir, 'plan.json')).sections.flatMap((s: Json) =>
      s.units.map((u: Json) => u.unitId),
    );
    const { r } = await packTest(d, all.at(-1));
    expect(r.errors).toEqual([]);
    expect(r.data.units).toEqual(all);
    expect(r.data.packs.map((p: Json) => p.lessonId)).toContain('s2.jump');
  });

  it('writes nothing inside this public repository', async () => {
    const io = captureIo();
    const out = path.join(repoRoot, 'build/packs/test');
    await main(
      ['pack', 'test', '--course', 'zz-designed', '--unit', 'u1', '--out', out, '--json'],
      { repoRoot, env: {}, homeDir: '/nonexistent' },
      io.io,
      [packTestCommand],
    );
    expect(io.last()).toMatchObject({ ok: false, errors: [{ code: 'PUBLIC_REPOSITORY' }] });
    rmSync(out, { recursive: true, force: true });
  });
});
