#!/usr/bin/env node
// A second local Supabase stack, for tests that need the real migrations: the unit-journey test,
// pgTAP on a new migration, and `soro doctor` against a copy of real data. It has its own project
// ID, ports and Docker volumes, so nothing here can touch your own local stack (`supabase start`
// in backend/), which holds real data and must never be reset.
//
//   node scripts/test-stack.mjs start            start it (migrations applied to a new database)
//   node scripts/test-stack.mjs reset            empty it and apply every migration again
//   node scripts/test-stack.mjs pgtap [files…]   run the database tests on it
//   node scripts/test-stack.mjs env              its public URL, key and database address (JSON)
//   node scripts/test-stack.mjs restore <dump>   replace its data with a pg_dump -Fc of another
//                                                stack, then apply any newer migration
//   node scripts/test-stack.mjs reviewer <email> <reviewerId> <languages>
//                                                add a maintainer who reviews those languages
//   node scripts/test-stack.mjs stop             stop it and delete its volumes
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT = 'soro-test';
const PORTS = { 54320: 55320, 54321: 55321, 54322: 55322, 54323: 55323, 54324: 55324 };
const MORE_PORTS = { 54327: 55327, 54329: 55329, 8083: 8183 };
const DB = `supabase_db_${PROJECT}`;
const EXCLUDED = 'realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workdir = path.join(root, '.test-stack');

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) {
    if (opts.encoding) process.stderr.write(`${r.stdout ?? ''}${r.stderr ?? ''}`);
    throw new Error(`${cmd} ${args[0]} failed (${r.status ?? r.error?.message})`);
  }
  return r;
}
const supabase = (args, opts) => run('supabase', [...args, '--workdir', workdir], opts);

/** Copies backend/supabase, with this stack's project ID and ports. */
function prepare() {
  const from = path.join(root, 'backend', 'supabase');
  const to = path.join(workdir, 'supabase');
  mkdirSync(to, { recursive: true });
  for (const d of ['migrations', 'templates', 'functions']) {
    rmSync(path.join(to, d), { recursive: true, force: true });
    cpSync(path.join(from, d), path.join(to, d), { recursive: true });
  }
  let config = readFileSync(path.join(from, 'config.jsonc'), 'utf8');
  const swap = (a, b) => {
    if (!config.includes(a)) throw new Error(`config.jsonc no longer has ${a}`);
    config = config.replaceAll(a, b);
  };
  swap('"project_id": "soro"', `"project_id": "${PROJECT}"`);
  for (const [a, b] of Object.entries({ ...PORTS, ...MORE_PORTS })) swap(a, String(b));
  // Tests sign in more than once a minute.
  swap('"max_frequency": "60s"', '"max_frequency": "1s"');
  writeFileSync(path.join(to, 'config.jsonc'), config);
}

const running = () =>
  spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', DB], {
    encoding: 'utf8',
  }).stdout?.trim() === 'true';

function env() {
  const r = supabase(['status', '-o', 'json'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  const s = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'), r.stdout.lastIndexOf('}') + 1));
  return {
    SORO_BACKEND_URL: s.API_URL,
    SORO_BACKEND_PUBLISHABLE_KEY: s.PUBLISHABLE_KEY ?? s.ANON_KEY,
    SORO_TEST_DB_CONTAINER: DB,
    SORO_LOCAL_MAIL_URL: `http://127.0.0.1:${PORTS[54324]}`,
  };
}

const commands = {
  start() {
    prepare();
    if (!running()) supabase(['start', '-x', EXCLUDED]);
  },
  reset() {
    commands.start();
    supabase(['db', 'reset', '--local']);
  },
  pgtap(files) {
    // `supabase test db` reads its files from the work directory.
    const tests = path.join(workdir, 'pgtap');
    rmSync(tests, { recursive: true, force: true });
    cpSync(path.join(root, 'backend/tests/pgtap'), tests, { recursive: true });
    const chosen = files.length ? files.map((f) => path.join(tests, path.basename(f))) : [tests];
    supabase(['test', 'db', '--local', ...chosen], { cwd: workdir });
  },
  env() {
    process.stdout.write(`${JSON.stringify(env())}\n`);
  },
  reviewer([email, reviewerId, languages]) {
    const plain = [email, reviewerId, ...(languages ?? '').split(',')];
    if (!plain.every((v) => /^[\w.@-]+$/.test(v ?? ''))) {
      throw new Error('give an email, a reviewer ID and language codes');
    }
    // What a first sign-in and the maintainer's own setup make, in one step. Only on this stack.
    const sql = `
      with u as (
        insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
          raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token,
          recovery_token, email_change, email_change_token_new)
        values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated',
          'authenticated', '${email}', now(),
          '{"provider":"email","providers":["email"],"role":"admin"}', '{}', now(), now(),
          '', '', '', '')
        returning id, email
      ), i as (
        insert into auth.identities (provider_id, user_id, identity_data, provider,
          last_sign_in_at, created_at, updated_at)
        select id::text, id, jsonb_build_object('sub', id, 'email', email,
          'email_verified', true), 'email', now(), now(), now() from u
      )
      insert into public.content_reviewers (user_id, reviewer_id, language_codes)
      select id, '${reviewerId}', string_to_array('${languages}', ',') from u;`;
    const psql = ['psql', '-q', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];
    run('docker', ['exec', '-i', DB, ...psql], {
      input: sql,
      stdio: ['pipe', 'ignore', 'inherit'],
    });
  },
  restore([dump]) {
    if (!dump || !existsSync(dump)) throw new Error('give a pg_dump -Fc file');
    commands.reset();
    // Only the data, into the tables this repository's migrations and the auth server made.
    const list = run('docker', ['exec', '-i', DB, 'pg_restore', '-l'], {
      input: readFileSync(dump),
      stdio: ['pipe', 'pipe', 'inherit'],
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    }).stdout;
    const tables = [...list.matchAll(/TABLE DATA (public|auth) (\S+)/g)]
      .map((m) => `${m[1]}.${m[2]}`)
      .filter((t) => t.startsWith('public.') || /^auth\.(users|identities)$/.test(t));
    const sql = run(
      'docker',
      [
        'exec',
        '-i',
        DB,
        'pg_restore',
        '--data-only',
        '--no-owner',
        '-f',
        '-',
        ...[...new Set(tables.map((t) => t.split('.')[0]))].flatMap((s) => ['-n', s]),
        ...tables.flatMap((t) => ['-t', t.split('.')[1]]),
      ],
      {
        input: readFileSync(dump),
        stdio: ['pipe', 'pipe', 'inherit'],
        encoding: 'utf8',
        maxBuffer: 1 << 28,
      },
    ).stdout;
    const load = [
      'begin;',
      "set local session_replication_role = 'replica';",
      `truncate ${tables.join(', ')} cascade;`,
      sql.replace(/^SELECT pg_catalog\.set_config\('search_path'.*$/m, ''),
      'commit;',
    ].join('\n');
    run(
      'docker',
      [
        'exec',
        '-i',
        DB,
        'psql',
        '-q',
        '-U',
        'supabase_admin',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
      ],
      {
        input: load,
        stdio: ['pipe', 'ignore', 'inherit'],
        maxBuffer: 1 << 28,
      },
    );
  },
  stop() {
    if (existsSync(workdir)) supabase(['stop', '--no-backup']);
    rmSync(workdir, { recursive: true, force: true });
  },
};

const [name, ...rest] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(
    'usage: node scripts/test-stack.mjs start|reset|pgtap|env|reviewer|restore <dump>|stop',
  );
  process.exit(2);
}
try {
  commands[name](rest);
} catch (e) {
  console.error(`test-stack: ${e.message}`);
  process.exit(1);
}
