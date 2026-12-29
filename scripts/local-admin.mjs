#!/usr/bin/env node
// Runs one `soro` command with your own admin session on the LOCAL backend (supabase start), for
// the steps a fresh local stack needs, such as publishing the approval policies:
//
//   node scripts/local-admin.mjs --email you@example.com policy publish --language yo
//
// It asks the local auth server for a sign-in code, reads it from the local mail catcher
// (Mailpit, http://127.0.0.1:54324), signs in, and runs `pnpm soro <command>` with
// SORO_ADMIN_ACCESS_TOKEN set for that command only. The token is never printed or written. It
// refuses any backend that is not on this computer: the hosted project's steps are run by hand.
// SORO_BACKEND_URL and SORO_BACKEND_PUBLISHABLE_KEY are the local stack's public values; without
// them it asks `supabase status` for them.
// This signs in as the address given: only its owner runs it. Tests use an account of their own.
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const at = args.indexOf('--email');
const email = at >= 0 ? args[at + 1] : undefined;
const command = at >= 0 ? [...args.slice(0, at), ...args.slice(at + 2)] : args;
if (!process.env.SORO_BACKEND_URL && !process.env.SORO_BACKEND_PUBLISHABLE_KEY) {
  const status = spawnSync('supabase', ['status', '-o', 'json'], {
    cwd: new URL('../backend', import.meta.url),
    encoding: 'utf8',
  }).stdout;
  try {
    const s = JSON.parse(status.slice(status.indexOf('{'), status.lastIndexOf('}') + 1));
    process.env.SORO_BACKEND_URL = s.API_URL;
    process.env.SORO_BACKEND_PUBLISHABLE_KEY = s.PUBLISHABLE_KEY ?? s.ANON_KEY;
  } catch {
    // Not running: said below.
  }
}
const url = process.env.SORO_BACKEND_URL?.replace(/\/$/, '');
const key = process.env.SORO_BACKEND_PUBLISHABLE_KEY;

function fail(message, code = 2) {
  console.error(`local-admin: ${message}`);
  process.exit(code);
}
if (!email || !command.length) {
  fail('usage: node scripts/local-admin.mjs --email <you> <soro command…>');
}
if (!url || !key) fail('the local backend is not running: `supabase start` in backend/');
const host = new URL(url).hostname;
if (host !== '127.0.0.1' && host !== 'localhost') {
  fail(`${url} is not the local backend; run hosted steps by hand with your own session`);
}

// The test stack (scripts/test-stack.mjs) has its own mail catcher; also only on this computer.
const mailUrl = new URL(process.env.SORO_LOCAL_MAIL_URL ?? `http://${host}:54324`);
if (mailUrl.hostname !== '127.0.0.1' && mailUrl.hostname !== 'localhost') {
  fail(`${mailUrl.origin} is not a local mail catcher`);
}
const mail = `${mailUrl.origin}/api/v1`;
const headers = { apikey: key, 'content-type': 'application/json' };
const asked = Date.now() - 2000;
const otp = await fetch(`${url}/auth/v1/otp`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ email, create_user: false }),
});
if (!otp.ok)
  fail(
    `the local auth server refused to send a code (${otp.status}): ${(await otp.json().catch(() => ({}))).msg ?? 'no reason given'}`,
    1,
  );

let code;
for (let i = 0; i < 40 && !code; i++) {
  const list = await (await fetch(`${mail}/messages`)).json();
  const m = list.messages?.find(
    (x) => x.To.some((t) => t.Address === email) && Date.parse(x.Created) > asked,
  );
  if (m) {
    const message = await (await fetch(`${mail}/message/${m.ID}`)).json();
    code = /\b(\d{6})\b/.exec(message.Text ?? '')?.[1];
  }
  if (!code) await new Promise((r) => setTimeout(r, 500));
}
if (!code) fail('no sign-in code arrived in the local mail catcher', 1);

const verify = await fetch(`${url}/auth/v1/verify`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ type: 'email', email, token: code }),
});
const token = (await verify.json()).access_token;
if (!token) fail(`sign-in failed (${verify.status})`, 1);

const run = spawnSync('pnpm', ['-s', 'soro', ...command], {
  stdio: 'inherit',
  env: { ...process.env, SORO_ADMIN_ACCESS_TOKEN: token },
});
process.exit(run.status ?? 1);
