// The per-session console token (spec 002 T020; contracts/local-api.md "Local server security"
// step 4; data-model.md §3). 32 random bytes, base64url, made new on every start of
// `soro console` and held only in this process's memory: never written, logged (beyond the one
// startup line) or stored. Every API request must carry it; the comparison is constant-time.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export type ConsoleToken = {
  /** For the startup line only. */
  readonly value: string;
  /** Whether a request's `X-Soro-Console-Token` is this token. */
  matches(candidate: string | undefined): boolean;
};

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

export function newConsoleToken(): ConsoleToken {
  const value = randomBytes(32).toString('base64url');
  const expected = digest(value);
  return {
    value,
    // Hashing both sides first gives equal-length buffers, so timingSafeEqual never throws and
    // the time taken does not depend on the candidate's length or content.
    matches: (candidate) =>
      typeof candidate === 'string' && timingSafeEqual(digest(candidate), expected),
  };
}
