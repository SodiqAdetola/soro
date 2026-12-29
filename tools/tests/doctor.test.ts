// `soro doctor` (2026-12-29): each kind of disagreement between the content files, the backend, the
// language bundles and the running console is said in plain words, with a safe fix; a consistent
// project has no fault; and nothing is ever written. The backend is a fake: no network.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { asRun, doctorCommand, type DoctorReport } from '../src/commands/doctor.ts';
import { buildConsoleFixtures, COURSE_ID, LANGUAGE } from './fixtures/console/build.ts';
import { filtersOf, matches } from './fixtures/console/fake-backend.ts';
import { backendEnv, fakeBackend } from './helpers/fake-backend.ts';
import { repoRoot } from './helpers/bundle.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });

/** Every file under `dir` with its content's hash and time, to show nothing was written. */
function snapshot(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && !f.parentPath.includes('.git'))
    .map((f) => path.join(f.parentPath, f.name))
    .sort()
    .map(
      (f) =>
        `${f} ${statSync(f).mtimeMs} ${createHash('sha256').update(readFileSync(f)).digest('hex')}`,
    )
    .join('\n');
}

function setup() {
  const fx = buildConsoleFixtures();
  git(fx.base, 'init', '-q', '-b', 'work');
  git(fx.base, 'config', 'user.email', 'test@example.test');
  git(fx.base, 'config', 'user.name', 'Test');
  const commit = () => {
    git(fx.base, 'add', '-A');
    git(fx.base, 'commit', '-q', '--allow-empty', '-m', 'content');
  };
  commit();
  const tables: Record<string, Json[]> = {
    content_item_faults: [],
    content_review_events: [],
    content_event_annotations: [],
  };
  const state = { policyVersion: undefined as number | undefined, missingTables: false };
  const b = fakeBackend((call) => {
    const url = new URL(call.url);
    const name = url.pathname.split('/').at(-1)!;
    if (name === 'content_policy_state') {
      const code = (call.body as Json).language_code as string;
      const policy = JSON.parse(
        readFileSync(
          path.join(repoRoot, 'content/languages', code, 'approval-policy.json'),
          'utf8',
        ),
      ) as Json;
      return {
        body: Object.entries(policy.contentTypes as Json).map(([content_type, e]) => ({
          content_type,
          declared_version: state.policyVersion ?? policy.version,
          declared_mode: (e as Json).mode,
          effective_mode: (e as Json).mode,
        })),
      };
    }
    if (name === 'content_items') {
      const filters = filtersOf(url.searchParams);
      return { body: fx.rows.filter((r) => matches(r as unknown as Json, filters)) };
    }
    if (tables[name] && !state.missingTables) {
      const code = (
        url.searchParams.get('language_code') ??
        url.searchParams.get('content_items.language_code') ??
        ''
      ).slice(3);
      return { body: tables[name]!.filter((r) => r.language_code === code) };
    }
    return { status: 404, body: { message: 'NOT_FOUND' } };
  });
  let started: Date | undefined;
  const run = async () => {
    const o = await doctorCommand({
      fetch: b.fetchFn,
      now: () => new Date('2026-12-29T12:00:00Z'),
      consoleStarted: () => Promise.resolve(started),
    }).run(
      { courses: fx.courses, drafts: fx.drafts },
      { repoRoot, env: backendEnv, homeDir: '/x' },
    );
    const data = o.data as DoctorReport;
    return { o, data, problem: (code: string) => data.problems.find((p) => p.code === code) };
  };
  const courseDir = path.join(fx.courses, COURSE_ID);
  const file = (f: string) => path.join(courseDir, f);
  const editItems = (change: (items: Json[]) => void) => {
    const items = JSON.parse(readFileSync(file('items.json'), 'utf8')) as Json[];
    change(items);
    writeFileSync(file('items.json'), JSON.stringify(items, null, 2) + '\n');
  };
  return {
    fx,
    run,
    commit,
    calls: b.calls,
    tables,
    state,
    editItems,
    file,
    row: (id: string) => fx.rows.find((r) => r.item_id === id)!,
    consoleSince: (d: Date) => (started = d),
  };
}

describe('soro doctor', () => {
  it('finds no fault in a consistent project, says what it looked at, and writes nothing', async () => {
    const s = setup();
    const before = snapshot(s.fx.base);
    const { o, data } = await s.run();
    expect(data.problems.filter((p) => p.level === 'fault')).toEqual([]);
    expect(o.ok).toBe(true);
    expect(data).toMatchObject({ healthy: true, checked: { courses: 1, console: 'not running' } });
    expect(snapshot(s.fx.base)).toBe(before);
    // Only reads: the one POST is the policy state's read function.
    expect(
      s.calls.filter((c) => c.method !== 'GET' && !c.url.endsWith('/rpc/content_policy_state')),
    ).toEqual([]);
  });

  it('content that is not saved, and a repository on main', async () => {
    const s = setup();
    s.editItems((items) => items.reverse());
    expect((await s.run()).problem('REPO_UNSAVED')).toMatchObject({
      level: 'attention',
      count: 1,
      fix: 'soro content save',
    });
    git(s.fx.base, 'branch', '-m', 'main');
    const { o, problem } = await s.run();
    expect(problem('REPO_ON_MAIN')?.level).toBe('fault');
    expect(problem('REPO_UNSAVED')).not.toHaveProperty('fix');
    expect(o).toMatchObject({ ok: false, errors: [{ code: 'REPO_ON_MAIN' }] });
  });

  it('approval rules missing or old on the server', async () => {
    const s = setup();
    s.state.policyVersion = 0;
    expect((await s.run()).problem('POLICY_NOT_PUBLISHED')).toMatchObject({
      level: 'fault',
      fix: expect.stringMatching(/^soro policy publish --language /) as string,
    });
  });

  it('a database without the last migrations', async () => {
    const s = setup();
    s.state.missingTables = true;
    expect((await s.run()).problem('BACKEND_BEHIND')?.level).toBe('fault');
  });

  it('items held back, and items in review whose own checks show a system fault', async () => {
    const s = setup();
    const checks = [{ checkId: 'schema', verdict: 'fail' }];
    s.tables.content_item_faults!.push({
      language_code: LANGUAGE,
      item_id: 'zz.wE',
      version: 1,
      checks,
    });
    const inReview = s.row('zz.wA');
    inReview.approval = { ...inReview.approval, validation: { checks } } as never;
    const { problem } = await s.run();
    expect(problem('ITEMS_HELD_BACK')).toMatchObject({
      examples: ['zz.wE v1: schema'],
      fix: `soro check --language ${LANGUAGE}`,
    });
    expect(problem('FAULT_NOT_REPORTED')).toMatchObject({
      examples: ['zz.wA v1'],
      fix: `soro check --language ${LANGUAGE} --recheck`,
    });
  });

  it('decisions a fault distorted, until they are annotated; never a real disagreement', async () => {
    const s = setup();
    const event = (id: number, checkId: string) => ({
      id,
      language_code: LANGUAGE,
      item_id: `zz.${id}`,
      validation: { checks: [{ checkId, verdict: 'fail' }] },
    });
    s.tables.content_review_events!.push(event(1, 'schema'), event(2, 'marks'));
    expect((await s.run()).problem('DECISIONS_DISTORTED')).toMatchObject({ examples: ['zz.1'] });
    s.tables.content_event_annotations!.push({ language_code: LANGUAGE, event_id: 1 });
    expect((await s.run()).problem('DECISIONS_DISTORTED')).toBeUndefined();
  });

  it('approved work that is not in the course yet', async () => {
    const s = setup();
    s.editItems((items) => {
      const at = items.findIndex(
        (i) => i.kind === 'text' && s.row(i.itemId as string).approval_status === 'approved',
      );
      items.splice(at, 1);
    });
    const { problem } = await s.run();
    expect(problem('COURSE_BEHIND')).toMatchObject({
      message: 'Approved but not in the course yet: 1 text, 1 text to link to its clip.',
      fix: `soro content pull --course ${COURSE_ID}`,
    });
    expect(problem('COURSE_LINK_BROKEN')?.level).toBe('fault');
  });

  it('a clip whose file is gone, and one recorded differently in the database', async () => {
    const s = setup();
    rmSync(path.join(s.fx.drafts, COURSE_ID, 'media/zz.aG.v2.wav'));
    s.fx.rows.find((r) => r.item_id === 'zz.aG' && r.version === 4)!.sha256 = 'f'.repeat(64);
    const { problem } = await s.run();
    expect(problem('CLIP_FILE_WRONG')).toMatchObject({ examples: ['e2e-takes.json: zz.aG'] });
    expect(problem('CLIP_RECORD_DIFFERS')).toMatchObject({ count: 1 });
  });

  it('a saved run that never reached the database, with the free command that sends it', async () => {
    const s = setup();
    s.fx.rows.splice(
      0,
      s.fx.rows.length,
      ...s.fx.rows.filter((r) => !(r.item_id === 'zz.aG' && r.version > 1)),
    );
    expect((await s.run()).problem('RUN_NOT_SUBMITTED')).toMatchObject({
      count: 3,
      fix: `soro draft submit --course ${COURSE_ID} --run e2e-takes`,
    });
  });

  it('files that cannot be read, and records in the wrong shape', async () => {
    const s = setup();
    s.editItems((items) => delete items[0]!.languageCode);
    expect((await s.run()).problem('RECORD_INVALID')?.count).toBe(1);
    writeFileSync(s.file('items.json'), '{');
    expect((await s.run()).problem('FILE_UNREADABLE')).toMatchObject({ examples: ['items.json'] });
  });

  it('a database behind the code is one problem, however many languages there are', async () => {
    const s = setup();
    delete s.tables.content_item_faults;
    const { data } = await s.run();
    expect(data.problems.filter((p) => p.code === 'BACKEND_BEHIND')).toHaveLength(1);
  });

  it('a fix that needs a session is given as it runs on a local backend', () => {
    const local = { env: { SORO_BACKEND_URL: 'http://127.0.0.1:54321' } };
    expect(asRun('soro content pull --course c', local)).toBe(
      'node scripts/local-admin.mjs --email <your email> content pull --course c',
    );
    expect(asRun('soro content save', local)).toBe('soro content save');
    expect(
      asRun('soro content pull --course c', { env: { SORO_BACKEND_URL: 'https://x.example' } }),
    ).toBe('soro content pull --course c');
  });

  it('a console older than the code', async () => {
    const s = setup();
    s.consoleSince(new Date(0));
    expect((await s.run()).problem('CONSOLE_OUTDATED')?.level).toBe('attention');
    s.consoleSince(new Date('2100-01-01T00:00:00Z'));
    expect((await s.run()).problem('CONSOLE_OUTDATED')).toBeUndefined();
  });
});
