// Spec 002 T029: the parity harness itself, on a small command that calls the backend.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { post, type FetchFn } from '../../src/lib/backend.ts';
import type { Command } from '../../src/lib/command.ts';
import { operation } from '../../src/console-server/routes.ts';
import { parity } from './parity.ts';
import { reviewerToken } from './auth-fixtures.ts';

const ping = (fetchFn: FetchFn): Command => ({
  name: 'test ping',
  summary: '',
  usage: '',
  options: { what: { type: 'string' } },
  async run(values, ctx) {
    const r = await post(fetchFn, ctx, '/rest/v1/rpc/test_ping', { what: values.what });
    return r.ok ? { ok: true, data: r.data, errors: [], warnings: [] } : r.outcome;
  },
});

const ops = [
  operation({
    method: 'POST',
    path: '/ping',
    gateway: 'R',
    body: z.strictObject({ what: z.string() }),
    handle: ({ run, body }) => run('test ping', { what: body.what }),
  }),
];

describe('parity harness', () => {
  it('records both sides’ backend requests and outcomes', async () => {
    const { cli, bridge } = await parity({
      argv: ['test', 'ping', '--what', 'x'],
      request: { method: 'POST', path: '/ping', body: { what: 'x' } },
      commands: (f) => [ping(f)],
      backend: (c) => ({ body: { echoed: c.body } }),
      operations: ops,
    });
    expect(cli.calls).toEqual([
      {
        url: 'https://project.example/rest/v1/rpc/test_ping',
        method: 'POST',
        body: { what: 'x' },
        authorization: `Bearer ${reviewerToken}`,
      },
    ]);
    expect(bridge.calls).toEqual(cli.calls);
    expect(bridge.outcome).toEqual(cli.outcome);
    expect(cli.outcome).toEqual({
      ok: true,
      data: { echoed: { what: 'x' } },
      errors: [],
      warnings: [],
    });
  });

  it('a refusal is the same on both sides', async () => {
    const { cli, bridge } = await parity({
      argv: ['test', 'ping', '--what', 'x'],
      request: { method: 'POST', path: '/ping', body: { what: 'x' } },
      commands: (f) => [ping(f)],
      backend: () => ({ status: 400, body: { message: 'TEST_REFUSED' } }),
      operations: ops,
    });
    expect(cli.outcome).toMatchObject({ ok: false, errors: [{ code: 'TEST_REFUSED' }] });
    expect(bridge.outcome).toEqual(cli.outcome);
  });
});
