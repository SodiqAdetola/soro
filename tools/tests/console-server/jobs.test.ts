// Spec 002 T064 (FR-012 to FR-014, SC-006; research D6, D7; contracts/local-api.md "Local server
// security" step 6), written first: paid runs need an estimate and a fresh, explicit confirmation
// bound to it; the provider key is read from the Keychain once per confirmed job, never for an
// estimate, and it and AI_LIVE exist only in that job's paid step. A job reports success only when
// its run produced items that were checked and put in review, and its cost is every call it made.
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Command, Context } from '../../src/lib/command.ts';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { fakeSupabase, jwt, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApi } from './bridge.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';

const KEY = 'AIza-test-key-not-real-0123456789';
const T0 = Date.parse('2026-12-27T12:00:00Z');

type Seen = {
  name: string;
  values: Record<string, unknown>;
  env: Record<string, string | undefined>;
};

function harness(
  opts: {
    estimate?: () => Record<string, unknown>;
    hold?: Promise<void>;
    keyMissing?: boolean;
    /** More tokens the fake backend answers as the maintainer (a refreshed session). */
    moreMaintainerTokens?: string[];
    /** Where the paid step writes its record: the bridge's drafts root (default), another
     * directory it names in its result (as `soro draft` does), or nowhere. */
    record?: 'drafts' | 'elsewhere' | 'none';
    /** The record's items (two by default). */
    items?: { itemId: string; languageCode: string }[];
    /** A provider call the paid step logs, stamped to the whole second as the cost log is. */
    logCost?: number;
  } = {},
) {
  const fx = buildConsoleFixtures();
  const costLog = path.join(mkdtempSync(path.join(tmpdir(), 'soro-cost-')), 'log.jsonl');
  const seen: Seen[] = [];
  const clock = { t: T0 };
  let reads = 0;
  const estimateData =
    opts.estimate ??
    (() => ({
      operation: 'draft.sentence',
      calls: 1,
      estimateUsd: 0.12,
      fits: true,
      route: { provider: 'google', model: 'gemini-4-neon' },
      cap: { tasks: ['draft.sentence'], limitUsd: 15, spentUsd: 1, leftUsd: 14 },
    }));
  const cmd = (
    name: string,
    run: (values: Record<string, unknown>, ctx: Context) => Promise<unknown>,
  ): Command => ({
    name,
    summary: '',
    usage: '',
    options: {},
    async run(values, ctx) {
      seen.push({
        name,
        values,
        env: {
          GEMINI_API_KEY: ctx.env.GEMINI_API_KEY,
          AI_LIVE: ctx.env.AI_LIVE,
          SORO_ADMIN_ACCESS_TOKEN: ctx.env.SORO_ADMIN_ACCESS_TOKEN,
        },
      });
      return { ok: true, data: await run(values, ctx), errors: [], warnings: [] };
    },
  });
  const commands = [
    cmd('draft', async (values) => {
      if (values.estimate) return estimateData();
      await opts.hold;
      if (opts.logCost !== undefined) {
        const at = new Date(Math.floor(clock.t / 1000) * 1000).toISOString().replace('.000', '');
        appendFileSync(
          costLog,
          JSON.stringify({ task: 'draft.sentence', costUsd: opts.logCost, at }) + '\n',
        );
      }
      const items = opts.items ?? [
        { itemId: 'zz.new1', languageCode: 'zz-synthetic' },
        { itemId: 'en.new1', languageCode: 'en' },
      ];
      const where = opts.record ?? 'drafts';
      if (where === 'none') return { runId: 'job-run', items: items.length };
      const dir =
        where === 'drafts'
          ? path.join(fx.drafts, COURSE_ID)
          : mkdtempSync(path.join(tmpdir(), 'soro-other-drafts-'));
      mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'job-run.json');
      writeFileSync(file, JSON.stringify({ runId: 'job-run', items }));
      return {
        runId: 'job-run',
        items: items.length,
        ...(where === 'elsewhere' ? { file } : {}),
      };
    }),
    cmd('check', async () => ({ items: [] })),
    cmd('review assign', async () => ({ assigned: 2 })),
  ];
  const soon = jwt('user-admin', Math.floor((T0 + 4 * 60_000) / 1000));
  const backend = fakeSupabase({
    ...USERS,
    [soon]: USERS[maintainerToken]!,
    ...Object.fromEntries(
      (opts.moreMaintainerTokens ?? []).map((t) => [t, USERS[maintainerToken]!]),
    ),
  });
  const api = testApi({
    fetch: backend.fetchFn,
    commands,
    operations: OPERATIONS,
    roots: { courses: fx.courses, drafts: fx.drafts },
    env: { SORO_COST_LOG: costLog },
    keychain: async () => {
      reads++;
      return opts.keyMissing ? { ok: false, code: 'KEY_UNAVAILABLE' } : { ok: true, key: KEY };
    },
    now: () => clock.t,
  });
  const responses: unknown[] = [];
  const call = async (method: string, p: string, token: string, body?: unknown) => {
    const r = await api(method, p, token, body);
    responses.push(r);
    return r;
  };
  const estimate = async (token = maintainerToken) =>
    call('POST', '/estimates', token, {
      operation: 'draft.sentence',
      courseId: COURSE_ID,
      unitId: 'u2',
    });
  const idOf = (r: Awaited<ReturnType<typeof call>>) =>
    (outcomeOf(r).data as { estimateId: string }).estimateId;
  return { seen, clock, reads: () => reads, call, estimate, idOf, responses, soon };
}

const code = (r: Parameters<typeof outcomeOf>[0]) => outcomeOf(r).errors[0]?.code;
const paid = (seen: Seen[]) => seen.filter((s) => s.name === 'draft' && !s.values.estimate);
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('estimates and paid jobs (written first)', () => {
  it('an estimate runs the command with --estimate, reads no key, and is owner-only', async () => {
    const h = harness();
    const r = await h.estimate();
    expect(r.status).toBe(200);
    expect(outcomeOf(r).data).toMatchObject({
      estimateId: expect.any(String),
      estimateUsd: 0.12,
      fits: true,
      expiresAt: '2026-12-27T12:10:00.000Z',
    });
    expect(h.seen).toEqual([
      expect.objectContaining({
        name: 'draft',
        values: expect.objectContaining({
          estimate: true,
          course: COURSE_ID,
          unit: 'u2',
          task: 'draft.sentence',
        }),
      }),
    ]);
    expect(h.seen[0]!.env).toMatchObject({ GEMINI_API_KEY: undefined, AI_LIVE: undefined });
    expect(h.reads()).toBe(0);
    expect((await h.estimate(reviewerToken)).status).toBe(403);
  });

  it('POST /jobs without confirmed: true → 409 CONFIRMATION_REQUIRED, nothing runs, no key read', async () => {
    const h = harness();
    const id = h.idOf(await h.estimate());
    for (const body of [
      { estimateId: id },
      { estimateId: id, confirmed: false },
      { estimateId: id, confirmed: 'true' },
    ]) {
      const r = await h.call('POST', '/jobs', maintainerToken, body);
      expect(r.status).toBe(409);
      expect(code(r)).toBe('CONFIRMATION_REQUIRED');
    }
    expect(paid(h.seen)).toEqual([]);
    expect(h.reads()).toBe(0);
  });

  it('an unknown, reused or expired estimate → 409 ESTIMATE_STALE, and no key read', async () => {
    const h = harness();
    const unknown = await h.call('POST', '/jobs', maintainerToken, {
      estimateId: 'not-an-estimate',
      confirmed: true,
    });
    expect([unknown.status, code(unknown)]).toEqual([409, 'ESTIMATE_STALE']);
    const id = h.idOf(await h.estimate());
    expect(
      (await h.call('POST', '/jobs', maintainerToken, { estimateId: id, confirmed: true })).status,
    ).toBe(202);
    await settle();
    const reused = await h.call('POST', '/jobs', maintainerToken, {
      estimateId: id,
      confirmed: true,
    });
    expect([reused.status, code(reused)]).toEqual([409, 'ESTIMATE_STALE']);
    const late = h.idOf(await h.estimate());
    h.clock.t += 10 * 60_000 + 1;
    const expired = await h.call('POST', '/jobs', maintainerToken, {
      estimateId: late,
      confirmed: true,
    });
    expect([expired.status, code(expired)]).toEqual([409, 'ESTIMATE_STALE']);
    expect(h.reads()).toBe(1);
  });

  it('inputs changed since the estimate → 409 ESTIMATE_STALE; over the cap → 409 OVER_CAP', async () => {
    let n = 0;
    const h = harness({
      estimate: () => ({
        operation: 'draft.sentence',
        calls: 1,
        estimateUsd: ++n === 1 ? 0.1 : 0.2,
        fits: true,
      }),
    });
    const id = h.idOf(await h.estimate());
    const changed = await h.call('POST', '/jobs', maintainerToken, {
      estimateId: id,
      confirmed: true,
    });
    expect([changed.status, code(changed)]).toEqual([409, 'ESTIMATE_STALE']);
    const over = harness({
      estimate: () => ({ operation: 'draft.sentence', calls: 1, estimateUsd: 2, fits: false }),
    });
    const oid = over.idOf(await over.estimate());
    const r = await over.call('POST', '/jobs', maintainerToken, {
      estimateId: oid,
      confirmed: true,
    });
    expect([r.status, code(r)]).toEqual([409, 'OVER_CAP']);
    expect(h.reads() + over.reads()).toBe(0);
  });

  it('a second paid job while one runs → 409 JOB_RUNNING', async () => {
    let release!: () => void;
    const h = harness({ hold: new Promise<void>((r) => (release = r)) });
    const a = h.idOf(await h.estimate());
    const b = h.idOf(await h.estimate());
    expect(
      (await h.call('POST', '/jobs', maintainerToken, { estimateId: a, confirmed: true })).status,
    ).toBe(202);
    const second = await h.call('POST', '/jobs', maintainerToken, {
      estimateId: b,
      confirmed: true,
    });
    expect([second.status, code(second)]).toEqual([409, 'JOB_RUNNING']);
    release();
    await settle();
    expect(h.reads()).toBe(1);
  });

  it('a confirmed job reads the Keychain once; the key and AI_LIVE reach only its paid step, never a response', async () => {
    const h = harness();
    const id = h.idOf(await h.estimate());
    const started = await h.call('POST', '/jobs', maintainerToken, {
      estimateId: id,
      confirmed: true,
    });
    expect(started.status).toBe(202);
    const jobId = (outcomeOf(started).data as { jobId: string }).jobId;
    await settle();
    const job = await h.call('GET', `/jobs/${jobId}`, maintainerToken);
    expect(outcomeOf(job).data).toMatchObject({
      jobId,
      state: 'succeeded',
      operation: 'draft.sentence',
    });
    expect(h.reads()).toBe(1);
    expect(paid(h.seen)).toHaveLength(1);
    expect(paid(h.seen)[0]!.env).toMatchObject({ GEMINI_API_KEY: KEY, AI_LIVE: '1' });
    for (const s of h.seen.filter((x) => x !== paid(h.seen)[0])) {
      expect(s.env).toMatchObject({ GEMINI_API_KEY: undefined, AI_LIVE: undefined });
    }
    // Then the checks, per language, and the assignment to the caller.
    expect(h.seen.filter((s) => s.name === 'check').map((s) => s.values)).toEqual([
      { language: 'zz-synthetic', items: 'zz.new1' },
      { language: 'en', items: 'en.new1' },
    ]);
    expect(h.seen.find((s) => s.name === 'review assign')!.values).toEqual({
      items: 'zz.new1,en.new1',
      reviewer: 'rev-owner',
    });
    expect(JSON.stringify(h.responses)).not.toContain(KEY);
  });

  it('a poll’s newer token replaces the job’s token for its later steps', async () => {
    let release!: () => void;
    const fresher = `${jwt('user-admin', Math.floor((T0 + 3_600_000) / 1000))}.fresh`;
    const h = harness({
      hold: new Promise<void>((r) => (release = r)),
      moreMaintainerTokens: [fresher],
    });
    const id = h.idOf(await h.estimate());
    const jobId = (
      outcomeOf(await h.call('POST', '/jobs', maintainerToken, { estimateId: id, confirmed: true }))
        .data as { jobId: string }
    ).jobId;
    expect((await h.call('GET', `/jobs/${jobId}`, fresher)).status).toBe(200);
    release();
    await settle();
    expect(h.seen.find((s) => s.name === 'check')!.env.SORO_ADMIN_ACCESS_TOKEN).toBe(fresher);
    expect(h.seen.find((s) => s.name === 'review assign')!.env.SORO_ADMIN_ACCESS_TOKEN).toBe(
      fresher,
    );
  });

  it('a job is not started when the session ends within 5 minutes, and no key is read', async () => {
    const h = harness();
    const id = h.idOf(await h.estimate(h.soon));
    const r = await h.call('POST', '/jobs', h.soon, { estimateId: id, confirmed: true });
    expect([r.status, code(r)]).toEqual([409, 'SESSION_EXPIRING']);
    expect(h.reads()).toBe(0);
  });

  it('without a key in the Keychain the job does not start, and review still works', async () => {
    const h = harness({ keyMissing: true });
    const id = h.idOf(await h.estimate());
    const r = await h.call('POST', '/jobs', maintainerToken, { estimateId: id, confirmed: true });
    expect(code(r)).toBe('KEY_UNAVAILABLE');
    expect(paid(h.seen)).toEqual([]);
  });

  /** Starts a confirmed job and returns its final state. */
  async function runJob(h: ReturnType<typeof harness>) {
    const started = await h.call('POST', '/jobs', maintainerToken, {
      estimateId: h.idOf(await h.estimate()),
      confirmed: true,
    });
    expect(started.status).toBe(202);
    const jobId = (outcomeOf(started).data as { jobId: string }).jobId;
    await settle();
    return outcomeOf(await h.call('GET', `/jobs/${jobId}`, maintainerToken)).data as {
      state: string;
      outcome?: { errors: { code: string }[] };
      result?: { produced: number; checked: number; assigned: number };
      actualUsd?: number;
    };
  }

  it('finds the run’s record where the command wrote it, then checks it and puts it in review', async () => {
    const h = harness({ record: 'elsewhere' });
    const job = await runJob(h);
    expect(job).toMatchObject({
      state: 'succeeded',
      result: { produced: 2, checked: 2, assigned: 2 },
    });
    expect(h.seen.filter((s) => s.name === 'review assign')).toHaveLength(1);
  });

  it('never succeeds when the run’s record cannot be found: nothing is checked or assigned', async () => {
    const h = harness({ record: 'none' });
    const job = await runJob(h);
    expect(job.state).toBe('failed');
    expect(job.outcome?.errors[0]?.code).toBe('RUN_RECORD_MISSING');
    expect(job.result).toEqual({ produced: 0, checked: 0, assigned: 0 });
    expect(h.seen.some((s) => s.name === 'check' || s.name === 'review assign')).toBe(false);
  });

  it('never succeeds when the run produced nothing', async () => {
    const h = harness({ items: [] });
    const job = await runJob(h);
    expect(job.state).toBe('failed');
    expect(job.outcome?.errors[0]?.code).toBe('NOTHING_PRODUCED');
    expect(h.seen.some((s) => s.name === 'review assign')).toBe(false);
  });

  it('counts a call logged in the same second the job started (the log keeps whole seconds)', async () => {
    const h = harness({ logCost: 0.066393 });
    h.clock.t = T0 + 400; // the job starts 0.4 s into the second; the log says :00
    const job = await runJob(h);
    expect(job.actualUsd).toBe(0.066393);
  });

  it('an unreviewed earlier draft of the unit → 409 UNREVIEWED_DRAFT, unless the caller confirms replacing it', async () => {
    const withEarlier = () => ({
      operation: 'draft.sentence',
      calls: 1,
      estimateUsd: 0.12,
      fits: true,
      route: { provider: 'google', model: 'gemini-4-neon' },
      cap: { tasks: ['draft.sentence'], limitUsd: 15, spentUsd: 1, leftUsd: 14 },
      unreviewedDraft: { runId: 'r4', createdAt: '2026-12-27T20:04:45Z', undecided: 74 },
    });
    const refused = harness({ estimate: withEarlier });
    const r = await refused.call('POST', '/jobs', maintainerToken, {
      estimateId: refused.idOf(await refused.estimate()),
      confirmed: true,
    });
    expect(r.status).toBe(409);
    expect(code(r)).toBe('UNREVIEWED_DRAFT');
    expect(refused.reads()).toBe(0);
    expect(paid(refused.seen)).toEqual([]);

    const confirmed = harness({ estimate: withEarlier });
    const ok = await confirmed.call('POST', '/jobs', maintainerToken, {
      estimateId: confirmed.idOf(await confirmed.estimate()),
      confirmed: true,
      replaceUnreviewed: true,
    });
    expect(ok.status).toBe(202);
  });

  it('an approved draft of the step → 409 APPROVED_DRAFT, unless the caller confirms drafting it again', async () => {
    const withApproved = () => ({
      operation: 'draft.item',
      calls: 1,
      estimateUsd: 0.12,
      fits: true,
      route: { provider: 'google', model: 'gemini-4-neon' },
      cap: { tasks: ['draft.item'], limitUsd: 15, spentUsd: 1, leftUsd: 14 },
      approvedDraft: { runId: 'r4', createdAt: '2026-12-27T20:04:45Z', approved: 74 },
    });
    const refused = harness({ estimate: withApproved });
    const r = await refused.call('POST', '/jobs', maintainerToken, {
      estimateId: refused.idOf(await refused.estimate()),
      confirmed: true,
    });
    expect(r.status).toBe(409);
    expect(code(r)).toBe('APPROVED_DRAFT');
    expect(refused.reads()).toBe(0);
    expect(paid(refused.seen)).toEqual([]);

    const confirmed = harness({ estimate: withApproved });
    const ok = await confirmed.call('POST', '/jobs', maintainerToken, {
      estimateId: confirmed.idOf(await confirmed.estimate()),
      confirmed: true,
      replaceApproved: true,
    });
    expect(ok.status).toBe(202);
  });
});
