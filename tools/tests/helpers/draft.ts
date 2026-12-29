// Shared setup for the `soro draft` tests (T129, T259, T180): a temporary repository with the dev
// fixture course, an approved spine section and plan (u1, then u2, which recycles wA and wD), a
// recorded-fixture provider and a fake backend. No network.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { designHash } from '@soro/content-schema';
import { createFixtureTextProvider, type TextRecording } from '@soro/ai';
import { main, type Io } from '../../src/cli.ts';
import { draftCommand, type DraftDeps, type DraftRun } from '../../src/commands/draft.ts';
import type { FetchFn } from '../../src/lib/backend.ts';
import { budgetsFor, tempRepo, writeAiRouting } from './ai.ts';

export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const NOW = new Date('2026-11-30T12:00:00Z');
const backendEnv = {
  SORO_BACKEND_URL: 'https://project.example',
  SORO_BACKEND_PUBLISHABLE_KEY: 'sb_publishable_x',
  SORO_ADMIN_ACCESS_TOKEN: 'admin-token',
};
const TASKS = ['draft.item', 'draft.sentence', 'draft.alternatives'];
export const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
export const write = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n');

// The dev fixture's forms (content/fixtures/zz-synthetic-dev/items.json).
export const wA = 'בָּכ';
export const wD = 'בכּ';
export const wG = 'בָכָ';

export const sentenceRecording: TextRecording = {
  task: 'draft.sentence',
  response: JSON.stringify({
    sentences: [
      // Deliberately decomposed (NFD): the draft must be stored as NFC.
      {
        text: (wG + wA).normalize('NFD'),
        meaning: 'test phrase GA',
        learningItemIds: ['li.wG', 'li.wA'],
        notes: 'check marks',
      },
      { text: wG + wD, meaning: 'test phrase GD, again!', learningItemIds: ['li.wG', 'li.wD'] },
    ],
  }),
  costUsd: 0.002,
};

const approval = (part: object, spineSection?: object) => ({
  contentHash: designHash(part),
  ...(spineSection ? { spineSectionHash: designHash(spineSection) } : {}),
  approvedBy: 'rev-zz-01',
  approvedAt: '2026-12-04T00:00:00Z',
});

const target = (learningItemId: string, kind: string, gloss: string, extra: Json = {}) => ({
  learningItemId,
  kind,
  gloss,
  prerequisites: [],
  ...extra,
});

/** An approved spine section and plan for the dev fixture: u1, then u2, which recycles wA, wD. */
export function writeDesign(root: string) {
  const spineFile = path.join(root, 'content/fixtures/spine/spine.json');
  const spine = read(spineFile);
  for (const s of spine.sections) s.approvals = [approval(s)];
  spine.settings.approvals = [approval(spine.settings)];
  write(spineFile, spine);
  const unit = (unitId: string, order: number, extra: Json) => ({
    unitId,
    order,
    spineUnitId: `fx.${unitId}`,
    stage: 'mixed',
    canDo: `test can-do for ${unitId}`,
    scenario: `test scenario: a made-up situation for ${unitId}`,
    keyPhraseIds: [],
    tips: [],
    lessonCount: 4,
    recycledItems: [],
    ...extra,
  });
  const section: Json = {
    sectionId: 'a1',
    order: 1,
    spineSectionId: 'fx.s1',
    units: [
      unit('u1', 1, {
        targetItems: ['A', 'B', 'C', 'D', 'E', 'F', 'H'].map((x) =>
          target(`li.w${x}`, 'ABC'.includes(x) ? 'phrase' : 'word', `test word ${x}`),
        ),
      }),
      unit('u2', 2, {
        targetItems: [
          target('li.wG', 'word', 'test word G'),
          target('li.wN', 'phrase', 'test word N', { form: 'כָכ' }),
        ],
        recycledItems: ['li.wA', 'li.wD'],
      }),
    ],
  };
  section.approvals = [approval(section, spine.sections[0])];
  const planFile = path.join(root, 'content/fixtures/zz-synthetic-dev/plan.json');
  write(planFile, {
    courseId: 'zz-synthetic-dev',
    spineId: spine.spineId,
    version: '0.1.0',
    sections: [section],
  });
  return { planFile, spineFile };
}

export function setup(
  recordings: TextRecording[],
  opts: { route?: boolean; budget?: boolean } = {},
) {
  const root = tempRepo({ budgets: opts.budget === false ? { limits: [] } : budgetsFor(...TASKS) });
  if (opts.route !== false) {
    writeAiRouting(
      root,
      'zz-synthetic',
      Object.fromEntries(TASKS.map((t) => [t, { provider: 'fixture', model: 'fixture-1' }])),
    );
  }
  const design = writeDesign(root);
  const courseDir = path.join(root, 'content/fixtures/zz-synthetic-dev');
  const provider = createFixtureTextProvider(recordings);
  const calls: { url: string; body: unknown }[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    // Reads (which of the run's items the backend already has): none.
    if ((init.method ?? 'GET') === 'GET') return new Response('[]', { status: 200 });
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(2), { status: 200 });
  };
  const deps: DraftDeps = {
    fetchFn,
    providers: () => ({ fixture: provider }),
    now: () => NOW,
    newRunId: () => 'run1',
  };
  // Drafts are private (T290): outside the (temporary) repository.
  const draftsDir = mkdtempSync(path.join(tmpdir(), 'soro-drafts-'));
  const env = {
    ...backendEnv,
    SORO_COST_LOG: path.join(root, 'cost.jsonl'),
    SORO_DRAFTS_ROOT: draftsDir,
  };
  const ctx = { repoRoot: root, env, homeDir: root };
  const out: string[] = [];
  const io: Io = { out: (s) => out.push(s), err: () => {} };
  const run = (args: string[]) => main([...args, '--json'], ctx, io, [draftCommand(deps)]);
  const result = () =>
    JSON.parse(out[out.length - 1]!) as { ok: boolean; data?: any; errors: any[]; warnings: any[] }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const runFile = () => read(path.join(draftsDir, 'zz-synthetic-dev/run1.json')) as DraftRun;
  return {
    root,
    courseDir,
    draftsDir,
    provider,
    calls,
    run,
    result,
    runFile,
    ctx,
    deps,
    io,
    out,
    ...design,
  };
}

export const args = (task: string, ...more: string[]) => [
  'draft',
  '--course',
  'zz-synthetic-dev',
  '--task',
  task,
  ...more,
];
/** Drafts u2's two sentences again; the course already has the same two, so adding them would be
 * adding duplicates (draft-add.test.ts tests adding). */
export const sentenceArgs = args('draft.sentence', '--unit', 'u2', '--count', '2', '--replace');
