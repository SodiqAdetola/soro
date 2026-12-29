// Spec 002 T023 (research D4; contracts/local-api.md "Auth"), written first: the bridge checks
// the caller's own Supabase session and reviewer row on every API request, before any operation.
import { describe, expect, it } from 'vitest';
import { createAuth, requireLanguage, requireMaintainer } from '../../src/console-server/auth.ts';
import {
  BACKEND,
  fakeSupabase,
  inactiveToken,
  jwt,
  learnerToken,
  maintainerToken,
  reviewerToken,
  USERS,
} from './auth-fixtures.ts';

function setup(now = { t: Date.parse('2026-12-27T12:00:00Z') }) {
  const backend = fakeSupabase(USERS);
  const auth = createAuth({ ...BACKEND, fetch: backend.fetchFn, now: () => now.t });
  return { backend, auth, now };
}

const bearer = (t: string) => `Bearer ${t}`;

describe('bridge auth (written first)', () => {
  it('no bearer → 401 SIGN_IN, without calling the backend', async () => {
    const { auth, backend } = setup();
    for (const h of [undefined, '', 'Basic x', 'Bearer ', 'Bearer']) {
      const r = await auth.authenticate(h);
      expect(r).toMatchObject({ ok: false, status: 401 });
      if (!r.ok) expect(r.outcome.errors[0]!.code).toBe('SIGN_IN');
    }
    expect(backend.calls).toEqual([]);
  });

  it('an invalid bearer → 401 SIGN_IN', async () => {
    const { auth } = setup();
    const r = await auth.authenticate(bearer(jwt('nobody')));
    expect(r).toMatchObject({ ok: false, status: 401 });
    if (!r.ok) expect(r.outcome.errors[0]!.code).toBe('SIGN_IN');
  });

  it('signed in but not in content_reviewers → 403 NOT_A_REVIEWER (also when inactive)', async () => {
    const { auth } = setup();
    for (const t of [learnerToken, inactiveToken]) {
      const r = await auth.authenticate(bearer(t));
      expect(r).toMatchObject({ ok: false, status: 403 });
      if (!r.ok) expect(r.outcome.errors[0]!.code).toBe('NOT_A_REVIEWER');
    }
  });

  it('a valid reviewer gets the Session: reviewer ID, languages, maintainer from the admin role', async () => {
    const { auth, backend } = setup();
    const r = await auth.authenticate(bearer(reviewerToken));
    expect(r).toEqual({
      ok: true,
      token: reviewerToken,
      session: {
        reviewerId: 'rev-zz-01',
        userId: 'user-rev',
        languages: ['zz-synthetic'],
        isMaintainer: false,
        expiresAt: '2026-12-27T13:00:00.000Z',
      },
    });
    // The user check and the reviewer row both use the caller's own token, never another key.
    expect(backend.calls.map((c) => new URL(c.url).pathname)).toEqual([
      '/auth/v1/user',
      '/rest/v1/content_reviewers',
    ]);
    for (const h of backend.headers) {
      expect(h.authorization).toBe(bearer(reviewerToken));
      expect(h.apikey).toBe(BACKEND.publishableKey);
    }
    const m = await auth.authenticate(bearer(maintainerToken));
    expect(m.ok && m.session.isMaintainer).toBe(true);
  });

  it('caches the result for 60 s by the token’s SHA-256, never the token itself', async () => {
    const { auth, backend, now } = setup();
    await auth.authenticate(bearer(reviewerToken));
    await auth.authenticate(bearer(reviewerToken));
    expect(backend.calls).toHaveLength(2);
    expect(JSON.stringify([...auth.cacheKeys()])).not.toContain(reviewerToken);
    expect([...auth.cacheKeys()]).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
    now.t += 60_001;
    await auth.authenticate(bearer(reviewerToken));
    expect(backend.calls).toHaveLength(4);
  });

  it('owner-only operations need the admin role → 403 MAINTAINER_ONLY', async () => {
    const { auth } = setup();
    const r = await auth.authenticate(bearer(reviewerToken));
    const m = await auth.authenticate(bearer(maintainerToken));
    if (!r.ok || !m.ok) throw new Error('setup');
    const refused = requireMaintainer(r.session);
    expect(refused?.status).toBe(403);
    expect(refused?.outcome.errors[0]!.code).toBe('MAINTAINER_ONLY');
    expect(requireMaintainer(m.session)).toBeUndefined();
  });

  it('a language outside the reviewer’s → 403 LANGUAGE_NOT_ALLOWED', async () => {
    const { auth } = setup();
    const r = await auth.authenticate(bearer(reviewerToken));
    if (!r.ok) throw new Error('setup');
    expect(requireLanguage(r.session, 'zz-synthetic')).toBeUndefined();
    const refused = requireLanguage(r.session, 'en');
    expect(refused?.status).toBe(403);
    expect(refused?.outcome.errors[0]!.code).toBe('LANGUAGE_NOT_ALLOWED');
  });

  it('a backend that cannot be reached is reported, not taken as signed out', async () => {
    const auth = createAuth({
      ...BACKEND,
      fetch: async () => {
        throw new Error('offline');
      },
    });
    const r = await auth.authenticate(bearer(reviewerToken));
    expect(r).toMatchObject({ ok: false, status: 502 });
    if (!r.ok) expect(r.outcome.errors[0]!.code).toBe('NETWORK');
  });
});
