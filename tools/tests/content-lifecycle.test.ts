// T132: `soro content correct` and `soro content withdraw` call `content_correct` and
// `content_withdraw` with a reason (contracts/tools-cli.md; FR-013).
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { contentLifecycleCommands } from '../src/commands/content-lifecycle.ts';
import { backendEnv, captureIo, fakeBackend } from './helpers/fake-backend.ts';

const ctx = { repoRoot: '/repo', env: backendEnv, homeDir: '/home' };
const NOW = () => new Date('2026-11-30T12:00:00.123Z');

function setup(body: unknown = 2, status = 200) {
  const b = fakeBackend(() => ({ status, body }));
  const cap = captureIo();
  const run = (args: string[]) =>
    main([...args, '--json'], ctx, cap.io, contentLifecycleCommands(b.fetchFn, NOW));
  return { ...b, ...cap, run };
}

describe('soro content correct', () => {
  it('creates a new version with human provenance, NFC text and the reason', async () => {
    const s = setup(2);
    const code = await s.run([
      'content',
      'correct',
      '--item',
      'i.1',
      '--text',
      ' é ',
      '--author',
      'rev-zz-01',
      '--reason',
      'wrong tone',
    ]);
    expect(code).toBe(0);
    expect(s.calls[0]).toEqual({
      url: 'https://project.example/rest/v1/rpc/content_correct',
      method: 'POST',
      body: {
        item_id: 'i.1',
        new_text: 'é',
        reason: 'wrong tone',
        provenance: {
          origin: 'humanAuthored',
          author: 'rev-zz-01',
          createdAt: '2026-11-30T12:00:00Z',
        },
      },
    });
    expect(s.last().data).toEqual({ itemId: 'i.1', newVersion: 2 });
  });

  it('needs a reason, new text and an author', async () => {
    const s = setup();
    expect(
      await s.run(['content', 'correct', '--item', 'i.1', '--text', 'x', '--author', 'a']),
    ).toBe(2);
    expect(
      await s.run(['content', 'correct', '--item', 'i.1', '--author', 'a', '--reason', 'r']),
    ).toBe(2);
    expect(
      await s.run(['content', 'correct', '--item', 'i.1', '--text', 'x', '--reason', 'r']),
    ).toBe(2);
    expect(s.calls).toHaveLength(0);
  });

  it("reports the backend's refusal", async () => {
    const s = setup({ message: 'CONFLICT' }, 400);
    expect(
      await s.run([
        'content',
        'correct',
        '--item',
        'i.1',
        '--text',
        'x',
        '--author',
        'a',
        '--reason',
        'r',
      ]),
    ).toBe(1);
    expect(s.last().errors[0].code).toBe('CONFLICT');
  });
});

describe('soro content withdraw', () => {
  it('withdraws with a reason', async () => {
    const s = setup(null);
    expect(await s.run(['content', 'withdraw', '--item', 'i.1', '--reason', 'offensive'])).toBe(0);
    expect(s.calls[0]).toEqual({
      url: 'https://project.example/rest/v1/rpc/content_withdraw',
      method: 'POST',
      body: { item_id: 'i.1', reason: 'offensive' },
    });
  });

  it('needs a reason', async () => {
    const s = setup();
    expect(await s.run(['content', 'withdraw', '--item', 'i.1', '--reason', '  '])).toBe(2);
    expect(s.calls).toHaveLength(0);
  });
});
