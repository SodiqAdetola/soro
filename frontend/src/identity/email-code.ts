// Email-code sign-up, sign-in and linking (T093; FR-043, FR-045; research R-02, R-03). There are
// no passwords. Codes are requested and checked through the `email-code` Edge Function, which
// enforces the spec's limits per address (5 codes an hour, 5 wrong attempts per code) on top of
// Supabase Auth's own:
//   link    the anonymous learner adds the email; Supabase keeps the same user ID, so progress
//           needs no merge (R-02: `updateUser({email})` then an `email_change` code);
//   signIn  the learner signs in to an account (created if the address is new); the caller then
//           merges the anonymous progress into it (account.ts, FR-045).
// Errors are codes for the screens to translate (Principle V). RATE_LIMITED carries the retry
// time. Codes may be 6 to 10 digits, whatever the project issues (R-03: the hosted project
// issued 8).
import { BackendError, type Backend } from '../api/client.ts';

export type CodePurpose = 'link' | 'signIn';

export type CodeError =
  | { error: 'INVALID_EMAIL' }
  | { error: 'INVALID_CODE_FORMAT' }
  /** link: another account already has this address; offer sign-in instead. */
  | { error: 'TAKEN' }
  | { error: 'WRONG_CODE' }
  /** retryAfterSeconds 0 means "ask for a new code now" (the code was locked). */
  | { error: 'RATE_LIMITED'; retryAfterSeconds: number }
  | { error: 'OFFLINE' }
  | { error: 'FAILED' };

export type CodeSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  userId: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const isEmail = (e: string) =>
  EMAIL.test(normalizeEmail(e)) && normalizeEmail(e).length <= 254;
export const CODE = /^\d{6,10}$/;

function mapError(e: unknown): CodeError {
  if (!(e instanceof BackendError)) return { error: 'FAILED' };
  switch (e.code) {
    case 'RATE_LIMITED':
      return { error: 'RATE_LIMITED', retryAfterSeconds: e.retryAfterSeconds ?? 60 };
    case 'CONFLICT':
      return { error: 'TAKEN' };
    case 'VALIDATION':
      if (e.details?.some((d) => d.code === 'invalid_code')) return { error: 'WRONG_CODE' };
      return { error: 'FAILED' };
    case 'NETWORK':
    case 'NOT_SIGNED_IN':
    case 'NOT_CONFIGURED':
      return { error: 'OFFLINE' };
    default:
      return { error: 'FAILED' };
  }
}

export async function requestCode(
  backend: Backend,
  email: string,
  purpose: CodePurpose,
): Promise<{ ok: true } | ({ ok: false } & CodeError)> {
  if (!isEmail(email)) return { ok: false, error: 'INVALID_EMAIL' };
  try {
    await backend.invoke('email-code', {
      action: 'request',
      purpose,
      email: normalizeEmail(email),
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, ...mapError(e) };
  }
}

export async function verifyCode(
  backend: Backend,
  email: string,
  code: string,
  purpose: CodePurpose,
): Promise<{ ok: true; session: CodeSession } | ({ ok: false } & CodeError)> {
  const c = code.replace(/\s+/g, '');
  if (!CODE.test(c)) return { ok: false, error: 'INVALID_CODE_FORMAT' };
  try {
    const r = await backend.invoke<{ session: CodeSession }>('email-code', {
      action: 'verify',
      purpose,
      email: normalizeEmail(email),
      code: c,
    });
    return { ok: true, session: r.session };
  } catch (e) {
    return { ok: false, ...mapError(e) };
  }
}
