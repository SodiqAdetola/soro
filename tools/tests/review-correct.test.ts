// Spec 002 T039 (FR-016; research D8; contracts/tools-cli-additions.md), written first:
// `soro review correct` submits version v+1 of an item in review as a human edit by the caller
// (`editedFrom` = v), requests changes on v ("corrected in review"), runs the checks on v+1,
// assigns it to the caller, and prints its ValidationResult.
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { checkCommand } from '../src/commands/check.ts';
import { reviewCommands } from '../src/commands/review.ts';
import { buildConsoleFixtures, type Row } from './fixtures/console/build.ts';
import { contentHandler } from './console-server/content-backend.ts';
import { backendEnv, captureIo, fakeBackend, type Call } from './helpers/fake-backend.ts';
import { repoRoot } from './console-server/bridge.ts';

const NOW = new Date('2026-12-27T12:00:00Z');

function backend(opts: { admin?: boolean } = {}) {
  const rows: Row[] = buildConsoleFixtures().rows;
  const handler = contentHandler(rows, {
    who: { userId: 'user-rev', reviewerId: 'rev-zz-01', admin: opts.admin !== false },
  });
  return { ...fakeBackend(handler), rows };
}

async function correct(args: string[], be = backend()) {
  const io = captureIo();
  const commands = [...reviewCommands(be.fetchFn, () => NOW), checkCommand(be.fetchFn, () => NOW)];
  const code = await main(
    ['review', 'correct', ...args, '--json'],
    { repoRoot, env: backendEnv, homeDir: '/nonexistent' },
    io.io,
    commands,
  );
  return { code, out: io.last(), be };
}

const rpcs = (calls: Call[]) =>
  calls
    .map((c) => new URL(c.url).pathname.replace('/rest/v1/rpc/', ''))
    .filter((p) => !p.startsWith('/'));

describe('soro review correct', () => {
  it('submits v+1 as the caller’s edit of v, requests changes on v, checks and assigns v+1', async () => {
    // zz.wA (u1's form of li.wA) is in review at version 1.
    const text = 'בָּכ'.normalize('NFD');
    const { code, out, be } = await correct(['--item', 'zz.wA', '--text', ` ${text} `]);
    expect(code).toBe(0);
    expect(rpcs(be.calls)).toEqual([
      'content_submit_drafts',
      'content_review_decision',
      'content_policy_state',
      'content_record_checks',
      'content_assign_review',
    ]);
    const submitted = (
      be.calls.find((c) => c.url.endsWith('content_submit_drafts'))!.body as {
        items: Record<string, unknown>[];
      }
    ).items[0]!;
    expect(submitted).toMatchObject({
      itemId: 'zz.wA',
      version: 2,
      languageCode: 'zz-synthetic',
      text: text.normalize('NFC'),
      provenance: {
        origin: 'humanAuthored',
        author: 'rev-zz-01',
        createdAt: '2026-12-27T12:00:00Z',
        editedFrom: { version: 1 },
      },
    });
    const decision = be.calls.find((c) => c.url.endsWith('content_review_decision'))!.body;
    expect(decision).toMatchObject({
      item_id: 'zz.wA',
      version: 1,
      decision: 'requestChanges',
      note: 'corrected in review',
    });
    expect(be.calls.find((c) => c.url.endsWith('content_assign_review'))!.body).toEqual({
      item_ids: ['zz.wA'],
      reviewer: 'rev-zz-01',
    });
    expect(out.data).toMatchObject({
      itemId: 'zz.wA',
      version: 2,
      editedFrom: 1,
      status: 'in_review',
    });
    expect(out.data.validation).toMatchObject({
      itemId: 'zz.wA',
      itemVersion: 2,
      checks: expect.any(Array),
    });
    expect(be.rows.find((r) => r.item_id === 'zz.wA' && r.version === 1)!.approval_status).toBe(
      'changes_requested',
    );
  });

  it('refuses an item that is not in review, and points to content correct', async () => {
    const { code, out, be } = await correct(['--item', 'zz.wH', '--text', 'x']);
    expect(code).toBe(1);
    expect(out.errors[0]).toMatchObject({ code: 'NOT_IN_REVIEW', itemId: 'zz.wH' });
    expect(out.errors[0].message).toMatch(/content correct/);
    expect(rpcs(be.calls)).toEqual([]);
  });

  it('a non-admin is refused by the backend before anything changes', async () => {
    const { code, out, be } = await correct(
      ['--item', 'zz.wA', '--text', 'x'],
      backend({ admin: false }),
    );
    expect(code).toBe(1);
    expect(out.errors[0].code).toBe('FORBIDDEN');
    expect(rpcs(be.calls)).toEqual(['content_submit_drafts']);
    expect(be.rows.find((r) => r.item_id === 'zz.wA' && r.version === 1)!.approval_status).toBe(
      'in_review',
    );
  });

  it('needs --item and a non-empty --text', async () => {
    expect((await correct(['--text', 'x'])).code).toBe(2);
    expect((await correct(['--item', 'zz.wA', '--text', '  '])).code).toBe(2);
  });
});
