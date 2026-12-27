// Spec 002 T091 (US9; FR-033, FR-034; research D14; contracts/local-api.md "Publish"), written
// first. The build runs `course generate --check`, `pack build --env prod` and `content verify` in
// order and stops at the first failure; its release plan lists the packs and the refused units
// with their issues; publishing needs `confirmed: true` with a build that is fresh, unused and
// unexpired, every time.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Command, Outcome, Values } from '../../src/lib/command.ts';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { fakeSupabase, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApi } from './bridge.ts';

const T0 = Date.parse('2026-12-27T12:00:00Z');
type Seen = { name: string; values: Values };

function harness(opts: { fail?: string; packBuild?: Outcome; plan?: boolean } = {}) {
  const fx = buildConsoleFixtures();
  if (opts.plan) writeFileSync(path.join(fx.courses, COURSE_ID, 'plan.json'), '{}');
  const seen: Seen[] = [];
  const clock = { t: T0 };
  const cmd = (name: string, run: (v: Values) => Outcome): Command => ({
    name,
    summary: '',
    usage: '',
    options: {},
    async run(values) {
      seen.push({ name, values });
      if (opts.fail === name)
        return {
          ok: false,
          errors: [{ code: `${name.toUpperCase().replace(/ /g, '_')}_FAILED` }],
          warnings: [],
        };
      return run(values);
    },
  });
  const built = (values: Values): Outcome => {
    const out = String(values.out);
    const dir = path.join(out, `${COURSE_ID}.u3.l5`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'lesson.json'),
      JSON.stringify({ items: [{ kind: 'text' }, { kind: 'audio' }], exercises: [] }),
    );
    return (
      opts.packBuild ?? {
        ok: true,
        data: {
          packs: [
            { packId: `${COURSE_ID}.u3.l5`, packVersion: 1, lessonId: 'l5', dir, totalBytes: 10 },
          ],
        },
        errors: [],
        warnings: [],
      }
    );
  };
  const commands = [
    cmd('course generate', () => ({ ok: true, errors: [], warnings: [] })),
    cmd('pack build', built),
    cmd('content verify', () => ({ ok: true, errors: [], warnings: [] })),
    cmd('pack publish', () => ({ ok: true, data: { published: 1 }, errors: [], warnings: [] })),
  ];
  const api = testApi({
    fetch: fakeSupabase(USERS).fetchFn,
    commands,
    operations: OPERATIONS,
    roots: { courses: fx.courses },
    now: () => clock.t,
  });
  const build = async (token = maintainerToken) =>
    api('POST', '/releases/build', token, { courseId: COURSE_ID });
  const buildId = (r: Awaited<ReturnType<typeof build>>) =>
    (outcomeOf(r).data as { buildId: string }).buildId;
  return { fx, seen, clock, api, build, buildId };
}

const names = (seen: Seen[]) => seen.map((s) => s.name);
const code = (r: Parameters<typeof outcomeOf>[0]) => outcomeOf(r).errors[0]?.code;

describe('release build and publish (written first)', () => {
  it('builds with pack build --env prod into its own folder, then verifies it; the plan lists the packs', async () => {
    const h = harness();
    const r = await h.build();
    expect(r.status).toBe(200);
    // A hand-made course (no plan.json) is not generated, as pack build itself treats it.
    expect(names(h.seen)).toEqual(['pack build', 'content verify']);
    const out = h.seen[0]!.values.out as string;
    expect(h.seen[0]!.values).toMatchObject({ course: COURSE_ID, env: 'prod' });
    expect(path.relative(h.fx.base, out).startsWith('..')).toBe(true);
    expect(h.seen[1]!.values).toEqual({ env: 'prod', packs: out });
    expect(outcomeOf(r).data).toMatchObject({
      buildId: expect.any(String),
      packs: [{ packId: `${COURSE_ID}.u3.l5`, unitId: 'u3', toVersion: 1, items: 1, clips: 1 }],
      refused: [],
    });
  });

  it('a designed course is checked with course generate --check first', async () => {
    const h = harness({ plan: true });
    await h.build();
    expect(names(h.seen)).toEqual(['course generate', 'pack build', 'content verify']);
    expect(h.seen[0]!.values).toEqual({ course: COURSE_ID, check: true });
  });

  it('stops at the first failing step', async () => {
    const h = harness({ plan: true, fail: 'course generate' });
    const r = await h.build();
    expect(names(h.seen)).toEqual(['course generate']);
    expect(outcomeOf(r)).toMatchObject({ ok: false, errors: [{ code: 'COURSE_GENERATE_FAILED' }] });
    const v = harness({ fail: 'content verify' });
    expect(outcomeOf(await v.build()).ok).toBe(false);
    expect(names(v.seen)).toEqual(['pack build', 'content verify']);
  });

  it('a unit whose spot check is out of date is refused, with its issues, and nothing can be published', async () => {
    const h = harness({
      packBuild: {
        ok: false,
        data: { packs: [] },
        errors: [
          { code: 'SPOT_CHECK_STALE', unitId: 'u2', message: 'not checked: li.wG' },
          { code: 'SPOT_CHECK_MISSING', unitId: 'u1' },
        ],
        warnings: [],
      },
    });
    const r = await h.build();
    expect(outcomeOf(r)).toMatchObject({
      ok: false,
      data: {
        packs: [],
        refused: [
          { unitId: 'u1', issues: [{ code: 'SPOT_CHECK_MISSING' }] },
          { unitId: 'u2', issues: [{ code: 'SPOT_CHECK_STALE' }] },
        ],
      },
    });
    expect((outcomeOf(r).data as { buildId?: string }).buildId).toBeUndefined();
    expect(names(h.seen)).toEqual(['pack build']);
  });

  it('publish without confirmed: true → 409 CONFIRMATION_REQUIRED, and nothing is published', async () => {
    const h = harness();
    const id = h.buildId(await h.build());
    for (const body of [{ buildId: id }, { buildId: id, confirmed: false }]) {
      const r = await h.api('POST', '/releases/publish', maintainerToken, body);
      expect([r.status, code(r)]).toEqual([409, 'CONFIRMATION_REQUIRED']);
    }
    expect(names(h.seen)).not.toContain('pack publish');
  });

  it('publishes the confirmed build with pack publish --env prod --packs <its folder>, once', async () => {
    const h = harness();
    const id = h.buildId(await h.build());
    const r = await h.api('POST', '/releases/publish', maintainerToken, {
      buildId: id,
      confirmed: true,
    });
    expect(outcomeOf(r)).toMatchObject({ ok: true, data: { published: 1 } });
    expect(h.seen.at(-1)).toEqual({
      name: 'pack publish',
      values: { env: 'prod', packs: h.seen[0]!.values.out },
    });
    const again = await h.api('POST', '/releases/publish', maintainerToken, {
      buildId: id,
      confirmed: true,
    });
    expect([again.status, code(again)]).toEqual([409, 'BUILD_STALE']);
  });

  it('an unknown, expired or changed-since build is refused: a fresh build is needed', async () => {
    const h = harness();
    const unknown = await h.api('POST', '/releases/publish', maintainerToken, {
      buildId: 'nope',
      confirmed: true,
    });
    expect(code(unknown)).toBe('BUILD_STALE');
    const id = h.buildId(await h.build());
    h.clock.t += 30 * 60_000 + 1;
    expect(
      code(
        await h.api('POST', '/releases/publish', maintainerToken, { buildId: id, confirmed: true }),
      ),
    ).toBe('BUILD_STALE');
    const fresh = harness();
    const fid = fresh.buildId(await fresh.build());
    writeFileSync(path.join(fresh.fx.courses, COURSE_ID, 'items.json'), '[]');
    expect(
      code(
        await fresh.api('POST', '/releases/publish', maintainerToken, {
          buildId: fid,
          confirmed: true,
        }),
      ),
    ).toBe('BUILD_STALE');
    expect(names(fresh.seen)).not.toContain('pack publish');
  });

  it('is owner-only', async () => {
    const h = harness();
    expect((await h.build(reviewerToken)).status).toBe(403);
  });
});
