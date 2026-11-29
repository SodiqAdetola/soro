// Email addresses in Edge Functions (T089, T099). Counters for code limits are keyed by an HMAC
// of the normalised address under a server secret (EMAIL_HASH_KEY), so the database never holds
// the address and the hash cannot be reversed by guessing addresses (decided 2026-11-29).
import { z } from 'zod';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** A normalised email address, at most 254 characters. */
export const emailSchema = z
  .string()
  .max(320)
  .transform(normalizeEmail)
  .pipe(z.email().max(254));

/** Email codes are numeric; Supabase issues 6 to 10 digits depending on configuration (R-03). */
export const codeSchema = z.string().regex(/^\d{6,10}$/);

export async function hashEmail(email: string, key: string): Promise<string> {
  if (!key) throw new Error('EMAIL_HASH_KEY is not set');
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey(
    'raw',
    enc.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', k, enc.encode(normalizeEmail(email)));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
