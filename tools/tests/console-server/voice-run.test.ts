// Voicing a unit through the console, end to end (2026-12-28): the bridge's real routes and the
// real `content synthesize`, `draft pending`, `draft submit`, `check` and `review` commands, with a
// fixture voice and a fake backend. A voicing job used to stop with "reused.filter is not a
// function" once its clips were made, paid for and checked, so none reached audio review.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFixtureTts } from '@soro/ai';
import type { ContentItem } from '@soro/content-schema';
import { checkCommand } from '../../src/commands/check.ts';
import { draftPendingCommand, draftSubmitCommand } from '../../src/commands/draft.ts';
import { reviewCommands } from '../../src/commands/review.ts';
import { synthesizeCommand } from '../../src/commands/synthesize.ts';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { pcm16MonoWav } from '../../src/lib/carrier-trim.ts';
import type { Row } from '../fixtures/console/build.ts';
import { backendEnv, type Call } from '../helpers/fake-backend.ts';
import { budgetsFor } from '../helpers/ai.ts';
import { read, setup, write, type Json } from '../helpers/draft.ts';
import { fakeSupabase, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApiAt } from './bridge.ts';
import { contentHandler } from './content-backend.ts';

const COURSE = 'zz-synthetic-dev';
const T0 = Date.parse('2026-12-27T12:00:00Z');
const RATE = 24000;

/** Speech and silence, in seconds, as a WAV. */
const speech = (...parts: [number, boolean][]) =>
  pcm16MonoWav(
    Int16Array.from(
      parts.flatMap(([s, loud]) =>
        Array.from({ length: s * RATE }, (_, i) => (loud ? (i % 2 ? 9000 : -9000) : 0)),
      ),
    ),
    RATE,
  );
const CLEAR = speech([0.6, true], [0.35, false], [0.4, true]);
const NO_PAUSE = speech([1.2, true]);

function bridge() {
  const s = setup([]);
  write(path.join(s.root, 'ai/config/budgets.json'), budgetsFor('tts.synthesize'));
  const ttsFile = path.join(s.root, 'content/languages/zz-synthetic/tts.json');
  write(ttsFile, { ...read(ttsFile), pronunciation: { carrierPhrase: 'la… {word}.' } });
  // Unit 1 approved and not voiced yet.
  const itemsFile = path.join(s.courseDir, 'items.json');
  const items = (read(itemsFile) as (ContentItem & Json)[])
    .filter((i) => i.kind === 'text')
    .map(({ audioItemId: _a, ...i }) => i as ContentItem & Json);
  write(itemsFile, items);
  const rows: Row[] = items.map((i) => ({
    item_id: i.itemId,
    version: i.version,
    language_code: i.languageCode,
    kind: i.kind,
    content_type: i.contentType ?? i.kind,
    text: i.text ?? null,
    media_path: null,
    sha256: null,
    bytes: null,
    approval_status: i.approval.status,
    approval: i.approval,
    provenance: i.provenance,
    withdrawn: i.withdrawn,
  }));
  const content = contentHandler(rows);
  let refuse = '';
  const backend = fakeSupabase(USERS, (call: Call) =>
    refuse && call.url.endsWith(refuse)
      ? { status: 503, body: { message: 'UNAVAILABLE' } }
      : content(call),
  );
  const google = createFixtureTts('google');
  const plain = google.synthesize.bind(google);
  let audio: (text: string) => Uint8Array = () => CLEAR;
  let failFrom = Infinity;
  google.synthesize = async (req) => {
    if (google.calls.length >= failFrom) return { ok: false, error: 'PROVIDER_ERROR' };
    const r = await plain(req);
    return r.ok ? { ...r, value: { ...r.value, audio: audio(req.text) } } : r;
  };
  let n = 0;
  const now = () => new Date(T0 + n * 60_000);
  const api = testApiAt(s.root, {
    fetch: backend.fetchFn,
    commands: [
      synthesizeCommand({
        fetchFn: backend.fetchFn,
        providers: () => ({ google }),
        now,
        newRunId: () => `voice${n}`,
      }),
      draftPendingCommand(backend.fetchFn),
      draftSubmitCommand(backend.fetchFn, now),
      checkCommand(backend.fetchFn, now),
      ...reviewCommands(backend.fetchFn, now),
    ],
    operations: OPERATIONS,
    roots: { courses: path.join(s.root, 'content/fixtures'), drafts: s.draftsDir },
    env: {
      SORO_COST_LOG: path.join(s.root, 'cost.jsonl'),
      SORO_AUDIO_CACHE: path.join(s.root, 'clips'),
    },
    keychain: async () => ({ ok: true, key: 'not-a-real-key' }),
    now: () => T0,
  });
  const call = (method: string, p: string, body?: unknown, token = maintainerToken) =>
    api(method, p, token, body);
  const estimate = async () =>
    outcomeOf(
      await call('POST', '/estimates', { operation: 'synthesize', courseId: COURSE, unitId: 'u1' }),
    ).data as { estimateId: string; calls: number; cachedFree: number; sources: string[] };
  async function voice() {
    n++;
    const started = await call('POST', '/jobs', {
      estimateId: (await estimate()).estimateId,
      confirmed: true,
    });
    expect(outcomeOf(started).errors).toEqual([]);
    const { jobId } = outcomeOf(started).data as { jobId: string };
    for (;;) {
      const job = outcomeOf(await call('GET', `/jobs/${jobId}`)).data as {
        jobId: string;
        state: string;
        outcome: { data?: Json; errors: { code: string; message: string }[]; warnings: Json[] };
        result: { produced: number; checked: number; assigned: number };
      };
      if (job.state !== 'running') return job;
      await new Promise((r) => setTimeout(r, 5));
    }
  }
  const saved = `/courses/${COURSE}/units/u1/saved-runs`;
  return {
    ...{ rows, estimate, voice, google, call, saved, fetchFn: backend.fetchFn, now, s },
    audio: (f: typeof audio) => (audio = f),
    failFrom: (k: number) => (failFrom = k),
    refuse: (rpc: string) => (refuse = rpc),
    /** The texts with clips waiting in audio review (a word is also listed as a sentence's tile). */
    inAudioReview: async () => [
      ...new Set(
        (
          outcomeOf(await call('GET', `/courses/${COURSE}/units/u1/review?pass=audio`)).data as {
            text: { itemId: string };
          }[]
        ).map((e) => e.text.itemId),
      ),
    ],
    pending: async () => (outcomeOf(await call('GET', saved)).data as { runs: Json[] }).runs,
    runFile: (id: string) => path.join(s.draftsDir, COURSE, `${id}.json`),
  };
}

describe('voicing a unit through the console', () => {
  it('ends with every clip in audio review when some were already cached and some are new', async () => {
    const b = bridge();
    // An earlier run made some clips, then the provider failed before any reached the backend.
    const all = (await b.estimate()).calls;
    b.failFrom(3);
    b.refuse('/content_submit_drafts');
    expect((await b.voice()).state).toBe('failed');
    writeFileSync(b.runFile('voice1'), '{}');
    b.failFrom(Infinity);
    b.refuse('');
    const e = await b.estimate();
    expect(e).toMatchObject({ cachedFree: 3, calls: all - 3 });

    const job = await b.voice();
    expect(job.outcome.errors).toEqual([]);
    expect(job.state).toBe('succeeded');
    expect(job.outcome.data).toMatchObject({ reused: 3, generated: all - 3 });
    expect(job.result).toEqual({ produced: all, checked: all, assigned: all });
    expect((await b.inAudioReview()).sort()).toEqual([...e.sources].sort());
    expect(b.google.calls).toHaveLength(all);
    // What is in review is not voiced, or paid for, again.
    expect(await b.estimate()).toMatchObject({ calls: 0, cachedFree: 0, sources: [] });
    expect(await b.pending()).toEqual([]);
  });

  it('puts clips a stopped run left behind in review, with no provider call', async () => {
    const b = bridge();
    for (const [i, rpc] of [
      '/content_submit_drafts',
      '/content_record_checks',
      '/content_assign_review',
    ].entries()) {
      const c = i ? bridge() : b;
      c.refuse(rpc);
      const job = await c.voice();
      expect(job.outcome.errors[0]).toMatchObject({ code: 'RUN_NOT_SUBMITTED' });
      expect(await c.inAudioReview()).toEqual([]);
      const calls = c.google.calls.length;
      expect(await c.pending()).toEqual([
        expect.objectContaining({ runId: 'voice1', task: 'tts.synthesize', items: calls }),
      ]);
      c.refuse('');
      const r = outcomeOf(await c.call('POST', c.saved));
      expect(r).toMatchObject({ ok: true, data: { runs: ['voice1'], assigned: calls } });
      expect(await c.inAudioReview()).toHaveLength(calls);
      expect(c.google.calls).toHaveLength(calls);
      expect(await c.pending()).toEqual([]);
      // Again: nothing left to do.
      expect(outcomeOf(await c.call('POST', c.saved)).data).toEqual({ runs: [], assigned: 0 });
    }
    expect((await b.call('POST', b.saved, undefined, reviewerToken)).status).toBe(403);
  });

  // 2026-12-29: every clip failed the `schema` check, because the backend was never sent its
  // file's fingerprint and size.
  it('clips pass the checks and are listed once each', async () => {
    const b = bridge();
    await b.voice();
    const clips = b.rows.filter((r) => r.kind === 'audio');
    expect(clips.length).toBeGreaterThan(0);
    for (const c of clips) {
      expect(c.approval.validation, c.item_id).toMatchObject({ verdict: 'approve' });
    }
    const entries = outcomeOf(await b.call('GET', `/courses/${COURSE}/units/u1/review?pass=audio`))
      .data as { takes: { itemId: string }[]; flags: unknown[] }[];
    expect(entries.flatMap((e) => e.flags)).toEqual([]);
    const listed = entries.map((e) => e.takes[0]!.itemId);
    expect(listed).toHaveLength(new Set(listed).size);
  });

  it('repairs clips submitted without them: draft submit fills them in, check --recheck passes', async () => {
    const b = bridge();
    await b.voice();
    const calls = b.google.calls.length;
    const clips = b.rows.filter((r) => r.kind === 'audio');
    const ctx = {
      repoRoot: b.s.root,
      homeDir: b.s.root,
      env: { ...backendEnv, SORO_DRAFTS_ROOT: b.s.draftsDir },
    };
    for (const c of clips) Object.assign(c, { sha256: null, bytes: null });
    clips[0]!.approval_status = 'approved';
    const submit = () =>
      draftSubmitCommand(b.fetchFn, b.now).run(
        { course: COURSE, run: 'voice1', courses: path.join(b.s.root, 'content/fixtures') },
        ctx,
      );
    const recheck = () =>
      checkCommand(b.fetchFn, b.now).run({ language: 'zz-synthetic', recheck: true }, ctx);
    await recheck();
    expect(clips[1]!.approval.validation).toMatchObject({ verdict: 'review' });

    // A file that is not the one recorded: nothing is filled in for it.
    const file = path.join(b.s.draftsDir, COURSE, clips[1]!.media_path!);
    const audio = readFileSync(file);
    writeFileSync(file, 'other');
    expect(await submit()).toMatchObject({
      ok: true,
      data: { submitted: 0, mediaRecorded: clips.length - 1 },
      warnings: [{ code: 'MEDIA_HASH_MISMATCH', itemId: clips[1]!.item_id }],
    });
    expect(clips[1]!.sha256).toBeNull();
    writeFileSync(file, audio);
    expect(await submit()).toMatchObject({ data: { mediaRecorded: 1 }, warnings: [] });
    expect(await submit()).toMatchObject({ data: { mediaRecorded: 0 }, warnings: [] });

    await recheck();
    expect(clips.map((c) => c.approval_status)).toEqual([
      'approved',
      ...clips.slice(1).map(() => 'in_review'),
    ]);
    for (const c of clips.slice(1)) {
      expect(c.approval.validation).toMatchObject({ verdict: 'approve' });
    }
    expect(b.google.calls).toHaveLength(calls);
  });

  it('keeps and queues the clips made before the provider failed', async () => {
    const b = bridge();
    b.failFrom(2);
    const job = await b.voice();
    expect(job.state).toBe('succeeded');
    expect(await b.inAudioReview()).toHaveLength(2);
    expect(job.outcome.warnings).toContainEqual(
      expect.objectContaining({ code: 'PROVIDER_ERROR' }),
    );
  });

  it('makes a new take of a cached clip that cannot be trimmed, one a run', async () => {
    const b = bridge();
    const first = 'zz.wA';
    const text = b.rows.find((r) => r.item_id === first)!.text!;
    b.audio((said) => (said === `la… ${text}.` ? NO_PAUSE : CLEAR));
    const job = await b.voice();
    expect(job.state).toBe('succeeded');
    expect(await b.inAudioReview()).not.toContain(first);
    const calls = b.google.calls.length;
    // Still no pause: one more call, and the run says plainly that it made nothing.
    expect(await b.estimate()).toMatchObject({ sources: [first], calls: 1, cachedFree: 0 });
    const none = await b.voice();
    expect(none.state).toBe('failed');
    expect(none.outcome.errors[0]).toMatchObject({ code: 'NOTHING_PRODUCED' });
    expect(none.outcome.errors[0]!.message).toContain('no clear pause');
    expect(b.google.calls).toHaveLength(calls + 1);
    b.audio(() => CLEAR);
    expect((await b.voice()).state).toBe('succeeded');
    expect(b.google.calls).toHaveLength(calls + 2);
    expect(await b.inAudioReview()).toContain(first);
  });

  it('lists the unit’s runs, newest first, so a page opened again shows how the last one ended', async () => {
    const b = bridge();
    b.refuse('/content_assign_review');
    const job = await b.voice();
    const jobs = async (unit: string) =>
      (
        outcomeOf(await b.call('GET', `/jobs?courseId=${COURSE}&unitId=${unit}`)).data as {
          jobs: Json[];
        }
      ).jobs;
    expect(await jobs('u1')).toEqual([
      expect.objectContaining({ jobId: job.jobId, operation: 'synthesize', state: 'failed' }),
    ]);
    expect(await jobs('u2')).toEqual([]);
    expect(JSON.parse(readFileSync(b.runFile('voice1'), 'utf8')).items.length).toBeGreaterThan(0);
  });
});
