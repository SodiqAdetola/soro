// Calls to Supabase Auth (GoTrue) from Edge Functions, over its REST API with the project's
// publishable key. Used for email codes (email-code, web-deletion) and to check a token
// (merge-anonymous). Each call maps Auth's errors to the few outcomes the handlers need; Auth's
// messages never reach the app (Principle V).

export type AuthUser = { id: string; isAnonymous: boolean; email: string | null };
export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  userId: string;
};
export type Sent = 'sent' | { retryAfterSeconds: number };

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Auth's own "only request this after N seconds" limit (R-03: one code per 60 s). */
async function retryAfter(res: Response): Promise<number | null> {
  if (res.status !== 429) return null;
  const text = await res.text().catch(() => '');
  const m = /after (\d+) seconds?/i.exec(text);
  return m ? Number(m[1]) : 60;
}

async function errorCode(res: Response): Promise<string> {
  try {
    const body = (await res.clone().json()) as { error_code?: string; code?: string };
    return String(body.error_code ?? body.code ?? '');
  } catch {
    return '';
  }
}

export function gotrue(url: string, apiKey: string, fetchFn: Fetch = (i, init) => fetch(i, init)) {
  const base = `${url.replace(/\/$/, '')}/auth/v1`;
  const headers = (token?: string) => ({
    apikey: apiKey,
    'content-type': 'application/json',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  });

  return {
    /** The user a token belongs to, or null if the token is not valid. */
    async getUser(token: string): Promise<AuthUser | null> {
      const res = await fetchFn(`${base}/user`, { method: 'GET', headers: headers(token) });
      if (!res.ok) return null;
      const u = (await res.json()) as { id?: string; is_anonymous?: boolean; email?: string };
      return typeof u.id === 'string'
        ? { id: u.id, isAnonymous: u.is_anonymous === true, email: u.email || null }
        : null;
    },

    /** Starts linking an email to the signed-in (anonymous) user: Auth sends an email-change
     * code. 'exists' when another account already has the address (R-02). */
    async requestEmailChange(userToken: string, email: string): Promise<Sent | 'exists'> {
      const res = await fetchFn(`${base}/user`, {
        method: 'PUT',
        headers: headers(userToken),
        body: JSON.stringify({ email }),
      });
      if (res.ok) return 'sent';
      const wait = await retryAfter(res.clone());
      if (wait !== null) return { retryAfterSeconds: wait };
      if ((await errorCode(res)) === 'email_exists' || res.status === 422) return 'exists';
      throw new Error(`auth: email change failed (${res.status})`);
    },

    /** Sends a sign-in code. With createUser false, an unknown address sends nothing and
     * returns 'noUser'. */
    async sendOtp(email: string, createUser: boolean): Promise<Sent | 'noUser'> {
      const res = await fetchFn(`${base}/otp`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ email, create_user: createUser }),
      });
      if (res.ok) return 'sent';
      const wait = await retryAfter(res.clone());
      if (wait !== null) return { retryAfterSeconds: wait };
      if (!createUser && [400, 422].includes(res.status)) return 'noUser';
      throw new Error(`auth: code request failed (${res.status})`);
    },

    /** Checks a code. A session on success; null for a wrong, used or expired code. */
    async verify(
      email: string,
      code: string,
      type: 'email' | 'email_change',
      userToken?: string,
    ): Promise<AuthSession | null> {
      const res = await fetchFn(`${base}/verify`, {
        method: 'POST',
        headers: headers(userToken),
        body: JSON.stringify({ type, email, token: code }),
      });
      if ([400, 401, 403, 404, 422].includes(res.status)) return null;
      if (res.status === 429) return null;
      if (!res.ok) throw new Error(`auth: verify failed (${res.status})`);
      const s = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        user?: { id?: string };
      };
      if (!s.access_token || !s.refresh_token || !s.user?.id) return null;
      return {
        accessToken: s.access_token,
        refreshToken: s.refresh_token,
        expiresIn: s.expires_in ?? 3600,
        userId: s.user.id,
      };
    },
  };
}

export function gotrueFromEnv() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY must be set');
  return gotrue(url, key);
}
