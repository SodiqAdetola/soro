// Replacing a unit's sentence draft through the console, end to end (2026-12-28): the bridge's
// real routes and the real `draft`, `check`, `review` commands, with a recorded provider and a
// backend that refuses an item version it already has, as the real one does. A sentence run
// shares its word and name tiles (IDs from their text) with earlier runs, so submitting a second
// run used to be refused whole (CONFLICT) after it was paid for, and the first was never
// superseded.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFixtureTextProvider } from '@soro/ai';
import { checkCommand } from '../../src/commands/check.ts';
import { baseTileId, draftCommand, draftSubmitCommand } from '../../src/commands/draft.ts';
import { reviewCommands } from '../../src/commands/review.ts';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import type { Row } from '../fixtures/console/build.ts';
import type { Call } from '../helpers/fake-backend.ts';
import { setup, wA, wD, wG } from '../helpers/draft.ts';
import { fakeSupabase, maintainerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApiAt } from './bridge.ts';
import { contentHandler } from './content-backend.ts';

const COURSE = 'zz-synthetic-dev';
const T0 = Date.parse('2026-12-27T12:00:00Z');
const again = baseTileId('en', 'again');

function bridge() {
  const s = setup([]);
  const rows: Row[] = [];
  const content = contentHandler(rows);
  let refuseSubmit = false;
  const extra: { text: string; meaning: string; learningItemIds: string[] }[] = [];
  const backend = fakeSupabase(USERS, (call: Call) =>
    refuseSubmit && call.url.endsWith('/content_submit_drafts')
      ? { status: 409, body: { message: 'CONFLICT' } }
      : content(call),
  );
  let n = 0;
  let calls = 0;
  const now = () => new Date(T0 + n * 60_000);
  const commands = [
    draftCommand({
      fetchFn: backend.fetchFn,
      now,
      newRunId: () => `run${n}`,
      providers: () => {
        calls++;
        return {
          fixture: createFixtureTextProvider([
            {
              task: 'draft.sentence',
              costUsd: 0.01,
              response: JSON.stringify({
                sentences: [
                  { text: wG + wA, meaning: `test again GA`, learningItemIds: ['li.wG', 'li.wA'] },
                  { text: wG + wD, meaning: `fresh${n} GD`, learningItemIds: ['li.wG', 'li.wD'] },
                  ...extra,
                ],
              }),
            },
          ]),
        };
      },
    }),
    draftSubmitCommand(backend.fetchFn, now),
    checkCommand(backend.fetchFn, now),
    ...reviewCommands(backend.fetchFn, now),
  ];
  const api = testApiAt(s.root, {
    fetch: backend.fetchFn,
    commands,
    operations: OPERATIONS,
    roots: { courses: path.join(s.root, 'content/fixtures'), drafts: s.draftsDir },
    env: { SORO_COST_LOG: path.join(s.root, 'cost.jsonl') },
    keychain: async () => ({ ok: true, key: 'not-a-real-key' }),
    now: () => T0,
  });
  const call = (method: string, p: string, body?: unknown) => api(method, p, maintainerToken, body);
  /** Estimate, confirm (replacing any earlier draft, or adding to it), and wait for the job. */
  async function draft(replace = true) {
    n++;
    const est = outcomeOf(
      await call('POST', '/estimates', {
        operation: 'draft.sentence',
        courseId: COURSE,
        unitId: 'u2',
        count: 2,
        ...(replace ? { replace: true } : {}),
      }),
    );
    expect(est.errors).toEqual([]);
    const started = await call('POST', '/jobs', {
      estimateId: (est.data as { estimateId: string }).estimateId,
      confirmed: true,
      replaceUnreviewed: true,
      replaceApproved: true,
    });
    expect(outcomeOf(started).errors).toEqual([]);
    const { jobId } = outcomeOf(started).data as { jobId: string };
    for (;;) {
      const job = outcomeOf(await call('GET', `/jobs/${jobId}`)).data as {
        state: string;
        outcome?: { errors: { code: string; message?: string }[] };
        result?: unknown;
      };
      if (job.state !== 'running') return job;
      await new Promise((r) => setTimeout(r, 5));
    }
  }
  const queued = async () =>
    (
      outcomeOf(await call('GET', `/courses/${COURSE}/units/u2/review?pass=text`)).data as {
        id: string;
      }[]
    ).map((e) => e.id);
  const file = (id: string) => path.join(s.draftsDir, COURSE, `${id}.json`);
  const record = (id: string) => JSON.parse(readFileSync(file(id), 'utf8'));
  const row = (id: string, version = 1) =>
    rows.find((r) => r.item_id === id && r.version === version);
  return {
    ...{ rows, draft, queued, record, row, file, commands, s },
    providerCalls: () => calls,
    /** Another sentence for the next run's response. */
    next: (s: (typeof extra)[number]) => extra.push(s),
    refuse: (v: boolean) => (refuseSubmit = v),
    ctx: { ...s.ctx, env: { ...s.ctx.env, SORO_ADMIN_ACCESS_TOKEN: maintainerToken } },
  };
}

describe('replacing a sentence draft through the console', () => {
  it('replaces an unreviewed draft: the new sentences are queued, the old ones superseded', async () => {
    const b = bridge();
    expect((await b.draft()).state).toBe('succeeded');
    expect(await b.queued()).toEqual(['s.u2.run1.1', 's.u2.run1.2']);
    const job = await b.draft();
    expect(job.outcome?.errors).toEqual([]);
    expect(job.state).toBe('succeeded');
    expect(b.record('run1')).toMatchObject({ supersededBy: 'run2' });
    expect(b.record('run2').supersededBy).toBeUndefined();
    expect(await b.queued()).toEqual(['s.u2.run2.1', 's.u2.run2.2']);
    // Nor does the list by item show the replaced run; a shared tile stays.
    const byItem = await b.commands
      .find((c) => c.name === 'review queue')!
      .run({ by: 'item', drafts: b.s.draftsDir }, b.ctx);
    const listed = (byItem.data as { itemId: string }[]).map((i) => i.itemId);
    expect(listed.filter((id) => id.includes('run1'))).toEqual([]);
    expect(listed).toContain(again);
    // The shared tile is the same item, still waiting for its one decision.
    expect(b.rows.filter((r) => r.item_id === again).map((r) => r.approval_status)).toEqual([
      'in_review',
    ]);
  });

  it('adds to a draft in review, or approved, without replacing any of it', async () => {
    const b = bridge();
    await b.draft();
    b.row('draft.u2.run1.1')!.approval_status = 'approved';
    // The second run's sentences are near-duplicates of the first's: only a new one is added.
    b.next({ text: wA + wD, meaning: 'fresh AD', learningItemIds: ['li.wA', 'li.wD'] });
    const job = await b.draft(false);
    expect(job.outcome?.errors).toEqual([]);
    expect(b.record('run1').supersededBy).toBeUndefined();
    expect(b.record('run2')).toMatchObject({ adds: true });
    expect(b.record('run2').sentences).toHaveLength(1);
    expect(b.row('draft.u2.run1.1')!.approval_status).toBe('approved');
    expect(await b.queued()).toEqual(expect.arrayContaining(['s.u2.run1.2', 's.u2.run2.3']));
  });

  it('adding takes the place of a sentence sent back, and of no other', async () => {
    const b = bridge();
    await b.draft();
    b.row('draft.u2.run1.1')!.approval_status = 'changes_requested';
    b.next({ text: wA + wD, meaning: 'fresh AD', learningItemIds: ['li.wA', 'li.wD'] });
    expect((await b.draft(false)).state).toBe('succeeded');
    expect(b.record('run2').replacesSentenceIds).toEqual(['s.u2.run1.1']);
    expect(await b.queued()).toEqual(['s.u2.run1.2', 's.u2.run2.3']);
  });

  it('keeps an approved shared tile approved, and asks again about a rejected one', async () => {
    const b = bridge();
    await b.draft();
    b.row(again)!.approval_status = 'approved';
    expect((await b.draft()).state).toBe('succeeded');
    expect(b.rows.filter((r) => r.item_id === again)).toHaveLength(1);
    expect(b.row(again)!.approval_status).toBe('approved');

    b.row(again)!.approval_status = 'changes_requested';
    expect((await b.draft()).state).toBe('succeeded');
    expect(b.row(again)!.approval_status).toBe('changes_requested');
    expect(b.row(again, 2)!.approval_status).toBe('in_review');
    const tile = b.record('run3').items.find((i: { itemId: string }) => i.itemId === again);
    expect(tile.version).toBe(2);
  });

  it('a refused submission keeps the paid run and the old draft; `draft submit` recovers it', async () => {
    const b = bridge();
    await b.draft();
    b.refuse(true);
    const job = await b.draft();
    expect(job.state).toBe('failed');
    expect(job.outcome!.errors[0]).toMatchObject({ code: 'RUN_NOT_SUBMITTED' });
    expect(job.outcome!.errors[0]!.message).toContain('CONFLICT');
    // Nothing replaced the old draft, so it is still the one in review.
    expect(b.record('run1').supersededBy).toBeUndefined();
    expect(b.record('run2').sentences).toHaveLength(2);

    b.refuse(false);
    const calls = b.providerCalls();
    const submit = b.commands.find((c) => c.name === 'draft submit')!;
    const values = { course: COURSE, run: 'run2', drafts: b.s.draftsDir };
    const r = await submit.run(values, b.ctx);
    expect(r).toMatchObject({ ok: true, data: { superseded: [{ runId: 'run1' }] } });
    expect((r.data as { toReview: string[] }).toReview).toContain(again);
    // Submitting it again adds nothing.
    expect(await submit.run(values, b.ctx)).toMatchObject({ ok: true, data: { submitted: 0 } });
    expect(b.providerCalls()).toBe(calls);
    // A superseded run is never submitted.
    expect(await submit.run({ ...values, run: 'run1' }, b.ctx)).toMatchObject({
      ok: false,
      errors: [{ code: 'RUN_SUPERSEDED' }],
    });
    writeFileSync(b.file('bad'), '{');
    expect(await submit.run({ ...values, run: 'bad' }, b.ctx)).toMatchObject({
      ok: false,
      errors: [{ code: 'RUN_RECORD_INVALID' }],
    });
  });
});
