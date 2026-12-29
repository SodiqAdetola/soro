// `soro faults list|annotate` (2026-12-29): what is held back, and noting the decisions a system
// fault distorted. The backend's own rules are in backend/tests/pgtap/system-faults.test.sql.
import { describe, expect, it } from 'vitest';
import { faultCommands } from '../src/commands/faults.ts';
import { backendEnv, fakeBackend, type Call } from './helpers/fake-backend.ts';

const ctx = { repoRoot: '/x', env: backendEnv, homeDir: '/x' };
const event = (id: number, checks: Record<string, string>) => ({
  id,
  item_id: `zz.${id}`,
  version: 1,
  content_type: 'audio',
  human_decision: 'approve',
  at: '2026-12-28T22:00:00Z',
  validation: {
    checks: Object.entries(checks).map(([checkId, verdict]) => ({ checkId, verdict })),
  },
});
const setup = (annotated: number[] = []) => {
  const b = fakeBackend((call: Call) => {
    if (call.url.includes('/content_review_events')) {
      return {
        body: [
          event(1, { schema: 'fail', marks: 'pass' }),
          event(2, { schema: 'pass', marks: 'fail' }),
          event(3, { schema: 'fail' }),
        ],
      };
    }
    if (call.url.includes('/content_event_annotations')) {
      return { body: annotated.map((event_id) => ({ event_id })) };
    }
    if (call.url.endsWith('/rpc/content_annotate_events')) {
      return { body: (call.body as { event_ids: number[] }).event_ids.length };
    }
    if (call.url.includes('/content_item_faults')) {
      return {
        body: [
          {
            item_id: 'zz.a1',
            version: 2,
            reported_at: '2026-12-29T10:00:00Z',
            checks: [
              { checkId: 'media', verdict: 'fail', details: [{ message: 'MEDIA_NOT_FOUND' }] },
            ],
          },
        ],
      };
    }
    return { status: 404, body: { message: 'NOT_FOUND' } };
  });
  const run = (name: string, values: Record<string, string | boolean>) =>
    faultCommands(b.fetchFn)
      .find((c) => c.name === name)!
      .run({ language: 'zz', ...values }, ctx);
  const sent = () => b.calls.filter((c) => c.url.includes('/rpc/')).map((c) => c.body);
  return { run, sent };
};

describe('soro faults', () => {
  it('annotates only decisions whose own checks show a fault, not a real disagreement', async () => {
    const s = setup([3]);
    expect(await s.run('faults annotate', { reason: ' the schema bug ' })).toMatchObject({
      ok: true,
      data: {
        annotated: 1,
        alreadyAnnotated: 1,
        decisions: [{ eventId: 1, checkIds: ['schema'] }],
      },
    });
    expect(s.sent()).toEqual([{ event_ids: [1], reason: 'the schema bug' }]);
  });

  it('--dry-run lists them and writes nothing; with none left it writes nothing', async () => {
    const dry = setup();
    expect(await dry.run('faults annotate', { reason: 'r', 'dry-run': true })).toMatchObject({
      data: { annotated: 0, decisions: [{ eventId: 1 }, { eventId: 3 }] },
    });
    const none = setup([1, 3]);
    expect(await none.run('faults annotate', { reason: 'r' })).toMatchObject({
      data: { annotated: 0, decisions: [] },
    });
    expect([...dry.sent(), ...none.sent()]).toEqual([]);
  });

  it('needs a reason', async () => {
    await expect(setup().run('faults annotate', { reason: ' ' })).rejects.toThrow('--reason');
  });

  it('lists what is held back and why', async () => {
    expect((await setup().run('faults list', {})).data).toEqual([
      {
        itemId: 'zz.a1',
        version: 2,
        reportedAt: '2026-12-29T10:00:00Z',
        checks: [{ checkId: 'media', messages: ['MEDIA_NOT_FOUND'] }],
      },
    ]);
  });
});
