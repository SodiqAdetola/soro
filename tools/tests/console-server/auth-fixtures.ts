// A fake Supabase for the bridge's auth tests: `/auth/v1/user` and the caller's
// `content_reviewers` row, keyed by access token. Records every request.
import { fakeBackend, type Call, type Headers } from '../helpers/fake-backend.ts';

export const BACKEND = { url: 'https://project.example', publishableKey: 'sb_publishable_x' };

/** A token that looks like a Supabase JWT, with an `exp` claim. */
export function jwt(sub: string, exp = Math.floor(Date.parse('2026-12-27T13:00:00Z') / 1000)) {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub, exp })}.sig-${sub}`;
}

export type FakeUser = {
  id: string;
  role?: 'admin' | 'reviewer';
  reviewer?: { reviewer_id: string; language_codes: string[]; active?: boolean };
};

export function fakeSupabase(
  users: Record<string, FakeUser>,
  extra?: (call: Call, headers: Headers) => { status?: number; body: unknown } | undefined,
) {
  return fakeBackend((call, headers) => {
    const token = headers.authorization?.replace(/^Bearer /, '') ?? '';
    const user = users[token];
    const url = new URL(call.url);
    if (url.pathname === '/auth/v1/user') {
      if (!user) return { status: 401, body: { message: 'invalid JWT' } };
      return { body: { id: user.id, app_metadata: user.role ? { role: user.role } : {} } };
    }
    if (url.pathname === '/rest/v1/content_reviewers') {
      if (!user) return { status: 401, body: { message: 'JWT' } };
      // RLS select_self: only the caller's own row.
      const wanted = url.searchParams.get('user_id');
      const own =
        wanted === `eq.${user.id}` && user.reviewer ? [{ active: true, ...user.reviewer }] : [];
      return { body: own };
    }
    return extra?.(call, headers) ?? { status: 404, body: { message: 'not found' } };
  });
}

export const reviewerToken = jwt('user-rev');
export const maintainerToken = jwt('user-admin');
export const learnerToken = jwt('user-learner');
export const inactiveToken = jwt('user-inactive');

export const USERS: Record<string, FakeUser> = {
  [reviewerToken]: {
    id: 'user-rev',
    role: 'reviewer',
    reviewer: { reviewer_id: 'rev-zz-01', language_codes: ['zz-synthetic'] },
  },
  [maintainerToken]: {
    id: 'user-admin',
    role: 'admin',
    reviewer: { reviewer_id: 'rev-owner', language_codes: ['zz-synthetic', 'en'] },
  },
  [learnerToken]: { id: 'user-learner' },
  [inactiveToken]: {
    id: 'user-inactive',
    role: 'reviewer',
    reviewer: { reviewer_id: 'rev-gone', language_codes: ['zz-synthetic'], active: false },
  },
};
