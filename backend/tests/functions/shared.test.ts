// T050: the shared Edge Function module: error model, JWT and role extraction, input validation.
import { assertEquals, assertRejects, assertThrows } from '@std/assert';
import { z } from 'zod';
import { callerFromRequest, requireRole } from '../../supabase/functions/_shared/auth.ts';
import {
  ERROR_CODES,
  HttpError,
  errorResponse,
  withErrors,
} from '../../supabase/functions/_shared/errors.ts';
import { parseJsonBody } from '../../supabase/functions/_shared/validate.ts';

const USER = '11111111-1111-1111-1111-111111111111';
const b64url = (o: unknown) =>
  btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = (claims: Record<string, unknown>) =>
  `${b64url({ alg: 'HS256' })}.${b64url(claims)}.sig`;
const req = (claims?: Record<string, unknown>, body?: string) =>
  new Request('http://localhost/fn', {
    method: 'POST',
    headers: claims ? { authorization: `Bearer ${token(claims)}` } : {},
    ...(body !== undefined ? { body } : {}),
  });

const statusOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return [e.code, e.options.status ?? 'default'];
    throw e;
  }
  return 'no error';
};

Deno.test('error responses carry a code and a locale key, never English', async () => {
  for (const code of ERROR_CODES) {
    const res = errorResponse(code);
    const body = await res.json();
    assertEquals(body, { error: { code, messageKey: `errors.backend.${code}` } });
    assertEquals(res.headers.get('content-type'), 'application/json');
  }
  assertEquals(errorResponse('FORBIDDEN').status, 403);
  assertEquals(errorResponse('NOT_FOUND').status, 404);
  assertEquals(errorResponse('VALIDATION').status, 400);
});

Deno.test('RATE_LIMITED includes a retry time', async () => {
  const res = errorResponse('RATE_LIMITED', { retryAfterSeconds: 120 });
  assertEquals(res.status, 429);
  assertEquals(res.headers.get('retry-after'), '120');
  assertEquals((await res.json()).error.retryAfterSeconds, 120);
});

Deno.test('withErrors turns HttpError into a response and rethrows anything else', async () => {
  const forbidden = withErrors(async () => {
    throw new HttpError('FORBIDDEN');
  });
  assertEquals((await forbidden(req())).status, 403);
  const crash = withErrors(async () => {
    throw new Error('boom');
  });
  await assertRejects(() => crash(req()), Error, 'boom');
});

Deno.test('callerFromRequest reads the user, role and anonymity', () => {
  assertEquals(callerFromRequest(req({ sub: USER })), {
    userId: USER,
    role: 'learner',
    isAnonymous: false,
  });
  assertEquals(callerFromRequest(req({ sub: USER, is_anonymous: true, app_metadata: {} })), {
    userId: USER,
    role: 'learner',
    isAnonymous: true,
  });
  assertEquals(
    callerFromRequest(req({ sub: USER, app_metadata: { role: 'reviewer' } })).role,
    'reviewer',
  );
  assertEquals(
    callerFromRequest(req({ sub: USER, app_metadata: { role: 'admin' } })).role,
    'admin',
  );
});

Deno.test('callerFromRequest rejects missing, malformed, expired and unknown-role tokens', () => {
  assertEquals(
    statusOf(() => callerFromRequest(req())),
    ['FORBIDDEN', 401],
  );
  assertEquals(
    statusOf(() =>
      callerFromRequest(new Request('http://x', { headers: { authorization: 'Bearer nope' } })),
    ),
    ['FORBIDDEN', 401],
  );
  assertEquals(
    statusOf(() =>
      callerFromRequest(new Request('http://x', { headers: { authorization: 'Bearer a.!!!.c' } })),
    ),
    ['FORBIDDEN', 401],
  );
  assertEquals(
    statusOf(() => callerFromRequest(req({ sub: 'not-a-uuid' }))),
    ['FORBIDDEN', 401],
  );
  assertEquals(
    statusOf(() => callerFromRequest(req({ sub: USER, exp: 1000 }), 2000)),
    ['FORBIDDEN', 401],
  );
  assertEquals(
    statusOf(() => callerFromRequest(req({ sub: USER, app_metadata: { role: 'superuser' } }))),
    ['FORBIDDEN', 'default'],
  );
});

Deno.test('requireRole allows listed roles only', () => {
  const learner = { userId: USER, role: 'learner' as const, isAnonymous: false };
  requireRole(learner, 'learner', 'admin');
  assertThrows(() => requireRole(learner, 'admin'), HttpError);
  assertThrows(() => requireRole({ ...learner, role: 'reviewer' }, 'admin'), HttpError);
});

Deno.test('parseJsonBody validates with zod and reports VALIDATION', async () => {
  const schema = z.strictObject({ confirm: z.literal(true) });
  assertEquals(await parseJsonBody(req(undefined, '{"confirm":true}'), schema), { confirm: true });
  const bad = await assertRejects(
    () => parseJsonBody(req(undefined, '{"confirm":false}'), schema),
    HttpError,
  );
  assertEquals(bad.code, 'VALIDATION');
  assertEquals((bad.options.details as { path: string[] }[])[0]!.path, ['confirm']);
  const notJson = await assertRejects(
    () => parseJsonBody(req(undefined, '{oops'), schema),
    HttpError,
  );
  assertEquals(notJson.options.details, [{ path: [], code: 'invalid_json' }]);
});
