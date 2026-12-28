// T124: the task registry, provenance on every result, and the network guard
// (contracts/ai-interface.md "Rules"; research A14 "Gateway policy"; constitution Principle IV).
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { authorizeTask, defineTasks, TASKS } from '../src/tasks.ts';
import { assertLiveAllowed, guardedFetch, LiveCallRefused } from '../src/network-guard.ts';
import { createAi, type RawAnswer, type TextProvider } from '../src/client.ts';
import { createBudgetGuard, memoryCostLog } from '../src/budget.ts';
import { createRouter } from '../src/router.ts';
import { isProvenance } from '../src/provenance.ts';

describe('task registry', () => {
  it('refuses a task that is both learner-facing and produces target-language text', () => {
    expect(() =>
      defineTasks({
        'explain.answer': {
          learnerFacing: true,
          producesTargetLanguage: true,
          allowedCallers: ['gateway'],
        },
      }),
    ).toThrow(/Principle IV/);
  });

  it('allows such a task only when it is composed from approved components', () => {
    expect(() =>
      defineTasks({
        'compose.review': {
          learnerFacing: true,
          producesTargetLanguage: true,
          composedFromApprovedComponents: true,
          allowedCallers: ['gateway'],
        },
      }),
    ).not.toThrow();
  });

  it('the launch tasks are tools-only, or the speech check, which produces no target language', () => {
    for (const [id, t] of Object.entries(TASKS)) {
      const ok = t.allowedCallers.includes('gateway')
        ? !t.producesTargetLanguage
        : t.allowedCallers.every((c) => c === 'tools');
      expect(ok, id).toBe(true);
      expect(t.learnerFacing && t.producesTargetLanguage, id).toBe(false);
    }
  });

  it('text-to-speech is tools-only: the gateway is refused', () => {
    expect(TASKS['tts.synthesize'].allowedCallers).toEqual(['tools']);
    expect(authorizeTask(TASKS, 'tts.synthesize', 'gateway')).toEqual({
      ok: false,
      error: 'FORBIDDEN',
    });
    expect(authorizeTask(TASKS, 'tts.synthesize', 'tools')).toEqual({ ok: true });
  });

  it('an unknown task is refused', () => {
    expect(authorizeTask(TASKS, 'nope', 'tools')).toEqual({ ok: false, error: 'UNKNOWN_TASK' });
  });
});

describe('network guard', () => {
  it('fails any live call unless AI_LIVE=1', async () => {
    for (const env of [{ AI_LIVE: '0' }, {}, { AI_LIVE: 'true' }]) {
      expect(() => assertLiveAllowed(env)).toThrow(LiveCallRefused);
      let called = false;
      const f = guardedFetch(env, async () => {
        called = true;
        return new Response('{}');
      });
      await expect(f('https://provider.example/v1', {})).rejects.toThrow(LiveCallRefused);
      expect(called).toBe(false);
    }
  });

  it('passes the call through when AI_LIVE=1', async () => {
    const f = guardedFetch({ AI_LIVE: '1' }, async () => new Response('ok'));
    expect(await (await f('https://provider.example/v1', {})).text()).toBe('ok');
  });

  it('this test run itself has live calls off', () => {
    expect(process.env.AI_LIVE ?? '0').not.toBe('1');
    expect(() => globalThis.fetch('https://example.com')).toThrow(LiveCallRefused);
  });
});

// --- The client: every result carries provenance -----------------------------------------

const NOW = new Date('2026-11-30T12:00:00Z');
const schema = z.strictObject({ sentence: z.string() });

function provider(responses: unknown[], name = 'alpha'): TextProvider & { calls: number } {
  const p = {
    name,
    calls: 0,
    estimateCostUsd: () => 0.01,
    async complete() {
      const r = responses[Math.min(p.calls, responses.length - 1)];
      p.calls += 1;
      if (r instanceof Error) throw r;
      return { text: JSON.stringify(r), costUsd: 0.01, requestId: `req-${p.calls}` };
    },
  };
  return p;
}

function client(
  p: TextProvider,
  limitUsd = 1,
  log = memoryCostLog(),
  onAnswer?: (a: RawAnswer) => void,
) {
  return {
    log,
    ai: createAi({
      caller: 'tools',
      tasks: TASKS,
      router: createRouter({
        defaults: { tasks: { 'draft.sentence': { provider: p.name, model: 'm-1' } } },
        overrides: {},
        providers: [p.name],
      }),
      budget: createBudgetGuard({
        limits: [{ task: 'draft.sentence', period: 'day', limitUsd }],
        log,
        env: 'dev',
        now: () => NOW,
      }),
      providers: { [p.name]: p },
      prompts: { load: () => ({ body: 'Write {{n}} sentence.' }) },
      env: 'dev',
      now: () => NOW,
      newRequestId: () => 'rid',
      ...(onAnswer ? { onAnswer } : {}),
    }),
  };
}

const req = {
  task: 'draft.sentence',
  promptRef: { id: 'draft.sentence', version: '1' },
  input: { n: 1 },
  schema,
  languageCode: 'xx',
} as const;

describe('client', () => {
  it('a successful result carries provenance with the prompt, cost and latency', async () => {
    const { ai, log } = client(provider([{ sentence: 'a' }]));
    const r = await ai.generate(req);
    expect(r).toMatchObject({ ok: true, value: { sentence: 'a' } });
    expect(isProvenance(r.provenance)).toBe(true);
    expect(r.provenance).toMatchObject({
      provider: 'alpha',
      model: 'm-1',
      promptId: 'draft.sentence',
      promptVersion: '1',
      timestamp: '2026-11-30T12:00:00Z',
      costUsd: 0.01,
    });
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]).toMatchObject({ task: 'draft.sentence', costUsd: 0.01, actor: 'tools' });
  });

  it('retries schema-invalid output at most twice, then fails with SCHEMA_INVALID and provenance', async () => {
    const p = provider([{ wrong: 1 }]);
    const { ai, log } = client(p);
    const r = await ai.generate(req);
    expect(p.calls).toBe(3);
    expect(r).toMatchObject({ ok: false, error: 'SCHEMA_INVALID' });
    expect(isProvenance(r.provenance)).toBe(true);
    expect(r.provenance?.costUsd).toBeCloseTo(0.03);
    expect(log.entries).toHaveLength(3);
  });

  it('never retries an answer cut off at the output limit; returns its complete entries', async () => {
    const list = z.strictObject({ items: z.array(z.strictObject({ s: z.string() })).min(1) });
    const answers: string[] = [];
    const cutAt = (text: string) => {
      let calls = 0;
      const p: TextProvider = {
        name: 'alpha',
        estimateCostUsd: () => 0.01,
        complete: async () => (calls++, { text, costUsd: 0.27, truncated: true }),
      };
      return { ...client(p, 1, memoryCostLog(), (a) => answers.push(a.text)), calls: () => calls };
    };
    const some = '{"items":[{"s":"a}]"},{"s":"b\\""},{"s":"c';
    const c = cutAt(some);
    const r = await c.ai.generate({ ...req, schema: list });
    expect(c.calls()).toBe(1);
    expect(c.log.entries).toHaveLength(1);
    expect(r).toMatchObject({
      ok: false,
      error: 'OUTPUT_TRUNCATED',
      partial: { items: [{ s: 'a}]' }, { s: 'b"' }] },
      provenance: { costUsd: 0.27 },
    });
    const none = cutAt('');
    const empty = await none.ai.generate({ ...req, schema: list });
    expect(none.calls()).toBe(1);
    expect(empty).toMatchObject({ ok: false, error: 'OUTPUT_TRUNCATED' });
    expect(empty).not.toHaveProperty('partial');
    // Every answer is handed over as it came, whether or not it could be used.
    expect(answers).toEqual([some, '']);
  });

  it('accepts output that becomes valid on a retry', async () => {
    const p = provider([{ wrong: 1 }, { sentence: 'b' }]);
    const r = await client(p).ai.generate(req);
    expect(p.calls).toBe(2);
    expect(r).toMatchObject({ ok: true, value: { sentence: 'b' } });
  });

  it('returns BUDGET_EXCEEDED before calling the provider', async () => {
    const p = provider([{ sentence: 'a' }]);
    const r = await client(p, 0).ai.generate(req);
    expect(r).toEqual({ ok: false, error: 'BUDGET_EXCEEDED' });
    expect(p.calls).toBe(0);
  });

  it('a provider failure is PROVIDER_ERROR', async () => {
    const r = await client(provider([new Error('boom')])).ai.generate(req);
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
  });

  it('a live-call refusal from the guard surfaces as PROVIDER_ERROR, never a silent success', async () => {
    const r = await client(provider([new LiveCallRefused()])).ai.generate(req);
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
  });

  it('refuses a task the caller may not use, and an unrouted task', async () => {
    const { ai } = client(provider([{ sentence: 'a' }]));
    expect(await ai.generate({ ...req, task: 'tts.synthesize' })).toMatchObject({ ok: false });
    expect(await ai.generate({ ...req, task: 'draft.item' })).toEqual({
      ok: false,
      error: 'UNSUPPORTED_LANGUAGE',
    });
    // A retired task is not in the registry, so it is refused before routing (T259).
    expect(await ai.generate({ ...req, task: 'draft.distractors' })).toMatchObject({ ok: false });
  });
});
