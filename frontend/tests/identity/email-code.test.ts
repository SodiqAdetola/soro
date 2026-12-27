// T093: email-code sign-up, sign-in and linking (FR-043). No password field exists anywhere;
// rate limits come back as RATE_LIMITED with a retry time.
import { createBackend, type FetchFn } from '../../src/api/client.ts';
import { isEmail, requestCode, verifyCode } from '../../src/identity/email-code.ts';

type Call = { url: string; body: unknown };

function backendReplying(...replies: { status: number; body: unknown }[]) {
  const calls: Call[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    const r = replies.shift() ?? { status: 200, body: { sent: true } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  };
  const backend = createBackend(
    { url: 'https://b.example', publishableKey: 'pk' },
    async () => 'tok',
    fetchFn,
  );
  return { backend, calls };
}
const err = (code: string, extra: Record<string, unknown> = {}) => ({
  error: { code, messageKey: `errors.backend.${code}`, ...extra },
});

describe('requestCode', () => {
  it('asks the email-code function for a link code, with the address normalised', async () => {
    const { backend, calls } = backendReplying();
    expect(await requestCode(backend, '  Me@Example.COM ', 'link')).toEqual({ ok: true });
    expect(calls).toEqual([
      {
        url: 'https://b.example/functions/v1/email-code',
        body: { action: 'request', purpose: 'link', email: 'me@example.com' },
      },
    ]);
  });

  it('rejects an invalid address without calling the backend', async () => {
    const { backend, calls } = backendReplying();
    expect(await requestCode(backend, 'not-an-email', 'signIn')).toEqual({
      ok: false,
      error: 'INVALID_EMAIL',
    });
    expect(calls).toEqual([]);
    expect(isEmail('a@b.co')).toBe(true);
  });

  it('maps RATE_LIMITED with its retry time, and CONFLICT to TAKEN', async () => {
    const { backend } = backendReplying(
      { status: 429, body: err('RATE_LIMITED', { retryAfterSeconds: 1200 }) },
      { status: 409, body: err('CONFLICT') },
    );
    expect(await requestCode(backend, 'me@example.com', 'signIn')).toEqual({
      ok: false,
      error: 'RATE_LIMITED',
      retryAfterSeconds: 1200,
    });
    expect(await requestCode(backend, 'me@example.com', 'link')).toEqual({
      ok: false,
      error: 'TAKEN',
    });
  });

  it('reports OFFLINE when the network fails', async () => {
    const backend = createBackend(
      { url: 'https://b.example', publishableKey: 'pk' },
      async () => 'tok',
      async () => {
        throw new TypeError('Network request failed');
      },
    );
    expect(await requestCode(backend, 'me@example.com', 'link')).toEqual({
      ok: false,
      error: 'OFFLINE',
    });
  });
});

describe('verifyCode', () => {
  const s = { accessToken: 'a', refreshToken: 'r', expiresIn: 3600, userId: 'u' };

  it('returns the session for the right code; accepts 6 to 10 digits, ignoring spaces', async () => {
    const { backend, calls } = backendReplying({ status: 200, body: { session: s } });
    expect(await verifyCode(backend, 'me@example.com', '1234 5678', 'signIn')).toEqual({
      ok: true,
      session: s,
    });
    expect(calls[0]!.body).toEqual({
      action: 'verify',
      purpose: 'signIn',
      email: 'me@example.com',
      code: '12345678',
    });
  });

  it('maps a wrong code, a locked code and a malformed code', async () => {
    const { backend, calls } = backendReplying(
      {
        status: 400,
        body: err('VALIDATION', { details: [{ path: ['code'], code: 'invalid_code' }] }),
      },
      { status: 429, body: err('RATE_LIMITED', { retryAfterSeconds: 0 }) },
    );
    expect(await verifyCode(backend, 'me@example.com', '000000', 'link')).toEqual({
      ok: false,
      error: 'WRONG_CODE',
    });
    expect(await verifyCode(backend, 'me@example.com', '000000', 'link')).toEqual({
      ok: false,
      error: 'RATE_LIMITED',
      retryAfterSeconds: 0,
    });
    expect(await verifyCode(backend, 'me@example.com', '12', 'link')).toEqual({
      ok: false,
      error: 'INVALID_CODE_FORMAT',
    });
    expect(calls).toHaveLength(2);
  });

  it('never sends a password', async () => {
    const { backend, calls } = backendReplying(
      { status: 200, body: { sent: true } },
      { status: 200, body: { session: s } },
    );
    await requestCode(backend, 'me@example.com', 'link');
    await verifyCode(backend, 'me@example.com', '123456', 'link');
    expect(JSON.stringify(calls)).not.toMatch(/password/i);
  });
});
