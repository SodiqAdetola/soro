// The bridge's reviewer session (spec 002 T024; research D4; contracts/local-api.md "Auth"). Every
// API request carries the reviewer's own Supabase access token. The bridge checks it with
// `GET /auth/v1/user` and reads the caller's `content_reviewers` row with the same token (RLS
// `select_self`); no other key is used. The result is cached for 60 s under the token's SHA-256:
// the token itself is never kept. The backend checks roles again on every function call; these
// checks give a clear message and keep a paid run from starting that the backend would refuse.
import { createHash } from 'node:crypto';
import type { FetchFn } from '../lib/backend.ts';
import type { Outcome } from '../lib/command.ts';

/** data-model.md `Session`. `isMaintainer` only hides owner-only screens. */
export type Session = {
  reviewerId: string;
  userId: string;
  languages: string[];
  isMaintainer: boolean;
  /** When the access token expires, from its `exp` claim. */
  expiresAt: string;
};

export type Refusal = { status: number; outcome: Outcome };

export type AuthResult = { ok: true; session: Session; token: string } | ({ ok: false } & Refusal);

const CACHE_MS = 60_000;

export const refuse = (status: number, code: string, message: string): Refusal => ({
  status,
  outcome: { ok: false, errors: [{ code, message }], warnings: [] },
});

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** The token's `exp`, read without verifying (the backend verified it). */
function expiresAt(token: string): string {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as { exp?: unknown };
    if (typeof payload.exp === 'number') return new Date(payload.exp * 1000).toISOString();
  } catch {
    // fall through
  }
  return new Date(0).toISOString();
}

export function createAuth(deps: {
  url: string;
  publishableKey: string;
  fetch: FetchFn;
  now?: () => number;
}) {
  const now = deps.now ?? (() => Date.now());
  const base = deps.url.replace(/\/$/, '');
  const cache = new Map<string, { until: number; session: Session }>();

  async function read(path: string, token: string): Promise<{ status: number; body: unknown }> {
    const res = await deps.fetch(`${base}${path}`, {
      method: 'GET',
      headers: { apikey: deps.publishableKey, authorization: `Bearer ${token}` },
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
  }

  async function authenticate(authorization: string | undefined): Promise<AuthResult> {
    const token = /^Bearer (\S+)$/.exec(authorization ?? '')?.[1];
    if (!token) return { ok: false, ...refuse(401, 'SIGN_IN', 'Sign in to continue.') };
    const key = sha256(token);
    const hit = cache.get(key);
    if (hit && hit.until > now()) return { ok: true, session: hit.session, token };
    cache.delete(key);
    try {
      const user = await read('/auth/v1/user', token);
      const u = user.body as { id?: unknown; app_metadata?: { role?: unknown } } | null;
      if (user.status !== 200 || typeof u?.id !== 'string') {
        return { ok: false, ...refuse(401, 'SIGN_IN', 'Your session has ended. Sign in again.') };
      }
      const rows = await read(
        `/rest/v1/content_reviewers?select=reviewer_id,language_codes,active&user_id=eq.${encodeURIComponent(u.id)}`,
        token,
      );
      const row = Array.isArray(rows.body)
        ? (rows.body as { reviewer_id?: unknown; language_codes?: unknown; active?: unknown }[])[0]
        : undefined;
      if (
        rows.status !== 200 ||
        !row ||
        row.active === false ||
        typeof row.reviewer_id !== 'string' ||
        !Array.isArray(row.language_codes)
      ) {
        return {
          ok: false,
          ...refuse(403, 'NOT_A_REVIEWER', 'This account is not a Soro reviewer.'),
        };
      }
      const session: Session = {
        reviewerId: row.reviewer_id,
        userId: u.id,
        languages: (row.language_codes as unknown[]).filter(
          (l): l is string => typeof l === 'string',
        ),
        isMaintainer: u.app_metadata?.role === 'admin',
        expiresAt: expiresAt(token),
      };
      cache.set(key, { until: now() + CACHE_MS, session });
      return { ok: true, session, token };
    } catch (e) {
      return { ok: false, ...refuse(502, 'NETWORK', (e as Error).message) };
    }
  }

  return {
    authenticate,
    /** The cache's keys, for tests: token hashes only. */
    cacheKeys: () => cache.keys(),
  };
}

export type Auth = ReturnType<typeof createAuth>;

export function requireMaintainer(session: Session): Refusal | undefined {
  return session.isMaintainer
    ? undefined
    : refuse(403, 'MAINTAINER_ONLY', 'Only the maintainer can do this.');
}

export function requireLanguage(session: Session, languageCode: string): Refusal | undefined {
  return session.languages.includes(languageCode)
    ? undefined
    : refuse(403, 'LANGUAGE_NOT_ALLOWED', 'You do not review this language.');
}

/** The entries of a list in the caller's languages only (FR-002). */
export const inLanguages = <T>(
  session: Session,
  list: readonly T[],
  languageOf: (t: T) => string | undefined,
): T[] => list.filter((t) => session.languages.includes(languageOf(t) ?? ''));
