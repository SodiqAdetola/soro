#!/usr/bin/env node
// `soro doctor` on a copy of your real data, before a change to the pipeline or the console is
// handed back (CLAUDE.md). Your own local database is only read (pg_dump), and your private content
// repository only copied:
//
//   node scripts/doctor-on-copy.mjs
//
// It empties the test stack (scripts/test-stack.mjs), loads the copy, applies any newer migration,
// runs doctor with this working tree's code, and removes every copy, also when a step fails. It
// signs in as a maintainer made only on the copy, never as you.
// SORO_CONTENT_REPO names the private repository; it is ../soro-content without it.
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const email = 'doctor-copy@soro.test';
const content = path.resolve(process.env.SORO_CONTENT_REPO ?? path.join(root, '../soro-content'));
if (!existsSync(path.join(content, 'content'))) {
  console.error('usage: node scripts/doctor-on-copy.mjs  (needs ../soro-content)');
  process.exit(2);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 1 << 30,
    ...opts,
  });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args[0]} failed: ${String(r.stderr ?? r.error).slice(-2000)}`);
  }
  return r.stdout;
}
const stack = (...args) => run('node', ['scripts/test-stack.mjs', ...args]);

const dir = mkdtempSync(path.join(tmpdir(), 'soro-copy-'));
chmodSync(dir, 0o700);
let code = 1;
let loaded = false;
try {
  console.log('Copying your local database and content…');
  const dump = path.join(dir, 'soro.dump');
  const pgDump = ['pg_dump', '-U', 'postgres', '-d', 'postgres', '-Fc'];
  writeFileSync(dump, run('docker', ['exec', 'supabase_db_soro', ...pgDump]), { mode: 0o600 });
  cpSync(content, path.join(dir, 'soro-content'), { recursive: true });
  console.log('Loading the copy into the test stack…');
  loaded = true;
  stack('restore', dump);
  stack('reviewer', email, 'rev-doctor-copy', 'zz');
  const env = JSON.parse(String(stack('env')).trim().split('\n').at(-1));
  const copy = (d) => path.join(dir, 'soro-content/content', d);
  code =
    spawnSync('node', ['scripts/local-admin.mjs', '--email', email, 'doctor'], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        ...env,
        SORO_COURSES_ROOT: copy('courses'),
        SORO_DRAFTS_ROOT: copy('drafts'),
      },
    }).status ?? 1;
} catch (e) {
  console.error(`doctor-on-copy: ${e.message}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
  try {
    if (loaded) stack('reset');
  } catch (e) {
    console.error(
      `doctor-on-copy: the copy is still in the test stack (${e.message}); remove it with \`node scripts/test-stack.mjs stop\``,
    );
    code = 1;
  }
}
process.exit(code);
