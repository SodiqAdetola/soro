// Spec 002 T049 (FR-022, FR-023; research D9, O1), written first: choosing a take approves that
// version and requests changes on every other take still in review ("another take chosen"), one
// `review decide --item` call per version; the backend requests are exactly those of the same
// commands run from the terminal.
import { describe, expect, it } from 'vitest';
import { main } from '../../src/cli.ts';
import { reviewCommands } from '../../src/commands/review.ts';
import { buildConsoleFixtures, COURSE_ID, LANGUAGE } from '../fixtures/console/build.ts';
import { captureIo, fakeBackend } from '../helpers/fake-backend.ts';
import { contentHandler } from './content-backend.ts';
import { fakeSupabase, reviewerToken, USERS } from './auth-fixtures.ts';
import { BACKEND_ENV, outcomeOf, repoRoot, testApi } from './bridge.ts';
import { OPERATIONS } from '../../src/console-server/routes.ts';

const AUTH = new Set(['/auth/v1/user', '/rest/v1/content_reviewers']);
const strip = (calls: { url: string; method: string; body: unknown }[]) =>
  calls.filter((c) => !AUTH.has(new URL(c.url).pathname));

async function viaCli(argvs: string[][]) {
  const fx = buildConsoleFixtures();
  const be = fakeBackend(contentHandler(fx.rows));
  for (const argv of argvs) {
    await main(
      [...argv, '--json'],
      {
        repoRoot,
        env: {
          ...BACKEND_ENV,
          SORO_ADMIN_ACCESS_TOKEN: reviewerToken,
          SORO_COURSES_ROOT: fx.courses,
        },
        homeDir: '/nonexistent',
      },
      captureIo().io,
      reviewCommands(be.fetchFn),
    );
  }
  return { calls: strip(be.calls), rows: fx.rows };
}

async function viaBridge(body: unknown, path = '/takes/choose') {
  const fx = buildConsoleFixtures();
  const handler = contentHandler(fx.rows);
  const be = fakeSupabase(USERS, (c) => handler(c));
  const api = testApi({
    fetch: be.fetchFn,
    commands: reviewCommands(be.fetchFn),
    operations: OPERATIONS,
    roots: { courses: fx.courses },
  });
  const r = await api('POST', path, reviewerToken, body);
  return { r, calls: strip(be.calls), rows: fx.rows };
}

const status = (rows: { item_id: string; version: number; approval_status: string }[]) =>
  rows.filter((r) => r.item_id === 'zz.aG').map((r) => [r.version, r.approval_status]);

describe('POST /takes/choose', () => {
  it('approves the chosen take and requests changes on the others, as the CLI would', async () => {
    const bridge = await viaBridge({ courseId: COURSE_ID, itemId: 'zz.aG', version: 3 });
    expect(bridge.r.status).toBe(200);
    expect(outcomeOf(bridge.r)).toMatchObject({
      ok: true,
      data: {
        chosen: { itemId: 'zz.aG', version: 3 },
        others: [
          { version: 2, ok: true },
          { version: 4, ok: true },
        ],
      },
    });
    const cli = await viaCli([
      ['review', 'queue', '--pass', 'audio', '--language', LANGUAGE],
      ['review', 'decide', '--item', 'zz.aG', '--version', '3', '--pass', 'audio', '--approve'],
      [
        'review',
        'decide',
        '--item',
        'zz.aG',
        '--version',
        '2',
        '--pass',
        'audio',
        '--request-changes',
        '--note',
        'another take chosen',
      ],
      [
        'review',
        'decide',
        '--item',
        'zz.aG',
        '--version',
        '4',
        '--pass',
        'audio',
        '--request-changes',
        '--note',
        'another take chosen',
      ],
    ]);
    expect(bridge.calls).toEqual(cli.calls);
    expect(status(bridge.rows)).toEqual([
      [1, 'approved'],
      [2, 'changes_requested'],
      [3, 'approved'],
      [4, 'changes_requested'],
    ]);
    expect(status(bridge.rows)).toEqual(status(cli.rows));
  });

  it('a take that is not in review is refused and nothing else is decided', async () => {
    const bridge = await viaBridge({ courseId: COURSE_ID, itemId: 'zz.aG', version: 1 });
    expect(outcomeOf(bridge.r)).toMatchObject({
      ok: false,
      errors: [{ code: 'TAKE_NOT_IN_REVIEW' }],
    });
    expect(bridge.calls.filter((c) => c.url.includes('/rpc/'))).toEqual([]);
  });

  it('when approving the chosen take fails, the others are left in review', async () => {
    const fx = buildConsoleFixtures();
    const handler = contentHandler(fx.rows, { conflictOn: 'zz.aG' });
    const be = fakeSupabase(USERS, (c) => handler(c));
    const api = testApi({
      fetch: be.fetchFn,
      commands: reviewCommands(be.fetchFn),
      operations: OPERATIONS,
      roots: { courses: fx.courses },
    });
    const r = await api('POST', '/takes/choose', reviewerToken, {
      courseId: COURSE_ID,
      itemId: 'zz.aG',
      version: 3,
    });
    expect(outcomeOf(r)).toMatchObject({ ok: false, errors: [{ code: 'CONFLICT' }] });
    expect(be.calls.filter((c) => c.url.endsWith('content_review_decision'))).toHaveLength(1);
  });
});

// 2026-12-29, found by the unit journey: only the take playing was sent back, so the clip stayed in
// review on its other take and was never voiced again.
describe('POST /takes/request', () => {
  it('sends back every take in review with the reason, as the CLI would', async () => {
    const note = 'cut off at the end';
    const bridge = await viaBridge(
      { courseId: COURSE_ID, itemId: 'zz.aG', note },
      '/takes/request',
    );
    expect(outcomeOf(bridge.r)).toMatchObject({ ok: true });
    const back = (v: string) =>
      ['review', 'decide', '--item', 'zz.aG', '--version', v, '--pass', 'audio'].concat([
        '--request-changes',
        '--note',
        note,
      ]);
    const cli = await viaCli([
      ['review', 'queue', '--pass', 'audio', '--language', LANGUAGE],
      ...['2', '3', '4'].map(back),
    ]);
    expect(bridge.calls).toEqual(cli.calls);
    expect(status(bridge.rows)).toEqual([
      [1, 'approved'],
      [2, 'changes_requested'],
      [3, 'changes_requested'],
      [4, 'changes_requested'],
    ]);
  });

  it('needs a reason, and a take in review', async () => {
    const bad = await viaBridge(
      { courseId: COURSE_ID, itemId: 'zz.aG', note: ' ' },
      '/takes/request',
    );
    expect(outcomeOf(bad.r).ok).toBe(false);
    const none = await viaBridge(
      { courseId: COURSE_ID, itemId: 'zz.wA', note: 'too fast' },
      '/takes/request',
    );
    expect(outcomeOf(none.r)).toMatchObject({
      ok: false,
      errors: [{ code: 'TAKE_NOT_IN_REVIEW' }],
    });
  });
});
