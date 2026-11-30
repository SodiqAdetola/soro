// T131: `soro review queue|assign|decide` call the backend review functions with the policy in
// force from the bundle, and show the validation result next to the item (contracts/tools-cli.md).
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { reviewCommands } from '../src/commands/review.ts';
import { repoRoot, tempContentRoot, writeBundle } from './helpers/bundle.ts';
import { backendEnv, captureIo, fakeBackend, type Call } from './helpers/fake-backend.ts';

const validation = {
  runId: 'run-1',
  itemId: 'i.1',
  itemVersion: 1,
  at: '2026-11-30T12:00:00Z',
  score: 0.8,
  verdict: 'review',
  checks: [
    {
      checkId: 'marks',
      adapter: 'core',
      adapterVersion: '1',
      verdict: 'flag',
      score: 0.6,
      details: [{ wordIndex: 1, message: 'missing mark' }],
    },
  ],
};
const row = (over: Record<string, unknown> = {}) => ({
  item_id: 'i.1',
  version: 1,
  language_code: 'zz-rev',
  kind: 'text',
  content_type: 'text',
  text: 'abc',
  media_path: null,
  approval_status: 'in_review',
  approval: { status: 'in_review', baseline: 'b', validation },
  ...over,
});

function setup(handler?: (c: Call) => { status?: number; body: unknown }) {
  const root = tempContentRoot();
  writeBundle(root, 'zz-rev', {});
  const b = fakeBackend(
    handler ?? ((c) => (c.method === 'GET' ? { body: [row()] } : { body: null })),
  );
  const cap = captureIo();
  const ctx = { repoRoot, env: backendEnv, homeDir: '/home' };
  return { ...b, ...cap, root, ctx };
}

describe('soro review assign', () => {
  it('calls content_assign_review with the items and the reviewer', async () => {
    const s = setup(() => ({ body: 2 }));
    const code = await main(
      ['review', 'assign', '--items', 'i.1, i.2', '--reviewer', 'rev-zz-01', '--json'],
      s.ctx,
      s.io,
      reviewCommands(s.fetchFn),
    );
    expect(code).toBe(0);
    expect(s.calls[0]).toEqual({
      url: 'https://project.example/rest/v1/rpc/content_assign_review',
      method: 'POST',
      body: { item_ids: ['i.1', 'i.2'], reviewer: 'rev-zz-01' },
    });
    expect(s.last().data).toEqual({ assigned: 2 });
  });

  it('refuses a reviewer that is not a pseudonymous ID', async () => {
    const s = setup();
    expect(
      await main(
        ['review', 'assign', '--items', 'i.1', '--reviewer', 'Jane Doe', '--json'],
        s.ctx,
        s.io,
        reviewCommands(s.fetchFn),
      ),
    ).toBe(2);
    expect(s.calls).toHaveLength(0);
  });

  it("reports the backend's refusal", async () => {
    const s = setup(() => ({ status: 400, body: { message: 'FORBIDDEN' } }));
    expect(
      await main(
        ['review', 'assign', '--items', 'i.1', '--reviewer', 'rev-zz-01', '--json'],
        s.ctx,
        s.io,
        reviewCommands(s.fetchFn),
      ),
    ).toBe(1);
    expect(s.last().errors[0].code).toBe('FORBIDDEN');
  });
});

describe('soro review queue', () => {
  it('shows each item in review with its validation result', async () => {
    const s = setup();
    expect(await main(['review', 'queue', '--json'], s.ctx, s.io, reviewCommands(s.fetchFn))).toBe(
      0,
    );
    expect(s.calls[0]!.url).toContain('/rest/v1/content_items?');
    expect(s.calls[0]!.url).toContain('approval_status=eq.in_review');
    expect(s.last().data[0]).toEqual({
      itemId: 'i.1',
      version: 1,
      languageCode: 'zz-rev',
      contentType: 'text',
      text: 'abc',
      status: 'in_review',
      validation: {
        score: 0.8,
        verdict: 'review',
        checks: [
          {
            checkId: 'marks',
            verdict: 'flag',
            score: 0.6,
            details: [{ wordIndex: 1, message: 'missing mark' }],
          },
        ],
      },
    });
  });
});

describe('soro review decide', () => {
  const decide = (s: ReturnType<typeof setup>, extra: string[]) =>
    main(
      ['review', 'decide', '--item', 'i.1', ...extra, '--content', s.root, '--json'],
      s.ctx,
      s.io,
      reviewCommands(s.fetchFn),
    );

  it('approves with the policy in force from the bundle, and shows the evidence', async () => {
    const s = setup();
    expect(await decide(s, ['--approve', '--note', 'fine'])).toBe(0);
    const rpc = s.calls.find((c) => c.method === 'POST')!;
    expect(rpc.url).toBe('https://project.example/rest/v1/rpc/content_review_decision');
    expect(rpc.body).toEqual({
      item_id: 'i.1',
      version: 1,
      decision: 'approve',
      note: 'fine',
      policy: { policyId: 'zz-rev.approval', policyVersion: 1, mode: 'shadow' },
    });
    expect(s.last().data.item.validation.verdict).toBe('review');
  });

  it('requests changes, which needs a note', async () => {
    const s = setup();
    expect(await decide(s, ['--request-changes'])).toBe(2);
    expect(await decide(s, ['--request-changes', '--note', 'tone on word 2'])).toBe(0);
    expect(s.calls.find((c) => c.method === 'POST')!.body).toMatchObject({
      decision: 'requestChanges',
      note: 'tone on word 2',
    });
  });

  it('needs exactly one decision', async () => {
    const s = setup();
    expect(await decide(s, [])).toBe(2);
    expect(await decide(s, ['--approve', '--request-changes', '--note', 'x'])).toBe(2);
  });

  it('refuses an item whose content type the policy does not declare (no inheritance)', async () => {
    const s = setup((c) =>
      c.method === 'GET' ? { body: [row({ content_type: 'text.word' })] } : { body: null },
    );
    expect(await decide(s, ['--approve'])).toBe(1);
    expect(s.last().errors[0].code).toBe('CONTENT_TYPE_UNDECLARED');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('reports an unknown item', async () => {
    const s = setup(() => ({ body: [] }));
    expect(await decide(s, ['--approve'])).toBe(1);
    expect(s.last().errors[0].code).toBe('NOT_FOUND');
  });

  it('uses the given version', async () => {
    const s = setup();
    await decide(s, ['--approve', '--version', '1']);
    expect(s.calls[0]!.url).toContain('&version=eq.1');
  });
});
