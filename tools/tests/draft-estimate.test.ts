// Spec 002 T062 (FR-012, FR-013; research D7), written first: `soro draft --estimate` runs every
// check `draft` runs before a provider call, then reports the calls and the upper-bound cost from
// the same per-call estimate the budget guard checks, with the cap and what is left. It makes no
// provider call, needs no key, writes no run and submits nothing.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGoogleText, MAX_RETRIES, renderPrompt } from '@soro/ai';
import { main } from '../src/cli.ts';
import { draftCommand } from '../src/commands/draft.ts';
import { loadTextPricing } from '../src/lib/ai.ts';
import { writeAiRouting } from './helpers/ai.ts';
import { args, sentenceArgs, sentenceRecording, setup } from './helpers/draft.ts';

const PRICED = new Date('2026-12-27T12:00:00Z');

function estimate(s: ReturnType<typeof setup>, argv: string[], now = PRICED) {
  const cmd = draftCommand({ ...s.deps, now: () => now });
  return main([...argv, '--estimate', '--json'], { ...s.ctx, env: { ...s.ctx.env } }, s.io, [cmd]);
}

describe('soro draft --estimate', () => {
  it('reports one call and the cap, makes no provider call, writes and submits nothing', async () => {
    const s = setup([sentenceRecording]);
    expect(await estimate(s, sentenceArgs)).toBe(0);
    const r = s.result();
    expect(r.data).toMatchObject({
      operation: 'draft.sentence',
      courseId: 'zz-synthetic-dev',
      unitId: 'u2',
      calls: 1,
      attemptsPerCall: MAX_RETRIES + 1,
      estimateUsd: 0,
      route: { provider: 'fixture', model: 'fixture-1' },
      cap: { tasks: ['draft.sentence'], limitUsd: 1, spentUsd: 0, leftUsd: 1 },
      fits: true,
    });
    expect(s.provider.calls ?? []).toHaveLength(0);
    expect(s.calls).toEqual([]);
    expect(() => s.runFile()).toThrow();
  });

  it('prices a routed Google model from its configured price, with no key and no live call', async () => {
    const s = setup([sentenceRecording]);
    writeAiRouting(s.root, 'zz-synthetic', {
      'draft.sentence': { provider: 'google', model: 'gemini-4-neon' },
    });
    expect(s.ctx.env).not.toHaveProperty('GEMINI_API_KEY');
    expect(await estimate(s, sentenceArgs)).toBe(0);
    const d = s.result().data;
    expect(d.route).toEqual({ provider: 'google', model: 'gemini-4-neon' });
    // The same figure the guard checks before each attempt, for every attempt the client may make.
    const google = createGoogleText({
      env: {},
      fetchFn: async () => {
        throw new Error('no call');
      },
      pricing: loadTextPricing(s.ctx).google,
      now: () => PRICED,
    });
    const perCall = google.estimateCostUsd({ model: 'gemini-4-neon', prompt: d.prompt });
    expect(d.perCallUsd).toBeCloseTo(perCall, 6);
    expect(d.estimateUsd).toBeCloseTo(perCall * (MAX_RETRIES + 1), 6);
    expect(d.estimateUsd).toBeGreaterThan(0);
    expect(typeof renderPrompt).toBe('function');
  });

  it('runs the pre-call checks: an unapproved design is refused, as without --estimate', async () => {
    const s = setup([sentenceRecording]);
    const plan = JSON.parse(
      String(await import('node:fs').then((f) => f.readFileSync(s.planFile, 'utf8'))),
    );
    plan.sections[0].approvals = [];
    writeFileSync(s.planFile, JSON.stringify(plan));
    expect(await estimate(s, sentenceArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('DESIGN_NOT_APPROVED');
  });

  it('does not fit when the cap has too little left, and names it', async () => {
    const s = setup([sentenceRecording]);
    writeAiRouting(s.root, 'zz-synthetic', {
      'draft.sentence': { provider: 'google', model: 'gemini-4-neon' },
    });
    writeFileSync(
      path.join(s.root, 'cost.jsonl'),
      JSON.stringify({
        task: 'draft.sentence',
        env: 'dev',
        costUsd: 0.999,
        at: '2026-12-27T08:00:00Z',
      }) + '\n',
    );
    expect(await estimate(s, sentenceArgs)).toBe(0);
    expect(s.result().data).toMatchObject({
      fits: false,
      cap: { spentUsd: 0.999, leftUsd: 0.001 },
    });
  });

  it('with no cap in force, does not fit (the guard fails closed)', async () => {
    const s = setup([sentenceRecording], { budget: false });
    expect(await estimate(s, sentenceArgs)).toBe(0);
    expect(s.result().data).toMatchObject({ fits: false });
    expect(s.result().data.cap).toBeUndefined();
  });

  it('works for draft.alternatives too', async () => {
    const s = setup([sentenceRecording]);
    expect(
      await estimate(
        s,
        args('draft.alternatives', '--learning-item', 'li.wA', '--direction', 'targetToBase'),
      ),
    ).toBeLessThan(2);
    expect(s.result().errors.map((e: { code: string }) => e.code)).not.toContain('USAGE');
  });
});
