// T184: `soro review audit list|decide` (contracts/tools-cli.md; FR-063). A rejection is followed
// by `content correct` or `content withdraw`, which the command names; a reversion is reported.
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { reviewAuditCommands } from '../src/commands/review.ts';
import { backendEnv, captureIo, fakeBackend, type Call } from './helpers/fake-backend.ts';

const ctx = { repoRoot: '/x', env: backendEnv, homeDir: '/x' };
const QUEUE = [
  {
    item_id: 'zz.w7',
    version: 1,
    language_code: 'zz-synthetic',
    content_type: 'text.word',
    sampled_at: '2026-12-04T10:00:00Z',
    policy_id: 'zz.approval',
    policy_version: 2,
  },
];

function backend(decision: { agreement: number; sample: number; reverted: boolean }) {
  return fakeBackend((call: Call) => {
    if (call.url.includes('/rest/v1/content_audit_queue')) return { body: QUEUE };
    if (call.url.endsWith('/rpc/content_audit_decision')) return { body: decision };
    return { status: 404, body: { message: 'NOT_FOUND' } };
  });
}

describe('soro review audit', () => {
  it('list shows undecided sampled approvals for a language', async () => {
    const b = backend({ agreement: 1, sample: 1, reverted: false });
    const cap = captureIo();
    expect(
      await main(
        ['review', 'audit', 'list', '--language', 'zz-synthetic', '--json'],
        ctx,
        cap.io,
        reviewAuditCommands(b.fetchFn),
      ),
    ).toBe(0);
    expect(b.calls[0]!.url).toContain('decision=is.null');
    expect(b.calls[0]!.url).toContain('language_code=eq.zz-synthetic');
    expect(cap.last().data).toEqual([
      expect.objectContaining({ itemId: 'zz.w7', version: 1, contentType: 'text.word' }),
    ]);
  });

  it('decide --confirm records agreement', async () => {
    const b = backend({ agreement: 1, sample: 3, reverted: false });
    const cap = captureIo();
    expect(
      await main(
        ['review', 'audit', 'decide', '--item', 'zz.w7', '--version', '1', '--confirm', '--json'],
        ctx,
        cap.io,
        reviewAuditCommands(b.fetchFn),
      ),
    ).toBe(0);
    expect(b.calls.at(-1)!.body).toEqual({
      item_id: 'zz.w7',
      version: 1,
      decision: 'confirm',
      note: null,
    });
  });

  it('decide --reject needs a note, then names content correct and content withdraw', async () => {
    const b = backend({ agreement: 0.5, sample: 2, reverted: true });
    const cap = captureIo();
    expect(
      await main(
        ['review', 'audit', 'decide', '--item', 'zz.w7', '--version', '1', '--reject', '--json'],
        ctx,
        cap.io,
        reviewAuditCommands(b.fetchFn),
      ),
    ).toBe(2);
    expect(
      await main(
        [
          'review',
          'audit',
          'decide',
          '--item',
          'zz.w7',
          '--version',
          '1',
          '--reject',
          '--note',
          'wrong tone',
          '--json',
        ],
        ctx,
        cap.io,
        reviewAuditCommands(b.fetchFn),
      ),
    ).toBe(0);
    const out = cap.last() as { data: { next: string[] }; warnings?: { code: string }[] };
    expect(out.data.next).toEqual([
      'soro content correct --item zz.w7',
      'soro content withdraw --item zz.w7 --reason <reason>',
    ]);
    expect(JSON.stringify(out)).toContain('POLICY_REVERTED');
  });

  it('needs exactly one of --confirm and --reject', async () => {
    const cap = captureIo();
    const b = backend({ agreement: 1, sample: 1, reverted: false });
    expect(
      await main(
        ['review', 'audit', 'decide', '--item', 'zz.w7', '--version', '1', '--json'],
        ctx,
        cap.io,
        reviewAuditCommands(b.fetchFn),
      ),
    ).toBe(2);
    expect(
      await main(
        [
          'review',
          'audit',
          'decide',
          '--item',
          'zz.w7',
          '--version',
          '1',
          '--confirm',
          '--reject',
          '--json',
        ],
        ctx,
        cap.io,
        reviewAuditCommands(b.fetchFn),
      ),
    ).toBe(2);
  });
});
