// Spec 002 T076, T077 (FR-028a; research D10), written first.
// `soro review reports accept-answer` submits a learner's answer (NFC, as the reviewer edited it)
// as an accepted answer of the exercise's source and direction, human-authored with
// `problemReport`, runs the checks, assigns it to the caller and returns its ValidationResult.
// `soro review decide` then resolves exactly those reports when, and only when, it approves it.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { checkCommand } from '../src/commands/check.ts';
import { reviewCommands, reviewReportsCommands } from '../src/commands/review.ts';
import { buildConsoleFixtures, COURSE_ID, type Row } from './fixtures/console/build.ts';
import { contentHandler } from './console-server/content-backend.ts';
import { backendEnv, captureIo, fakeBackend, type Call } from './helpers/fake-backend.ts';
import { repoRoot } from './console-server/bridge.ts';

const NOW = new Date('2026-12-27T12:00:00Z');
const REPORTS = ['3f0c9a52-6d1e-4b7a-9c2e-0a1b2c3d4e5f', '9b1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6'];

function setup(opts: { admin?: boolean; rows?: Row[] } = {}) {
  const fx = buildConsoleFixtures();
  const rows = opts.rows ?? fx.rows;
  const content = contentHandler(rows, {
    who: { userId: 'user-rev', reviewerId: 'rev-zz-01', admin: opts.admin !== false },
  });
  const resolved: unknown[] = [];
  const handler = (call: Call) => {
    const p = new URL(call.url).pathname;
    if (p === '/rest/v1/rpc/problem_reports_resolve') {
      resolved.push(call.body);
      return { body: { resolved: 2 } };
    }
    if (p === '/rest/v1/rpc/problem_reports_list') {
      return {
        body: [
          {
            exerciseId: 'l1.e03',
            reportIds: REPORTS,
            reasons: { correctRejected: 2 },
            answers: [],
          },
        ],
      };
    }
    return content(call);
  };
  const be = fakeBackend(handler);
  const run = async (argv: string[]) => {
    const io = captureIo();
    const code = await main(
      [...argv, '--json'],
      {
        repoRoot,
        env: { ...backendEnv, SORO_COURSES_ROOT: fx.courses, SORO_DRAFTS_ROOT: fx.drafts },
        homeDir: fx.base,
      },
      io.io,
      [
        ...reviewCommands(be.fetchFn, () => NOW),
        ...reviewReportsCommands(be.fetchFn, () => NOW),
        checkCommand(be.fetchFn, () => NOW),
      ],
    );
    return { code, out: io.last() };
  };
  return { fx, be, rows, resolved, run };
}

const rpcs = (calls: Call[]) =>
  calls
    .map((c) => new URL(c.url).pathname)
    .filter((p) => p.startsWith('/rest/v1/rpc/'))
    .map((p) => p.slice('/rest/v1/rpc/'.length));
const accept = (
  s: ReturnType<typeof setup>,
  answer: string,
  more: string[] = ['--reports', REPORTS.join(',')],
) =>
  s.run([
    'review',
    'reports',
    'accept-answer',
    '--course',
    COURSE_ID,
    '--exercise',
    'l1.e03',
    '--answer',
    answer,
    ...more,
  ]);

describe('soro review reports accept-answer', () => {
  it('submits the answer (NFC) for the exercise’s source and direction, checks it and assigns it to the caller', async () => {
    const s = setup();
    // l1.e03: a typeTranslation from the base language into the target (baseToTarget), of li.wA.
    const typed = 'בָּכָ'.normalize('NFD');
    const { code, out } = await accept(s, typed);
    expect(code).toBe(0);
    expect(rpcs(s.be.calls)).toEqual([
      'content_submit_drafts',
      'content_policy_state',
      'content_record_checks',
      'content_assign_review',
    ]);
    const item = (
      s.be.calls.find((c) => c.url.endsWith('content_submit_drafts'))!.body as {
        items: { itemId: string }[];
      }
    ).items[0]!;
    expect(item).toMatchObject({
      version: 1,
      languageCode: 'zz-synthetic',
      kind: 'text',
      text: typed.normalize('NFC'),
      provenance: {
        origin: 'humanAuthored',
        author: 'rev-zz-01',
        createdAt: '2026-12-27T12:00:00Z',
        problemReport: { exerciseId: 'l1.e03', reportIds: REPORTS },
      },
    });
    expect(out.data).toMatchObject({
      itemId: item.itemId,
      exerciseId: 'l1.e03',
      source: { learningItemId: 'li.wA', direction: 'baseToTarget' },
      status: 'in_review',
      validation: { itemId: item.itemId, itemVersion: 1 },
    });
    // A run record links it to its learning item, for `content pull` once it is approved.
    const runs = readdirSync(path.join(s.fx.drafts, COURSE_ID)).filter((f) =>
      f.startsWith('accept-'),
    );
    const run = JSON.parse(readFileSync(path.join(s.fx.drafts, COURSE_ID, runs[0]!), 'utf8'));
    expect(run.alternatives).toEqual([
      { learningItemId: 'li.wA', direction: 'baseToTarget', itemIds: [item.itemId] },
    ]);
  });

  it('without --reports, uses the exercise’s open reports', async () => {
    const s = setup();
    expect((await accept(s, 'בָּכָ', [])).code).toBe(0);
    expect(rpcs(s.be.calls)[0]).toBe('problem_reports_list');
  });

  it('refuses an answer over 200 code points after NFC, and a non-admin, before anything changes', async () => {
    const s = setup();
    const long = await accept(s, 'ב'.repeat(201));
    expect(long.out.errors[0].code).toBe('ANSWER_TOO_LONG');
    expect(rpcs(s.be.calls)).toEqual([]);
    const n = setup({ admin: false });
    const r = await accept(n, 'בָּכָ');
    expect(r.out.errors[0].code).toBe('FORBIDDEN');
    expect(rpcs(n.be.calls)).toEqual(['content_submit_drafts']);
  });

  it('refuses an exercise that is not in the course', async () => {
    const s = setup();
    const r = await s.run([
      'review',
      'reports',
      'accept-answer',
      '--course',
      COURSE_ID,
      '--exercise',
      'no.such',
      '--answer',
      'x',
      '--reports',
      REPORTS[0]!,
    ]);
    expect(r.out.errors[0].code).toBe('EXERCISE_NOT_FOUND');
  });
});

describe('soro review decide resolves the reports of an accepted answer (T077)', () => {
  async function accepted() {
    const s = setup();
    const { out } = await accept(s, 'בָּכָ');
    return { s, itemId: out.data.itemId as string };
  }

  it('approving it resolves exactly those reports as corrected, "answer accepted"', async () => {
    const { s, itemId } = await accepted();
    const r = await s.run(['review', 'decide', '--item', itemId, '--approve']);
    expect(r.code).toBe(0);
    expect(s.resolved).toEqual([
      {
        p: {
          exerciseId: 'l1.e03',
          reportIds: REPORTS,
          resolution: 'corrected',
          note: 'answer accepted',
        },
      },
    ]);
  });

  it('requesting changes on it resolves nothing', async () => {
    const { s, itemId } = await accepted();
    expect(
      (await s.run(['review', 'decide', '--item', itemId, '--request-changes', '--note', 'marks']))
        .code,
    ).toBe(0);
    expect(s.resolved).toEqual([]);
  });

  it('an item without problemReport triggers no resolve call', async () => {
    const s = setup();
    expect((await s.run(['review', 'decide', '--item', 'zz.wA', '--approve'])).code).toBe(0);
    expect(s.resolved).toEqual([]);
    expect(rpcs(s.be.calls)).toEqual(['content_review_decision']);
  });
});
