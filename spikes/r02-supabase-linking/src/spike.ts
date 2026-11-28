// THROWAWAY spike for research R-02 (tasks T011). Not production code; never merged into
// backend/ or frontend/. Each step prints PASS/FAIL lines for copying into research.md R-02.
//
// Steps are split at every email code so they can run non-interactively. Sessions between steps
// are kept in .spike-state.json (git-ignored; it holds refresh tokens).
//
//   1. link-start <email>      anonymous user A -> progress row -> updateUser({ email })   [email 1]
//   2. link-verify <code>      verify the email_change code: same user.id, progress intact
//   3. existing-start          new anonymous user B -> progress row -> signInWithOtp(email) [email 2]
//   4. existing-verify <code>  sign in to the now-existing account: user A again, B's rows not visible
//   5. oauth-link google       anonymous -> progress row -> linkIdentity() via browser (optional)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

const stateFile = new URL('../.spike-state.json', import.meta.url);

interface State {
  email?: string;
  linkedUserId?: string;
  linkSession?: Session;
  anonBId?: string;
  anonBSession?: Session;
}

function loadEnv(): { url: string; key: string } {
  const env: Record<string, string> = {};
  try {
    for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(
      '\n',
    )) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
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
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, flowType: 'pkce' },
  });

const loadState = (): State =>
  existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, 'utf8')) as State) : {};
const saveState = (s: State): void =>
  writeFileSync(stateFile, JSON.stringify(s, null, 2), { mode: 0o600 });

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): boolean {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`,
  );
  return ok;
}

async function resume(session: Session | undefined): Promise<SupabaseClient> {
  if (!session) throw new Error('No saved session. Run the matching *-start step first.');
  const sb = newClient();
  const { error } = await sb.auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  if (error) throw new Error(`Could not restore session: ${error.message}`);
  return sb;
}

async function anonymousWithProgress(sb: SupabaseClient, lessonId: string): Promise<string> {
  const { data, error } = await sb.auth.signInAnonymously();
  if (!check('anonymous sign-in', !error && !!data.user, error?.message)) process.exit(1);
  check('user is anonymous', data.user!.is_anonymous === true);
  const ins = await sb.from('spike_progress').insert({ lesson_id: lessonId });
  check('write progress row as anonymous user', !ins.error, ins.error?.message);
  console.log(`      anonymous user.id = ${data.user!.id}`);
  return data.user!.id;
}

async function progressRows(sb: SupabaseClient): Promise<string[]> {
  const { data, error } = await sb.from('spike_progress').select('lesson_id');
  if (error) throw new Error(error.message);
  return data.map((r) => r.lesson_id as string);
}

async function currentSession(sb: SupabaseClient): Promise<Session> {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('No session after step.');
  return data.session;
}

async function linkStart(email: string): Promise<void> {
  const sb = newClient();
  const anonId = await anonymousWithProgress(sb, 'lesson-email-link');
  const upd = await sb.auth.updateUser({ email });
  check('updateUser({ email }) accepted (code emailed)', !upd.error, upd.error?.message);
  saveState({ email, linkedUserId: anonId, linkSession: await currentSession(sb) });
  console.log(`\nNext: link-verify <code from the email to ${email}>`);
}

async function linkVerify(token: string): Promise<void> {
  const state = loadState();
  const sb = await resume(state.linkSession);
  const ver = await sb.auth.verifyOtp({ email: state.email!, token, type: 'email_change' });
  if (!check('verifyOtp(type: email_change) accepts the code', !ver.error, ver.error?.message)) {
    console.log('      Possible repro of supabase/supabase#25787. Record the error above.');
    return;
  }
  const { data } = await sb.auth.getUser();
  check('same user.id after linking', data.user?.id === state.linkedUserId, {
    before: state.linkedUserId,
    after: data.user?.id,
  });
  check('user is no longer anonymous', data.user?.is_anonymous === false);
  check(
    'email is set on the user',
    data.user?.email === state.email!.toLowerCase(),
    data.user?.email,
  );
  const rows = await progressRows(sb);
  check(
    'anonymous progress still readable after linking',
    rows.includes('lesson-email-link'),
    rows,
  );
  saveState({ ...state, linkSession: await currentSession(sb) });
  console.log('\nNext (this sends a second email): existing-start');
}

async function existingStart(): Promise<void> {
  const state = loadState();
  if (!state.email) throw new Error('Run link-start and link-verify first.');
  const sb = newClient();
  const anonBId = await anonymousWithProgress(sb, 'lesson-before-sign-in');
  const otp = await sb.auth.signInWithOtp({
    email: state.email,
    options: { shouldCreateUser: false },
  });
  check('signInWithOtp(existing email) accepted (code emailed)', !otp.error, otp.error?.message);
  saveState({ ...state, anonBId, anonBSession: await currentSession(sb) });
  console.log(`\nNext: existing-verify <code from the email to ${state.email}>`);
}

async function existingVerify(token: string): Promise<void> {
  const state = loadState();
  const sb = await resume(state.anonBSession);
  const ver = await sb.auth.verifyOtp({ email: state.email!, token, type: 'email' });
  if (!check('sign-in to the existing account', !ver.error, ver.error?.message)) return;
  const existingId = ver.data.user?.id;
  check('session switched away from the anonymous user', existingId !== state.anonBId, {
    anonBId: state.anonBId,
    existingId,
  });
  check('a second client signing in gets the linked user.id', existingId === state.linkedUserId, {
    linkedUserId: state.linkedUserId,
    existingId,
  });
  const rows = await progressRows(sb);
  console.log(`      rows visible to the existing account: ${JSON.stringify(rows)}`);
  check('the linked account still sees its own progress', rows.includes('lesson-email-link'));
  check(
    "anonymous user B's rows are NOT visible (the app must merge them)",
    !rows.includes('lesson-before-sign-in'),
  );
  console.log(
    '      Merge flow: before switching, the client keeps its anonymous op-log; after sign-in it\n' +
      '      pushes the op-log to the new session, the server merges it (A8), then a server-side\n' +
      '      function (service role) deletes the anonymous user.',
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
      res.end('Done. You can close this tab.');
      server.close();
      resolve(params.get('code') ?? `ERROR: ${params.get('error_description') ?? 'no code'}`);
    }).listen(3000);
  });
  if (!check('provider redirected back with a code', !code.startsWith('ERROR'), code)) return;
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

const [step, arg] = process.argv.slice(2);
if (step === 'link-start' && arg) await linkStart(arg);
else if (step === 'link-verify' && arg) await linkVerify(arg);
else if (step === 'existing-start') await existingStart();
else if (step === 'existing-verify' && arg) await existingVerify(arg);
else if (step === 'oauth-link' && (arg === 'google' || arg === 'apple')) await oauthLink(arg);
else {
  console.error(
    'Usage: tsx src/spike.ts link-start <email> | link-verify <code> | existing-start |\n' +
      '       existing-verify <code> | oauth-link <google|apple>',
  );
  process.exit(2);
}
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
