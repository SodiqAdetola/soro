// T100: `soro support open` and `soro support recover` (contracts/tools-cli.md; FR-043). They
// call the backend with the admin's own token, validate their arguments, and report the backend's
// error codes.
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import {
  supportOpenCommand,
  supportRecoverCommand,
  type FetchFn,
} from '../src/commands/support-recover.ts';

const env = {
  SORO_BACKEND_URL: 'https://project.example/',
  SORO_BACKEND_PUBLISHABLE_KEY: 'sb_publishable_x',
  SORO_ADMIN_ACCESS_TOKEN: 'admin-token',
};
const ctx = { repoRoot: '/repo', env, homeDir: '/home' };
const REQUEST = '0190a000-0000-7000-8000-000000000001';
const IDENTITY = '0190a000-0000-7000-8000-000000000002';

function capture(): Io & { stdout: string[] } {
  const stdout: string[] = [];
  return { stdout, out: (s) => stdout.push(s), err: () => {} };
}

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn: FetchFn = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { fn, calls };
}

const run = (fn: FetchFn, args: string[], c = ctx) =>
  main([...args, '--json'], c, capture(), [supportOpenCommand(fn), supportRecoverCommand(fn)]);

describe('soro support recover', () => {
  it('calls support-recover with the admin token and the verified details', async () => {
    const f = fakeFetch(200, { ok: true });
    const io = capture();
    const code = await main(
      [
        'support',
        'recover',
        '--request',
        REQUEST,
        '--identity',
        IDENTITY,
        '--email',
        'New@Example.com',
        '--json',
      ],
      ctx,
      io,
      [supportRecoverCommand(f.fn)],
    );
    expect(code).toBe(0);
    expect(f.calls[0]!.url).toBe('https://project.example/functions/v1/support-recover');
    expect(f.calls[0]!.init.headers).toMatchObject({
      authorization: 'Bearer admin-token',
      apikey: 'sb_publishable_x',
      'x-region': 'eu-west-2',
    });
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({
      requestId: REQUEST,
      verifiedIdentityId: IDENTITY,
      newEmail: 'new@example.com',
    });
    expect(JSON.parse(io.stdout[0]!)).toMatchObject({ ok: true, data: { requestId: REQUEST } });
  });

  it('reports the backend code: FORBIDDEN for a non-admin, CONFLICT for a closed request', async () => {
    for (const [status, errorCode] of [
      [403, 'FORBIDDEN'],
      [409, 'CONFLICT'],
    ] as const) {
      const f = fakeFetch(status, { error: { code: errorCode, messageKey: 'x' } });
      const io = capture();
      const exit = await main(
        [
          'support',
          'recover',
          '--request',
          REQUEST,
          '--identity',
          IDENTITY,
          '--email',
          'a@b.co',
          '--json',
        ],
        ctx,
        io,
        [supportRecoverCommand(f.fn)],
      );
      expect(exit).toBe(1);
      expect(JSON.parse(io.stdout[0]!).errors[0].code).toBe(errorCode);
    }
  });

  it('is a usage error without valid arguments or configuration, and calls nothing', async () => {
    const f = fakeFetch(200, {});
    expect(
      await run(f.fn, [
        'support',
        'recover',
        '--request',
        'nope',
        '--identity',
        IDENTITY,
        '--email',
        'a@b.co',
      ]),
    ).toBe(2);
    expect(
      await run(f.fn, ['support', 'recover', '--request', REQUEST, '--identity', IDENTITY]),
    ).toBe(2);
    expect(
      await run(
        f.fn,
        ['support', 'recover', '--request', REQUEST, '--identity', IDENTITY, '--email', 'a@b.co'],
        {
          ...ctx,
          env: { ...env, SORO_ADMIN_ACCESS_TOKEN: '' },
        },
      ),
    ).toBe(2);
    expect(f.calls).toHaveLength(0);
  });
});

describe('soro support open', () => {
  it('records a request through support_recovery_open and prints its ID', async () => {
    const f = fakeFetch(200, REQUEST);
    const io = capture();
    const exit = await main(
      ['support', 'open', '--email', 'Old@Example.com', '--notes', 'lost access', '--json'],
      ctx,
      io,
      [supportOpenCommand(f.fn)],
    );
    expect(exit).toBe(0);
    expect(f.calls[0]!.url).toBe('https://project.example/rest/v1/rpc/support_recovery_open');
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({
      claimed_email: 'old@example.com',
      notes: 'lost access',
    });
    expect(JSON.parse(io.stdout[0]!).data).toEqual({ requestId: REQUEST });
  });

  it('reports a PostgREST error code', async () => {
    const f = fakeFetch(400, { message: 'FORBIDDEN' });
    expect(await run(f.fn, ['support', 'open', '--email', 'a@b.co'])).toBe(1);
  });
});
