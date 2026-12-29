// `soro check language` (added 2026-12-29; research D18): a model's verdicts on a unit's texts,
// recorded in Shadow Mode only. Recorded fixtures; no network.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFixtureTextProvider, type TextRecording } from '@soro/ai';
import { main } from '../src/cli.ts';
import { checkLanguageCommand } from '../src/commands/check-language.ts';
import { budgetsFor, writeAiRouting } from './helpers/ai.ts';
import { NOW, setup, type Json } from './helpers/draft.ts';
import { fakeBackend } from './helpers/fake-backend.ts';

const TASK = 'check.toneDiacritics';
const COURSE = 'zz-synthetic-dev';
const li = (id: string, run: string) => ({
  learningItemId: id,
  unitId: 'u9',
  kind: 'word',
  formItemIds: [`d.${run}.${id}.form`],
  meaningItemId: `d.${run}.${id}.meaning`,
});
const judged = (...items: Json[]): TextRecording => ({
  task: TASK,
  response: JSON.stringify({ items }),
  costUsd: 0.01,
});
const ok = (n: number) => ({ n, verdict: 'ok', problems: [] });
const suspect = (n: number) => ({
  n,
  verdict: 'suspect',
  problems: [{ aspect: 'marks', word: 'x', suggestion: 'y', reason: 'wrong mark' }],
});

type Row = { id: string; version?: number; status: string; text?: string; lang?: string };

/** u9 has two runs of three words: the first superseded, the second current. */
function world(
  recordings: TextRecording[],
  rows: Row[],
  shadow: Json[] = [],
  budget = true,
  at = NOW,
) {
  const s = setup([]);
  if (budget) {
    writeFileSync(path.join(s.root, 'ai/config/budgets.json'), JSON.stringify(budgetsFor(TASK)));
  } else {
    writeFileSync(path.join(s.root, 'ai/config/budgets.json'), JSON.stringify({ limits: [] }));
  }
  writeAiRouting(s.root, 'zz-synthetic', { [TASK]: { provider: 'fixture', model: 'fixture-1' } });
  const dir = path.join(s.draftsDir, COURSE);
  mkdirSync(dir, { recursive: true });
  const run = (runId: string, ids: string[], more: Json = {}) =>
    writeFileSync(
      path.join(dir, `${runId}.json`),
      JSON.stringify({
        runId,
        courseId: COURSE,
        task: 'draft.item',
        unitId: 'u9',
        createdAt: `2026-12-0${runId.slice(1)}T00:00:00Z`,
        items: [],
        learningItems: ids.map((i) => li(i, runId)),
        sentences: [],
        ...more,
      }),
    );
  run('r1', ['a', 'b'], { supersededBy: 'r2' });
  run('r2', ['a', 'b', 'c']);
  const db = rows.flatMap((r) => [
    {
      item_id: `${r.id}.form`,
      version: r.version ?? 1,
      language_code: r.lang ?? 'zz-synthetic',
      text: r.text ?? `text ${r.id}`,
      approval_status: r.status,
      withdrawn: false,
    },
    {
      item_id: `${r.id}.meaning`,
      version: r.version ?? 1,
      language_code: 'en',
      text: `meaning ${r.id}`,
      approval_status: 'approved',
      withdrawn: false,
    },
  ]);
  const provider = createFixtureTextProvider(recordings);
  const backend = fakeBackend((c) => {
    if (c.url.includes('/content_items?')) return { body: db };
    if (c.url.includes('/content_shadow_checks?')) return { body: shadow };
    return { body: null };
  });
  const cmd = checkLanguageCommand({
    fetchFn: backend.fetchFn,
    providers: () => ({ fixture: provider }),
    now: () => at,
  });
  const go = (...more: string[]) =>
    main(
      ['check', 'language', '--course', COURSE, '--unit', 'u9', ...more, '--json'],
      s.ctx,
      s.io,
      [cmd],
    );
  const posted = () => backend.calls.filter((c) => c.method === 'POST');
  return { ...s, go, provider, posted };
}

const CURRENT: Row[] = [
  { id: 'd.r2.a', status: 'approved' },
  { id: 'd.r2.b', status: 'in_review' },
  { id: 'd.r2.c', status: 'drafted' },
];

describe('soro check language', () => {
  it('records each verdict in Shadow Mode and nothing else, a suspect text as fail', async () => {
    const w = world([judged(suspect(2), ok(1))], CURRENT);
    expect(await w.go()).toBe(0);
    expect(w.posted().map((c) => c.url.split('/rpc/')[1])).toEqual([
      'content_record_shadow',
      'content_record_shadow',
    ]);
    const [first, second] = w.posted().map((c) => c.body as Json);
    expect(first).toMatchObject({
      item_id: 'd.r2.a.form',
      version: 1,
      result: {
        checkId: 'toneDiacritics',
        kind: 'quality',
        adapter: 'fixture/fixture-1',
        adapterVersion: '2',
        verdict: 'pass',
        score: 1,
      },
      provenance: { promptId: TASK, promptVersion: '2', model: 'fixture-1' },
    });
    expect(second).toMatchObject({
      item_id: 'd.r2.b.form',
      result: {
        verdict: 'fail',
        score: 0,
        details: [{ message: 'marks: wrong mark', expected: 'y', actual: 'x' }],
      },
    });
    expect(w.result().data).toMatchObject({ texts: 2, recorded: 2, suspect: 1, costUsd: 0.01 });
  });

  it('judges what a reviewer has already sent back, and never tells the model', async () => {
    const w = world(
      [judged(ok(1), ok(2))],
      [
        { id: 'd.r1.a', status: 'changes_requested' },
        // Of a replaced run and never decided: not worth a call.
        { id: 'd.r1.b', status: 'in_review' },
        { id: 'd.r2.a', status: 'in_review' },
      ],
    );
    expect(await w.go()).toBe(0);
    expect(w.posted().map((c) => (c.body as Json).item_id)).toEqual(['d.r1.a.form', 'd.r2.a.form']);
    const prompt = w.provider.calls[0]!.prompt;
    expect(prompt).toContain('meaning d.r1.a');
    expect(prompt).not.toMatch(/changes_requested|in_review/);
  });

  it('does not send a version again that the same prompt and model has judged', async () => {
    const seen = (adapterVersion: string) => ({
      item_id: 'd.r2.a.form',
      version: 1,
      result: { adapter: 'fixture/fixture-1', adapterVersion },
    });
    const w = world([judged(ok(1))], CURRENT, [seen('2')]);
    expect(await w.go()).toBe(0);
    expect(w.posted().map((c) => (c.body as Json).item_id)).toEqual(['d.r2.b.form']);
    expect(w.result().data).toMatchObject({ alreadyJudged: 1, recorded: 1 });
    const older = world([judged(ok(1), ok(2))], CURRENT, [seen('1')]);
    expect(await older.go()).toBe(0);
    expect(older.posted()).toHaveLength(2);
  });

  it('leaves a text the answer skipped unjudged, and says so', async () => {
    const w = world([judged(ok(1))], CURRENT);
    expect(await w.go()).toBe(0);
    expect(w.posted()).toHaveLength(1);
    expect(w.result().warnings).toEqual([{ code: 'NOT_JUDGED', itemId: 'd.r2.b.form' }]);
  });

  it('keeps the complete verdicts of an answer that was cut off', async () => {
    const w = world(
      [
        {
          task: TASK,
          response: '{"items":[{"n":1,"verdict":"ok","problems":[]},{"n":2,"ver',
          costUsd: 0.02,
          truncated: true,
        },
      ],
      CURRENT,
    );
    expect(await w.go()).toBe(1);
    expect(w.posted()).toHaveLength(1);
    expect(w.result().errors[0].code).toBe('OUTPUT_TRUNCATED');
    expect(w.provider.calls).toHaveLength(1);
  });

  it('makes no call without its own spending cap', async () => {
    const w = world([judged(ok(1), ok(2))], CURRENT, [], false);
    expect(await w.go()).toBe(1);
    expect(w.result().errors[0].code).toBe('BUDGET_EXCEEDED');
    expect(w.provider.calls).toEqual([]);
  });

  it('--estimate gives the calls, upper bound and cap, and neither calls nor records', async () => {
    // Prices start on 2026-12-26.
    const w = world([], CURRENT, [], true, new Date('2026-12-29T12:00:00Z'));
    writeAiRouting(w.root, 'zz-synthetic', {
      [TASK]: { provider: 'google', model: 'gemini-3.8-flash' },
    });
    expect(await w.go('--estimate')).toBe(0);
    const d = w.result().data;
    expect(d).toMatchObject({ operation: TASK, texts: 2, calls: 1, attemptsPerCall: 3 });
    expect(d.estimateUsd).toBeCloseTo(d.perCallUsd * 3, 5);
    expect(d.cap).toMatchObject({ tasks: [TASK], limitUsd: 1 });
    expect(d.fits).toBe(true);
    expect(w.provider.calls).toEqual([]);
    expect(w.posted()).toEqual([]);
  });

  it('has its own small cap in the real budgets, apart from drafting', () => {
    const { limits } = JSON.parse(
      readFileSync(path.join(import.meta.dirname, '../../ai/config/budgets.json'), 'utf8'),
    ) as { limits: { task?: string; tasks?: string[]; limitUsd: number }[] };
    expect(limits.filter((l) => l.task === TASK || l.tasks?.includes(TASK))).toEqual([
      { task: TASK, period: 'month', limitUsd: 2 },
    ]);
  });
});
