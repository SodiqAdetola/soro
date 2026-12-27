// T089 and T093: the email-code Edge Function. It wraps Supabase Auth's email codes with the
// spec's limits (spec Assumptions "Email codes"; FR-043): at most 5 code requests per email per
// hour, and a code locked after 5 wrong attempts. Counters are keyed by an HMAC of the email,
// never the address (decided 2026-11-29).
import { assert, assertEquals, assertNotEquals } from '@std/assert';
import { hashEmail, normalizeEmail } from '../../supabase/functions/_shared/email.ts';
import {
  createEmailCode,
  type EmailCodeDeps,
} from '../../supabase/functions/email-code/handler.ts';
import { post } from './_jwt.ts';

const ANON = '33333333-3333-4333-8333-333333333333';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const session = (userId: string) => ({
  accessToken: 'at',
  refreshToken: 'rt',
  expiresIn: 3600,
  userId,
});

function fakeDeps(over: Partial<EmailCodeDeps> = {}) {
  const log: string[] = [];
  const requests = new Map<string, number>();
  const wrong = new Map<string, number>();
  const deps: EmailCodeDeps = {
    hashEmail: async (e) => `h(${e})`,
    takeRequest: async (h) => {
      const n = (requests.get(h) ?? 0) + 1;
      requests.set(h, n);
      if (n > 5) return 1200;
      wrong.delete(h);
      return null;
    },
    releaseRequest: async (h) => {
      log.push('release');
      requests.set(h, (requests.get(h) ?? 1) - 1);
    },
    locked: async (h) => ((wrong.get(h) ?? 0) >= 5 ? 0 : null),
    recordWrong: async (h) => void wrong.set(h, (wrong.get(h) ?? 0) + 1),
    requestLink: async (t, email) => {
      log.push(`link ${t} ${email}`);
      return email === 'taken@example.com' ? 'exists' : 'sent';
    },
    requestSignIn: async (email) => {
      log.push(`signIn ${email}`);
      return 'sent';
    },
    verify: async (email, code, type) => {
      log.push(`verify ${type} ${email}`);
      return code === '123456' ? session(type === 'email_change' ? ANON : ACCOUNT) : null;
    },
    ...over,
  };
  return { deps, log };
}

const req = (body: unknown, anonymous = true) =>
  post('http://localhost/email-code', body, { sub: ANON, is_anonymous: anonymous });

Deno.test(
  'normalizeEmail trims and lower-cases; hashEmail is a keyed hash, not the address',
  async () => {
    assertEquals(normalizeEmail('  Learner@Example.COM '), 'learner@example.com');
    const h = await hashEmail('learner@example.com', 'key-1');
    assert(/^[0-9a-f]{64}$/.test(h));
    assertEquals(h, await hashEmail('learner@example.com', 'key-1'));
    assertNotEquals(h, await hashEmail('learner@example.com', 'key-2'));
    assert(!h.includes('learner'));
  },
);

Deno.test(
  'link: an anonymous learner asks for a code, then verifies it and keeps its ID',
  async () => {
    const { deps, log } = fakeDeps();
    const handler = createEmailCode(deps);
    const sent = await handler(
      req({ action: 'request', purpose: 'link', email: 'Me@Example.com' }),
    );
    assertEquals(sent.status, 200);
    assertEquals(await sent.json(), { sent: true });
    const ok = await handler(
      req({ action: 'verify', purpose: 'link', email: 'me@example.com', code: '123456' }),
    );
    assertEquals(ok.status, 200);
    assertEquals(await ok.json(), { session: session(ANON) });
    assertEquals(log[0]!.startsWith('link '), true);
    assertEquals(log[1], 'verify email_change me@example.com');
  },
);

Deno.test('link: an email that already has an account is CONFLICT (sign in instead)', async () => {
  const res = await createEmailCode(fakeDeps().deps)(
    req({ action: 'request', purpose: 'link', email: 'taken@example.com' }),
  );
  assertEquals(res.status, 409);
  assertEquals((await res.json()).error.code, 'CONFLICT');
});

Deno.test('link is only for anonymous learners', async () => {
  const res = await createEmailCode(fakeDeps().deps)(
    req({ action: 'request', purpose: 'link', email: 'me@example.com' }, false),
  );
  assertEquals(res.status, 403);
});

Deno.test('signIn uses a sign-in code and returns the account session', async () => {
  const { deps, log } = fakeDeps();
  const handler = createEmailCode(deps);
  await handler(req({ action: 'request', purpose: 'signIn', email: 'me@example.com' }));
  const ok = await handler(
    req({ action: 'verify', purpose: 'signIn', email: 'me@example.com', code: '123456' }),
  );
  assertEquals((await ok.json()).session.userId, ACCOUNT);
  assertEquals(log, ['signIn me@example.com', 'verify email me@example.com']);
});

Deno.test('at most 5 code requests per email per hour, with a retry time (FR-043)', async () => {
  const { deps, log } = fakeDeps();
  const handler = createEmailCode(deps);
  for (let i = 0; i < 5; i++) {
    const r = await handler(req({ action: 'request', purpose: 'signIn', email: 'me@example.com' }));
    assertEquals(r.status, 200);
  }
  const limited = await handler(
    req({ action: 'request', purpose: 'signIn', email: 'me@example.com' }),
  );
  assertEquals(limited.status, 429);
  assertEquals(limited.headers.get('retry-after'), '1200');
  assertEquals((await limited.json()).error, {
    code: 'RATE_LIMITED',
    messageKey: 'errors.backend.RATE_LIMITED',
    retryAfterSeconds: 1200,
  });
  assertEquals(log.length, 5, 'Supabase Auth is not asked for the sixth code');
});

Deno.test('a code is locked after 5 wrong attempts, even when the right code follows', async () => {
  const { deps } = fakeDeps();
  const handler = createEmailCode(deps);
  await handler(req({ action: 'request', purpose: 'signIn', email: 'me@example.com' }));
  for (let i = 0; i < 5; i++) {
    const r = await handler(
      req({ action: 'verify', purpose: 'signIn', email: 'me@example.com', code: '000000' }),
    );
    assertEquals(r.status, 400);
    assertEquals((await r.json()).error.details, [{ path: ['code'], code: 'invalid_code' }]);
  }
  const locked = await handler(
    req({ action: 'verify', purpose: 'signIn', email: 'me@example.com', code: '123456' }),
  );
  assertEquals(locked.status, 429);
  // A new code unlocks it.
  await handler(req({ action: 'request', purpose: 'signIn', email: 'me@example.com' }));
  const ok = await handler(
    req({ action: 'verify', purpose: 'signIn', email: 'me@example.com', code: '123456' }),
  );
  assertEquals(ok.status, 200);
});

Deno.test(
  'Supabase Auth rate limits become RATE_LIMITED with its retry time, and do not count',
  async () => {
    const { deps, log } = fakeDeps({ requestSignIn: async () => ({ retryAfterSeconds: 42 }) });
    const handler = createEmailCode(deps);
    for (let i = 0; i < 7; i++) {
      const res = await handler(
        req({ action: 'request', purpose: 'signIn', email: 'me@example.com' }),
      );
      assertEquals(res.status, 429);
      assertEquals((await res.json()).error.retryAfterSeconds, 42, 'never the hourly cap');
    }
    assertEquals(log.filter((l) => l === 'release').length, 7);
  },
);

Deno.test('the request is validated, and a caller is required', async () => {
  const { deps, log } = fakeDeps();
  for (const body of [
    {},
    { action: 'request', purpose: 'link' },
    { action: 'request', purpose: 'other', email: 'a@b.co' },
    { action: 'verify', purpose: 'link', email: 'a@b.co' },
    { action: 'verify', purpose: 'link', email: 'a@b.co', code: '12' },
    { action: 'verify', purpose: 'link', email: 'a@b.co', code: 'abcdef' },
    { action: 'request', purpose: 'link', email: 'a@b.co', password: 'x' },
  ]) {
    const r = await createEmailCode(deps)(req(body));
    assertEquals(r.status, 400, JSON.stringify(body));
  }
  const anon = await createEmailCode(deps)(
    post(
      'http://localhost/email-code',
      { action: 'request', purpose: 'signIn', email: 'a@b.co' },
      null,
    ),
  );
  assertEquals(anon.status, 401);
  assertEquals(log.length, 0);
});
