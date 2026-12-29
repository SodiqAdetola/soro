#!/usr/bin/env node
// Play one finished unit of a real course on your own phone, in Expo Go, before the rest of the plan
// is ready (spec 002 FR-046; docs/dev/test-on-iphone.md):
//
//   pnpm --filter @soro/frontend start:unit u01
//   pnpm --filter @soro/frontend start:unit u01 --course yo-from-en --clear   (Expo's own options)
//
// Not a release: the packs are signed with this Mac's dev key, which only dev builds trust, and
// nothing is uploaded. It reads the private course (SORO_COURSES_ROOT, else ../soro-content) and
// changes nothing in it. `--content` names another content root (tests). `--build-only` stops before starting Expo.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(frontend, '..');
const args = process.argv.slice(2);
const take = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args.splice(at, 2)[1];
};
const course = take('--course') ?? 'yo-from-en';
const content = take('--content');
const only = args.indexOf('--build-only');
if (only >= 0) args.splice(only, 1);
const unit = args[0]?.startsWith('-') ? undefined : args.shift();
if (!unit) {
  console.error('usage: pnpm --filter @soro/frontend start:unit <unit> [--course <id>]');
  process.exit(2);
}

const env = {
  ...process.env,
  SORO_APP_VARIANT: 'dev',
  SORO_COURSES_ROOT:
    process.env.SORO_COURSES_ROOT ?? path.join(repo, '..', 'soro-content', 'content', 'courses'),
};
// The app plays from its packs. A local backend's 127.0.0.1 address means the phone itself there.
delete env.SORO_BACKEND_URL;
delete env.SORO_BACKEND_PUBLISHABLE_KEY;

const run = (...command) => {
  const r = spawnSync('pnpm', command, { cwd: frontend, env, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run('-w', '-s', 'soro', 'theme', 'generate');
run('-s', 'dev-seed', course, '--unit', unit, ...(content ? ['--content', content] : []));
if (only < 0) run('exec', 'expo', 'start', '--go', ...args);
