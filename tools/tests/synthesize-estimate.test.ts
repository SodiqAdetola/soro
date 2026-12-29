// Spec 002 T063 (FR-012, FR-013, FR-023; research D7, D9), written first: `content synthesize`
// with `--estimate` (no provider call: cached clips count as free, the rest from the guard's own
// per-clip estimate), `--unit` (the unit's approved texts without a current clip) and
// `--redo-requested` (also clips whose latest version has changes requested, voiced as a new
// version).
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFixtureTts } from '@soro/ai';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import { synthesizeCommand, type SynthesizeDeps } from '../src/commands/synthesize.ts';
import type { FetchFn } from '../src/lib/backend.ts';
import { budgetsFor, tempRepo } from './helpers/ai.ts';

const NOW = new Date('2026-12-27T12:00:00Z');
const COURSE = 'zz-synthetic-dev';
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function setup(opts: { backendClips?: Json[]; registered?: boolean } = {}) {
  const root = tempRepo({ budgets: budgetsFor('tts.synthesize') });
  const draftsDir = mkdtempSync(path.join(tmpdir(), 'soro-drafts-'));
  const google = createFixtureTts('google');
  Object.assign(google, { estimateCostUsd: () => 0.01 });
  let synthesized = 0;
  const inner = google.synthesize.bind(google);
  google.synthesize = async (req) => {
    synthesized++;
    return inner(req);
  };
  const calls: { url: string; method: string; body: unknown }[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init.method ?? 'GET', body });
    if ((init.method ?? 'GET') === 'GET')
      return new Response(JSON.stringify(opts.backendClips ?? []), { status: 200 });
    return new Response(JSON.stringify(body.items.length), { status: 200 });
  };
  const deps: SynthesizeDeps = {
    fetchFn,
    providers: () =>
      (opts.registered === false ? {} : { google }) as ReturnType<SynthesizeDeps['providers']>,
    now: () => NOW,
    newRunId: () => 'run1',
  };
  const env = {
    SORO_BACKEND_URL: 'https://project.example',
    SORO_BACKEND_PUBLISHABLE_KEY: 'pk',
    SORO_ADMIN_ACCESS_TOKEN: 't',
    SORO_COST_LOG: path.join(root, 'cost.jsonl'),
    SORO_AUDIO_CACHE: path.join(root, 'clips'),
  };
  const out: string[] = [];
  const io: Io = { out: (s) => out.push(s), err: () => {} };
  const run = (args: string[]) =>
    main(
      ['content', 'synthesize', '--course', COURSE, '--drafts', draftsDir, ...args, '--json'],
      { repoRoot: root, env, homeDir: root },
      io,
      [synthesizeCommand(deps)],
    );
  const result = () =>
    JSON.parse(out[out.length - 1]!) as { ok: boolean; data?: Json; errors: Json[] };
  const course = (f: string) =>
    JSON.parse(readFileSync(path.join(root, 'content/fixtures', COURSE, f), 'utf8')) as Json[];
  const tts = JSON.parse(
    readFileSync(path.join(root, 'content/languages/zz-synthetic/tts.json'), 'utf8'),
  ) as Json;
  return { root, draftsDir, run, result, calls, synthesized: () => synthesized, course, tts };
}

const takes = (s: ReturnType<typeof setup>) =>
  (s.tts.pronunciation?.takes as number | undefined) ?? 1;

describe('content synthesize --estimate', () => {
  it('makes no provider call and submits nothing; uncached clips cost the guard’s estimate', async () => {
    const s = setup();
    expect(await s.run(['--items', 'zz.wA', '--estimate'])).toBe(0);
    expect(s.synthesized()).toBe(0);
    expect(s.calls).toEqual([]);
    const d = s.result().data!;
    expect(d).toMatchObject({
      operation: 'synthesize',
      courseId: COURSE,
      calls: takes(s),
      cachedFree: 0,
      fits: true,
    });
    expect(d.estimateUsd).toBeCloseTo(0.01 * takes(s), 6);
    expect(d.cap).toMatchObject({ tasks: ['tts.synthesize'] });
  });

  it('counts clips already in the generation cache as free', async () => {
    const s = setup();
    expect(await s.run(['--items', 'zz.wA', '--local-only'])).toBe(0);
    const made = s.synthesized();
    expect(made).toBeGreaterThan(0);
    // The run drafted a new version; the next estimate for the same text finds it in the cache.
    expect(await s.run(['--items', 'zz.wA', '--estimate'])).toBe(0);
    expect(s.synthesized()).toBe(made);
    expect(s.result().data).toMatchObject({ calls: 0, cachedFree: takes(s), estimateUsd: 0 });
  });

  it('without a registered adapter (no key), prices Google clips from the configured price', async () => {
    const s = setup({ registered: false });
    const file = path.join(s.root, 'content/languages/zz-synthetic/tts.json');
    writeFileSync(file, JSON.stringify({ ...s.tts, model: 'gemini-3.8-flash-tts' }));
    expect(await s.run(['--items', 'zz.wA', '--estimate'])).toBe(0);
    expect(s.result().data!.estimateUsd).toBeGreaterThan(0);
    expect(s.synthesized()).toBe(0);
  });

  it('a model with no configured price has no bound, so it does not fit (as the guard refuses it)', async () => {
    const s = setup({ registered: false });
    expect(await s.run(['--items', 'zz.wA', '--estimate'])).toBe(0);
    expect(s.result().data).toMatchObject({ estimateUsd: null, fits: false });
  });
});

describe('content synthesize --unit', () => {
  it('selects the unit’s approved target texts that have no current clip', async () => {
    const s = setup();
    const items = new Map(s.course('items.json').map((i) => [i.itemId as string, i]));
    const unitTexts = [
      ...s
        .course('learning-items.json')
        .filter((l) => l.unitId === 'u1')
        .flatMap((l) => l.formItemIds as string[]),
      ...s
        .course('sentences.json')
        .filter((x) => x.unitId === 'u1')
        .map((x) => x.targetItemId as string),
    ];
    const expected = [...new Set(unitTexts)].filter((id) => {
      const i = items.get(id);
      return i && i.approval.status === 'approved' && !(i.audioItemId && items.has(i.audioItemId));
    });
    expect(await s.run(['--unit', 'u1', '--estimate'])).toBe(0);
    expect(s.result().data!.sources).toEqual(expected.sort());
  });

  it('needs exactly one of --items and --unit', async () => {
    const s = setup();
    expect(await s.run(['--estimate'])).toBe(2);
    expect(await s.run(['--items', 'zz.wA', '--unit', 'u1', '--estimate'])).toBe(2);
  });
});

describe('content synthesize --redo-requested', () => {
  const requested = [
    {
      item_id: 'zz.aB',
      version: 2,
      approval_status: 'changes_requested',
      provenance: { sourceItemId: 'zz.wB' },
    },
    {
      item_id: 'zz.aB',
      version: 1,
      approval_status: 'approved',
      provenance: { sourceItemId: 'zz.wB' },
    },
  ];

  it('adds clips whose latest version has changes requested, and voices them as a new version', async () => {
    const s = setup({ backendClips: requested });
    expect(await s.run(['--unit', 'u1', '--redo-requested', '--local-only'])).toBe(0);
    const read = s.calls.find((c) => c.method === 'GET')!;
    expect(read.url).toContain('kind=eq.audio');
    const run = JSON.parse(readFileSync(path.join(s.draftsDir, COURSE, 'run1.json'), 'utf8')) as {
      items: Json[];
    };
    const redone = run.items.filter((i) => i.itemId === 'zz.aB');
    expect(redone.length).toBe(takes(s));
    // After versions 1 (approved) and 2 (changes requested): the new takes start at version 3.
    expect(Math.min(...redone.map((i) => i.version))).toBe(3);
  });

  // 2026-12-29: found by the unit journey. The take passed over is recorded as sent back, and as the
  // newest version it made an approved clip look like one to pay for again.
  it('a clip whose first take was approved and second passed over is not voiced again', async () => {
    const of = (r: (typeof requested)[number], index: number) => ({
      ...r,
      provenance: { ...r.provenance, take: { index, of: 2 } },
    });
    const s = setup({ backendClips: [of(requested[0]!, 2), of(requested[1]!, 1)] });
    expect(await s.run(['--unit', 'u1', '--redo-requested', '--estimate'])).toBe(0);
    expect(s.result().data!.sources).not.toContain('zz.wB');
  });

  it('without --redo-requested, a requested clip is not voiced again', async () => {
    const s = setup({ backendClips: requested });
    expect(await s.run(['--unit', 'u1', '--estimate'])).toBe(0);
    expect(s.result().data!.sources).not.toContain('zz.wB');
    expect(s.calls.map((c) => c.method)).toEqual(['GET']);
  });
});
