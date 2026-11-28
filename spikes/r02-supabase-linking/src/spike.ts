// THROWAWAY spike for research R-02 (tasks T011). Not production code; never merged into
// backend/ or frontend/. Each scenario prints a PASS/FAIL line per check, plus the raw errors,
// for copying into research.md R-02.
//
//   pnpm email-link <email>        anonymous -> progress row -> link email via one-time code
//   pnpm existing-account <email>  anonymous progress, then sign in to an EXISTING account
//   pnpm oauth-link <google|apple> anonymous -> progress row -> linkIdentity() via browser
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function loadEnv(): { url: string; key: string } {
  const env: Record<string, string> = {};
  try {
    for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(
      '\n',
    )) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) env[m[1]!] = m[2]!;
    }
  } catch {
    throw new Error('Missing .env.local. Copy .env.example and fill it in.');
  }
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_ANON_KEY;
  if (!url || !key || url.includes('<'))
    throw new Error('Fill in SUPABASE_URL and SUPABASE_ANON_KEY.');
  return { url, key };
}

const { url, key } = loadEnv();
const newClient = (): SupabaseClient =>
  createClient(url, key, { auth: { persistSession: false, flowType: 'pkce' } });

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`,
  );
}

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function anonymousWithProgress(sb: SupabaseClient, lessonId: string): Promise<string> {
  const { data, error } = await sb.auth.signInAnonymously();
  check('anonymous sign-in', !error && !!data.user, error?.message);
  const userId = data.user!.id;
  check('user is anonymous', data.user!.is_anonymous === true);
  const ins = await sb.from('spike_progress').insert({ lesson_id: lessonId });
  check('write progress row as anonymous user', !ins.error, ins.error?.message);
  console.log(`      anonymous user.id = ${userId}`);
  return userId;
}

async function progressRows(sb: SupabaseClient): Promise<string[]> {
  const { data, error } = await sb.from('spike_progress').select('lesson_id');
  if (error) throw new Error(error.message);
  return data.map((r) => r.lesson_id as string);
}

async function emailLink(email: string): Promise<void> {
  const sb = newClient();
  const anonId = await anonymousWithProgress(sb, 'lesson-email-link');

  const upd = await sb.auth.updateUser({ email });
  check('updateUser({ email }) sends a code', !upd.error, upd.error?.message);

  const token = await ask(`Enter the code emailed to ${email}: `);
  // Linking an email to an anonymous user is an email change, so the type is `email_change`.
  const ver = await sb.auth.verifyOtp({ email, token, type: 'email_change' });
  check('verifyOtp(type: email_change) accepts the code', !ver.error, ver.error?.message);
  if (ver.error) {
    console.log('      Reported bug supabase/supabase#25787 reproduced? Record the error above.');
    return;
  }

  const { data } = await sb.auth.getUser();
  check('same user.id after linking', data.user?.id === anonId, {
    before: anonId,
    after: data.user?.id,
  });
  check('user is no longer anonymous', data.user?.is_anonymous === false);
  check('email is set on the user', data.user?.email === email.toLowerCase(), data.user?.email);
  const rows = await progressRows(sb);
  check('anonymous progress still readable', rows.includes('lesson-email-link'), rows);

  // A fresh device signing in with the same email must land on the same user.
  const other = newClient();
  const otp = await other.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  check('signInWithOtp on a second client sends a code', !otp.error, otp.error?.message);
  const token2 = await ask(`Enter the new sign-in code emailed to ${email}: `);
  const ver2 = await other.auth.verifyOtp({ email, token: token2, type: 'email' });
  check('second client signs in', !ver2.error, ver2.error?.message);
  check('second client gets the same user.id', ver2.data.user?.id === anonId, ver2.data.user?.id);
}

async function existingAccount(email: string): Promise<void> {
  console.log(
    `Precondition: ${email} is already a permanent account (for example from email-link).`,
  );
  const sb = newClient();
  const anonId = await anonymousWithProgress(sb, 'lesson-before-sign-in');

  const otp = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  check('signInWithOtp(existing email) sends a code', !otp.error, otp.error?.message);
  const token = await ask(`Enter the code emailed to ${email}: `);
  const ver = await sb.auth.verifyOtp({ email, token, type: 'email' });
  check('sign-in to the existing account', !ver.error, ver.error?.message);

  const existingId = ver.data.user?.id;
  check('session switched to a different (existing) user', !!existingId && existingId !== anonId, {
    anonId,
    existingId,
  });
  const rows = await progressRows(sb);
  console.log(`      rows visible to the existing account: ${JSON.stringify(rows)}`);
  check(
    'anonymous rows are NOT visible to the existing account (so the app must merge them)',
    !rows.includes('lesson-before-sign-in'),
  );
  console.log(
    '      Merge flow to document: before switching, the client keeps its anonymous op-log; after\n' +
      '      sign-in it pushes the op-log to the new session, the server merges it (A8), then a\n' +
      '      server-side function (service role) deletes the anonymous user.',
  );
}

async function oauthLink(provider: 'google' | 'apple'): Promise<void> {
  const sb = newClient();
  const anonId = await anonymousWithProgress(sb, `lesson-${provider}-link`);
  const redirectTo = 'http://localhost:3000/callback';

  const { data, error } = await sb.auth.linkIdentity({
    provider,
    options: { redirectTo, skipBrowserRedirect: true },
  });
  check(`linkIdentity(${provider}) returns an auth URL`, !error && !!data?.url, error?.message);
  if (!data?.url) return;
  console.log(`\nOpen this URL in a browser and finish the ${provider} sign-in:\n${data.url}\n`);

  const code = await new Promise<string>((resolve) => {
    const server = createServer((req, res) => {
      const params = new URL(req.url ?? '/', redirectTo).searchParams;
      res.end('Done. You can close this tab and return to the terminal.');
      server.close();
      resolve(params.get('code') ?? `ERROR: ${params.get('error_description') ?? 'no code'}`);
    }).listen(3000);
  });
  check('provider redirected back with a code', !code.startsWith('ERROR'), code);
  if (code.startsWith('ERROR')) return;

  const ex = await sb.auth.exchangeCodeForSession(code);
  check('exchangeCodeForSession', !ex.error, ex.error?.message);
  const { data: u } = await sb.auth.getUser();
  check('same user.id after linking', u.user?.id === anonId, { before: anonId, after: u.user?.id });
  check(
    `${provider} identity attached`,
    !!u.user?.identities?.some((i) => i.provider === provider),
    u.user?.identities?.map((i) => i.provider),
  );
  const rows = await progressRows(sb);
  check('anonymous progress still readable', rows.includes(`lesson-${provider}-link`), rows);
}

const [scenario, arg] = process.argv.slice(2);
if (scenario === 'email-link' && arg) await emailLink(arg);
else if (scenario === 'existing-account' && arg) await existingAccount(arg);
else if (scenario === 'oauth-link' && (arg === 'google' || arg === 'apple')) await oauthLink(arg);
else {
  console.error(
    'Usage: tsx src/spike.ts email-link <email> | existing-account <email> | oauth-link <google|apple>',
  );
  process.exit(2);
}
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
