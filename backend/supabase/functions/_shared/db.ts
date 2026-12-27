// Calls to the Postgres functions from Edge Functions, with the service role (which only Edge
// Functions hold). The SQL functions raise the error code as their message (0004 sync_fail);
// this turns those into HttpErrors and lets anything else propagate as a 500.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ERROR_CODES, HttpError, type ErrorCode } from './errors.ts';

let admin: SupabaseClient | undefined;

export function adminClient(): SupabaseClient {
  admin ??= createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  return admin;
}

/** Calls an RPC as the service role. A contract error code becomes an HttpError. */
export async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await adminClient().rpc(name, args);
  if (error) {
    if ((ERROR_CODES as readonly string[]).includes(error.message)) {
      throw new HttpError(error.message as ErrorCode);
    }
    throw new Error(`rpc ${name} failed: ${error.code ?? ''}`);
  }
  return data as T;
}

export function emailHashKey(): string {
  const key = Deno.env.get('EMAIL_HASH_KEY');
  if (!key) throw new Error('EMAIL_HASH_KEY must be set (supabase secrets set EMAIL_HASH_KEY=...)');
  return key;
}
