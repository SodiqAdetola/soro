// Spec 002 T025: the bridge's routing. The session comes first; then the operation's gateway,
// its zod-validated query and body (400 VALIDATION with the failing paths), and the command it
// calls with the caller's own token. A command's Outcome is returned unchanged.
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Command } from '../../src/lib/command.ts';
import { bridgeEnv, operation } from '../../src/console-server/routes.ts';
import { fakeSupabase, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApi } from './bridge.ts';

const echo: Command = {
  name: 'test echo',
  summary: '',
  usage: '',
  options: {},
  run: vi.fn(async (values, ctx) => ({
    ok: values.fail !== true,
    data: {
      values,
      token: ctx.env.SORO_ADMIN_ACCESS_TOKEN,
      live: ctx.env.AI_LIVE,
      key: ctx.env.GEMINI_API_KEY,
      courses: ctx.env.SORO_COURSES_ROOT,
    },
    errors: values.fail ? [{ code: 'TEST_REFUSED' }] : [],
    warnings: [],
  })),
};

const ops = [
  operation({
    method: 'POST',
    path: '/things/:thingId',
    gateway: 'R',
    body: z.strictObject({ note: z.string().min(1), fail: z.boolean().optional() }),
    handle: ({ run, params, body }) =>
      run('test echo', { id: params.thingId, note: body.note, fail: body.fail }),
  }),
  operation({
    method: 'GET',
    path: '/owner/things',
    gateway: 'O',
    query: z.strictObject({ month: z.string().regex(/^\d{4}-\d{2}$/) }),
    handle: ({ run, query }) => run('test echo', { month: query.month }),
  }),
];

function setup() {
  vi.mocked(echo.run).mockClear();
  const backend = fakeSupabase(USERS);
  const call = testApi({
    fetch: backend.fetchFn,
    commands: [echo],
    operations: ops,
    roots: { courses: '/private/courses' },
    env: { GEMINI_API_KEY: 'AIza-secret', AI_LIVE: '1', SORO_ADMIN_ACCESS_TOKEN: 'someone-else' },
  });
  return { call, backend };
}

describe('bridge routing', () => {
  it('checks the session before anything, including unknown routes', async () => {
    const { call } = setup();
    expect((await call('GET', '/nowhere', undefined)).status).toBe(401);
    expect((await call('POST', '/things/a', undefined, { note: 'x' })).status).toBe(401);
    expect(echo.run).not.toHaveBeenCalled();
    expect((await call('GET', '/nowhere', reviewerToken)).status).toBe(404);
  });

  it('runs the command with the caller’s token and the roots, never the bridge’s secrets', async () => {
    const { call } = setup();
    const r = await call('POST', '/things/a%20b', reviewerToken, { note: 'n' });
    expect(r.status).toBe(200);
    expect(outcomeOf(r)).toEqual({
      ok: true,
      data: {
        values: { id: 'a b', note: 'n', fail: undefined },
        token: reviewerToken,
        live: undefined,
        key: undefined,
        courses: '/private/courses',
      },
      errors: [],
      warnings: [],
    });
  });

  it('returns a command’s refusal unchanged, with HTTP 200', async () => {
    const { call } = setup();
    const r = await call('POST', '/things/a', reviewerToken, { note: 'n', fail: true });
    expect(r.status).toBe(200);
    expect(outcomeOf(r)).toMatchObject({ ok: false, errors: [{ code: 'TEST_REFUSED' }] });
  });

  it('refuses an invalid body or query with 400 VALIDATION and the failing paths', async () => {
    const { call } = setup();
    const r = await call('POST', '/things/a', reviewerToken, { note: '', extra: 1 });
    expect(r.status).toBe(400);
    const paths = outcomeOf(r)
      .errors.map((e) => e.path)
      .sort();
    expect(paths).toEqual(['body', 'body.note']);
    const q = await call('GET', '/owner/things?month=2026-1', maintainerToken);
    expect(q.status).toBe(400);
    expect(outcomeOf(q).errors[0]).toMatchObject({ code: 'VALIDATION', path: 'query.month' });
    expect(echo.run).not.toHaveBeenCalled();
  });

  it('owner-only operations need the maintainer; nothing runs otherwise', async () => {
    const { call } = setup();
    const r = await call('GET', '/owner/things?month=2026-11', reviewerToken);
    expect(r.status).toBe(403);
    expect(outcomeOf(r).errors[0]!.code).toBe('MAINTAINER_ONLY');
    expect(echo.run).not.toHaveBeenCalled();
    expect((await call('GET', '/owner/things?month=2026-11', maintainerToken)).status).toBe(200);
  });

  it('a command that throws is reported as the CLI reports it', async () => {
    const { call } = setup();
    vi.mocked(echo.run).mockRejectedValueOnce(new Error('boom'));
    const r = await call('POST', '/things/a', reviewerToken, { note: 'n' });
    expect(outcomeOf(r)).toMatchObject({ ok: false, errors: [{ code: 'CRASH', message: 'boom' }] });
  });

  it('the bridge’s base environment drops access tokens, provider keys and AI_LIVE', () => {
    expect(
      bridgeEnv(
        {
          PATH: '/bin',
          AI_LIVE: '1',
          GEMINI_API_KEY: 'k',
          OTHER_API_KEY: 'k',
          SORO_ADMIN_ACCESS_TOKEN: 't',
          SORO_RELEASE_KEY_ID: 'r',
        },
        { drafts: '/d', cache: '/c' },
      ),
    ).toEqual({
      PATH: '/bin',
      SORO_RELEASE_KEY_ID: 'r',
      SORO_DRAFTS_ROOT: '/d',
      SORO_AUDIO_CACHE: '/c',
    });
  });
});
