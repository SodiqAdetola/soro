// T129: `soro draft` drafts through `ai/` with a recorded-fixture provider, validates against
// content-schema, writes the private drafts directory (T290) with provenance and submits with
// `content_submit_drafts` (contracts/tools-cli.md). No network: the backend is a fake fetch.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentItemSchema } from '@soro/content-schema';
import { createFixtureTextProvider, type TextRecording } from '@soro/ai';
import { main, type Io } from '../src/cli.ts';
import {
  draftCommand,
  describeProfile,
  type DraftDeps,
  type DraftRun,
} from '../src/commands/draft.ts';
import type { FetchFn } from '../src/lib/backend.ts';
import { budgetsFor, tempRepo, writeAiRouting } from './helpers/ai.ts';

const NOW = new Date('2026-11-30T12:00:00Z');
const backendEnv = {
  SORO_BACKEND_URL: 'https://project.example',
  SORO_BACKEND_PUBLISHABLE_KEY: 'sb_publishable_x',
  SORO_ADMIN_ACCESS_TOKEN: 'admin-token',
};

const sentenceRecording: TextRecording = {
  task: 'draft.sentence',
  response: JSON.stringify({
    sentences: [
      // Deliberately decomposed (NFD): the draft must be stored as NFC.
      { text: 'בָּכ פ', meaning: 'test sentence one', notes: 'check marks' },
      { text: 'כָ', meaning: 'test sentence two' },
    ],
  }),
  costUsd: 0.002,
};

function setup(recordings: TextRecording[], opts: { route?: boolean; budget?: boolean } = {}) {
  const root = tempRepo(
    opts.budget === false
      ? {}
      : { budgets: budgetsFor('draft.sentence', 'draft.distractors', 'draft.alternatives') },
  );
  if (opts.route !== false) {
    writeAiRouting(root, 'zz-synthetic', {
      'draft.sentence': { provider: 'fixture', model: 'fixture-1' },
      'draft.distractors': { provider: 'fixture', model: 'fixture-1' },
      'draft.alternatives': { provider: 'fixture', model: 'fixture-1' },
    });
  }
  const provider = createFixtureTextProvider(recordings);
  const calls: { url: string; body: unknown }[] = [];
  const fetchFn: FetchFn = async (url, init) => {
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
    JSON.parse(out[out.length - 1]!) as { ok: boolean; data?: any; errors: any[] }; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { root, draftsDir, provider, calls, run, result, ctx, deps, io, out };
}

const unitArgs = [
  'draft',
  '--course',
  'zz-synthetic-dev',
  '--unit',
  'u1',
  '--task',
  'draft.sentence',
  '--count',
  '2',
];

describe('soro draft', () => {
  it('drafts, validates, writes the run with provenance, and submits the items', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run(unitArgs)).toBe(0);
    const file = path.join(s.draftsDir, 'zz-synthetic-dev/run1.json');
    const run = JSON.parse(readFileSync(file, 'utf8')) as DraftRun;
    expect(run).toMatchObject({
      runId: 'run1',
      courseId: 'zz-synthetic-dev',
      unitId: 'u1',
      task: 'draft.sentence',
      promptRef: { id: 'draft.sentence', version: '1' },
    });
    expect(run.items).toHaveLength(4);
    for (const item of run.items) {
      expect(contentItemSchema.safeParse(item).success).toBe(true);
      expect(item.approval.status).toBe('drafted');
      expect(item.provenance).toEqual({
        origin: 'aiDrafted',
        provider: 'fixture',
        model: 'fixture-1',
        promptId: 'draft.sentence',
        promptVersion: '1',
        createdAt: '2026-11-30T12:00:00Z',
      });
    }
    const [sentence, meaning] = run.items;
    expect(sentence!.languageCode).toBe('zz-synthetic');
    expect(sentence!.text).toBe('בָּכ פ'.normalize('NFC'));
    expect(meaning).toMatchObject({ languageCode: 'en', text: 'test sentence one' });
    expect(run.links[0]).toEqual({
      itemId: sentence!.itemId,
      meaningItemId: meaning!.itemId,
      note: 'check marks',
    });

    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.url).toBe('https://project.example/rest/v1/rpc/content_submit_drafts');
    const submitted = (s.calls[0]!.body as { items: Record<string, unknown>[] }).items;
    expect(submitted).toHaveLength(4);
    expect(submitted[0]).toMatchObject({
      itemId: sentence!.itemId,
      version: 1,
      kind: 'text',
      contentType: 'text',
      baseline: sentence!.approval.baseline,
    });

    // The cost of the call is logged on this machine.
    const log = readFileSync(path.join(s.root, 'cost.jsonl'), 'utf8').trim().split('\n');
    expect(JSON.parse(log[0]!)).toMatchObject({
      task: 'draft.sentence',
      costUsd: 0.002,
      actor: 'tools',
    });
  });

  it("builds the prompt from the unit and the language's profile, as data", async () => {
    const s = setup([sentenceRecording]);
    await s.run(unitArgs);
    const prompt = s.provider.calls[0]!.prompt;
    expect(prompt).toContain('test can-do: recognise and use test words A to F');
    expect(prompt).toContain('test word A');
    expect(prompt).toContain('Dimension "quantity"');
    expect(prompt).not.toMatch(/\{\{/);
  });

  it('--local-only writes the run without submitting it', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run([...unitArgs, '--local-only'])).toBe(0);
    expect(s.calls).toHaveLength(0);
    expect(s.result().data.submitted).toBe(0);
  });

  it('fails closed when no provider is routed for the language (R-12 not chosen yet)', async () => {
    const s = setup([sentenceRecording], { route: false });
    expect(await s.run(unitArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('UNSUPPORTED_LANGUAGE');
    expect(s.provider.calls).toHaveLength(0);
  });

  it('fails closed with BUDGET_EXCEEDED when the task has no budget', async () => {
    const s = setup([sentenceRecording], { budget: false });
    expect(await s.run(unitArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('BUDGET_EXCEEDED');
    expect(s.provider.calls).toHaveLength(0);
  });

  it('refuses output that never matches the schema, after two retries, and writes nothing', async () => {
    const s = setup([{ task: 'draft.sentence', response: '{"sentences": []}' }]);
    expect(await s.run(unitArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('SCHEMA_INVALID');
    expect(s.provider.calls).toHaveLength(3);
    expect(s.calls).toHaveLength(0);
  });

  it('refuses a prompt version that is not locked', async () => {
    const s = setup([sentenceRecording]);
    const lockFile = path.join(s.root, 'ai/prompts/versions.lock.json');
    const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
    delete lock.versions['draft.sentence/1'];
    writeFileSync(lockFile, JSON.stringify(lock));
    expect(await s.run([...unitArgs, '--prompt-version', '1'])).toBe(1);
    expect(s.provider.calls).toHaveLength(0);
  });

  it('drafts distractors for an exercise', async () => {
    const s = setup([
      {
        task: 'draft.distractors',
        response: JSON.stringify({ distractors: [{ text: 'כ', whyWrong: 'different word' }] }),
      },
    ]);
    const code = await s.run([
      'draft',
      '--course',
      'zz-synthetic-dev',
      '--exercise',
      firstExercise(s.root),
      '--task',
      'draft.distractors',
      '--local-only',
    ]);
    expect(code).toBe(0);
    const run = JSON.parse(
      readFileSync(path.join(s.draftsDir, 'zz-synthetic-dev/run1.json'), 'utf8'),
    ) as DraftRun;
    expect(run.items).toHaveLength(1);
    expect(run.links[0]!.note).toBe('different word');
  });

  it('refuses bad usage', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run(['draft', '--course', 'zz-synthetic-dev', '--task', 'draft.sentence'])).toBe(
      2,
    );
    expect(
      await s.run(['draft', '--course', 'zz-synthetic-dev', '--unit', 'u1', '--task', 'nope']),
    ).toBe(2);
    expect(
      await s.run(['draft', '--course', 'nope', '--unit', 'u1', '--task', 'draft.sentence']),
    ).toBe(1);
  });
});

describe('describeProfile', () => {
  it('describes every dimension from data', () => {
    const p = JSON.parse(
      readFileSync(path.join(tempRepo(), 'content/languages/zz-synthetic/profile.json'), 'utf8'),
    );
    const text = describeProfile(p);
    expect(text).toContain('Dimension "glow"');
    expect(text).toContain('U+05BC');
  });
});

function firstExercise(root: string): string {
  const ex = JSON.parse(
    readFileSync(path.join(root, 'content/fixtures/zz-synthetic-dev/exercises.json'), 'utf8'),
  ) as { exerciseId: string }[];
  return ex[0]!.exerciseId;
}

// T290: drafts are private (contracts/tools-cli.md "Private content").
describe('soro draft: the private drafts directory (T290)', () => {
  it('refuses a directory inside this repository, before any provider call', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run([...unitArgs, '--drafts', path.join(s.root, 'content/drafts')])).toBe(1);
    expect(s.result().errors[0].code).toBe('PUBLIC_REPOSITORY');
    expect(s.provider.calls).toHaveLength(0);
    expect(existsSync(path.join(s.root, 'content/drafts'))).toBe(false);
  });

  it('needs a drafts root when nothing names one', async () => {
    const s = setup([sentenceRecording]);
    const { SORO_DRAFTS_ROOT: _d, ...env } = s.ctx.env;
    const code = await main([...unitArgs, '--json'], { ...s.ctx, env }, s.io, [
      draftCommand(s.deps),
    ]);
    expect(code).toBe(1);
    expect(JSON.parse(s.out.at(-1)!).errors[0].code).toBe('DRAFTS_ROOT_REQUIRED');
    expect(s.provider.calls).toHaveLength(0);
  });

  it('writes beside the courses root by default', async () => {
    const s = setup([sentenceRecording]);
    const courses = path.join(
      mkdtempSync(path.join(tmpdir(), 'soro-private-')),
      'content',
      'courses',
    );
    const { SORO_DRAFTS_ROOT: _d, ...env } = s.ctx.env;
    await main(
      [...unitArgs, '--courses', courses, '--local-only', '--json'],
      { ...s.ctx, env },
      s.io,
      [draftCommand(s.deps)],
    );
    expect(existsSync(path.join(courses, '..', 'drafts', 'zz-synthetic-dev', 'run1.json'))).toBe(
      true,
    );
  });
});
