// Spec 002 T057 (data-model.md `CourseStatus`; research D11): `soro status` on the console
// fixtures, against a fake backend holding their item states.
import { mkdtempSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { statusCommand, type StateCounts } from '../src/commands/status.ts';
import { buildConsoleFixtures, COURSE_ID } from './fixtures/console/build.ts';
import { contentHandler } from './console-server/content-backend.ts';
import { backendEnv, captureIo, fakeBackend } from './helpers/fake-backend.ts';
import { repoRoot } from './console-server/bridge.ts';

type Unit = {
  unitId: string;
  counts: Record<'items' | 'sentences' | 'clips', StateCounts>;
  spotCheck: { at?: string; coversCurrentScope: boolean };
  released: { packVersion?: number };
  ready: boolean;
  sectionApproved: boolean;
};

async function status(
  args: string[],
  opts: { root?: string; fx?: ReturnType<typeof buildConsoleFixtures> } = {},
) {
  const fx = opts.fx ?? buildConsoleFixtures();
  const be = fakeBackend(contentHandler(fx.rows));
  const io = captureIo();
  const code = await main(
    ['status', '--course', COURSE_ID, ...args, '--json'],
    {
      repoRoot: opts.root ?? repoRoot,
      env: { ...backendEnv, SORO_COURSES_ROOT: fx.courses },
      homeDir: fx.base,
    },
    io.io,
    [statusCommand(be.fetchFn)],
  );
  return {
    code,
    data: io.last().data as { courseId: string; languageCode: string; units: Unit[] },
    be,
    fx,
  };
}

const unit = (units: Unit[], id: string) => units.find((u) => u.unitId === id)!;

describe('soro status', () => {
  it('counts u1 by each item’s least advanced part', async () => {
    const { code, data } = await status([]);
    expect(code).toBe(0);
    expect(data).toMatchObject({ courseId: COURSE_ID, languageCode: 'zz-synthetic' });
    const u1 = unit(data.units, 'u1');
    // li.wA–C in review, li.wD changes requested, li.wE–F drafted.
    expect(u1.counts.items).toMatchObject({
      inReview: 3,
      changesRequested: 1,
      drafted: 2,
      approved: 0,
      voiced: 0,
    });
    // Sentences in u1 share items in review: none is further than in review.
    expect(
      u1.counts.sentences.approved + u1.counts.sentences.voiced + u1.counts.sentences.released,
    ).toBe(0);
    expect(u1.ready).toBe(false);
  });

  it('counts an item voiced only when every clip of its target text is approved', async () => {
    const { data } = await status(['--unit', 'u2']);
    expect(data.units.map((u) => u.unitId)).toEqual(['u2']);
    const u2 = unit(data.units, 'u2');
    // li.wG's text is approved but its clip's latest take is still in review.
    expect(u2.counts.items.voiced + u2.counts.items.released).toBe(0);
    expect(u2.counts.items.approved).toBe(1);
    expect(u2.counts.clips.inReview).toBe(1);
  });

  it('a clip whose first take was approved and the others passed over is approved', async () => {
    const fx = buildConsoleFixtures();
    for (const r of fx.rows.filter((x) => x.item_id === 'zz.aG'))
      r.approval_status = r.version === 2 ? 'approved' : 'changes_requested';
    const u2 = unit((await status(['--unit', 'u2'], { fx })).data.units, 'u2');
    expect(u2.counts.clips).toMatchObject({ inReview: 0, changesRequested: 0 });
    expect(u2.counts.items.voiced + u2.counts.items.released).toBe(1);
  });

  it('u3: voiced, released, spot-checked over its current scope, and ready', async () => {
    const { data } = await status(['--unit', 'u3']);
    const u3 = unit(data.units, 'u3');
    expect(u3.counts.items).toMatchObject({ released: 0 });
    expect(u3.spotCheck).toEqual({ at: '2026-12-21T12:00:00Z', coversCurrentScope: true });
    expect(u3.sectionApproved).toBe(true);
    // u3 has no released pack in the fixture: voiced, not released.
    expect(u3.released).toEqual({});
    expect(u3.counts.items.voiced).toBe(1);
    expect(u3.ready).toBe(true);
  });

  it('a unit with a released pack counts its voiced content as released', async () => {
    const { data } = await status(['--unit', 'u2']);
    expect(unit(data.units, 'u2').released).toEqual({ packVersion: 1 });
  });

  it('a spot check that does not cover the current scope is not ready (as pack build --env prod)', async () => {
    const fx = buildConsoleFixtures();
    writeFileSync(path.join(fx.courses, COURSE_ID, 'spot-checks.json'), '[]');
    const { data } = await status(['--unit', 'u3'], { fx });
    expect(unit(data.units, 'u3')).toMatchObject({
      spotCheck: { coversCurrentScope: false },
      ready: false,
    });
  });

  it('a language with no text-to-speech voice: no clip counts, and readiness does not wait for clips', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'soro-status-no-audio-'));
    cpSync(path.join(repoRoot, 'content/languages'), path.join(root, 'content/languages'), {
      recursive: true,
    });
    writeFileSync(
      path.join(root, 'content/languages/zz-synthetic/tts.json'),
      JSON.stringify({ languageCode: 'zz-synthetic', provider: 'none' }),
    );
    const { data, be } = await status(['--unit', 'u2'], { root });
    const u2 = unit(data.units, 'u2');
    expect(Object.values(u2.counts.clips).every((n) => n === 0)).toBe(true);
    expect(u2.counts.items.approved).toBe(0);
    expect(u2.counts.items.voiced + u2.counts.items.released).toBe(1);
    expect(be.calls.some((c) => c.url.includes('kind=eq.audio'))).toBe(false);
  });

  it('needs --course; an unknown course is not found', async () => {
    const be = fakeBackend(contentHandler([]));
    const io = captureIo();
    expect(
      await main(['status', '--json'], { repoRoot, env: backendEnv, homeDir: '/x' }, io.io, [
        statusCommand(be.fetchFn),
      ]),
    ).toBe(2);
    const unknown = captureIo();
    const be2 = fakeBackend(contentHandler([]));
    expect(
      await main(
        ['status', '--course', 'no-such-course', '--json'],
        { repoRoot, env: backendEnv, homeDir: '/x' },
        unknown.io,
        [statusCommand(be2.fetchFn)],
      ),
    ).toBe(1);
    expect(unknown.last().errors[0].code).toBe('COURSE_NOT_FOUND');
  });
});
