// JWT and role extraction for Edge Functions (contracts/backend-api.md "Auth" and "Roles").
//
// The Edge runtime verifies the JWT signature before a function runs (`verify_jwt`, the default;
// only the public web-deletion endpoints turn it off). This module then reads the verified
// claims. As defence in depth it also rejects expired tokens and unknown roles.
import { HttpError } from './errors.ts';

export const ROLES = ['learner', 'reviewer', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export type Caller = { userId: string; role: Role; isAnonymous: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function decodePayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (!part) throw new HttpError('FORBIDDEN', { status: 401 });
  try {
    const b64 = part
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    const claims = JSON.parse(json);
    if (!claims || typeof claims !== 'object') throw new Error('not an object');
    return claims as Record<string, unknown>;
  } catch {
    throw new HttpError('FORBIDDEN', { status: 401 });
  }
}

/** The signed-in caller. Throws FORBIDDEN (401) when there is no valid user token. */
export function callerFromRequest(req: Request, nowSeconds = Date.now() / 1000): Caller {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) throw new HttpError('FORBIDDEN', { status: 401 });
  const claims = decodePayload(match[1]!);

  const sub = claims.sub;
  if (typeof sub !== 'string' || !UUID.test(sub)) throw new HttpError('FORBIDDEN', { status: 401 });
  if (typeof claims.exp === 'number' && claims.exp <= nowSeconds)
    throw new HttpError('FORBIDDEN', { status: 401 });

  const appMetadata = (claims.app_metadata ?? {}) as Record<string, unknown>;
  const raw = appMetadata.role;
  const role = raw === undefined || raw === null || raw === '' ? 'learner' : raw;
  if (!(ROLES as readonly unknown[]).includes(role)) throw new HttpError('FORBIDDEN');

  return { userId: sub, role: role as Role, isAnonymous: claims.is_anonymous === true };
}

/** Throws FORBIDDEN (403) unless the caller has one of `roles`. */
export function requireRole(caller: Caller, ...roles: Role[]): void {
  if (!roles.includes(caller.role)) throw new HttpError('FORBIDDEN');
}
