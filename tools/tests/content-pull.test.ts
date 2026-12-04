// T258 (TDD): `soro content pull` (contracts/tools-cli.md): brings approved items from the backend
// into a course's items.json. Only approved, non-withdrawn items with a valid approval record are
// written; a course directory inside this public repository (except under content/fixtures/) is
// refused; running it twice changes nothing. The backend is a fake fetch: no network.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import { contentPullCommand } from '../src/commands/content-pull.ts';
import type { FetchFn } from '../src/lib/backend.ts';
import { tempRepo } from './helpers/ai.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const COURSE = 'zz-synthetic-dev';
const backendEnv = {
  SORO_BACKEND_URL: 'https://project.example',
  SORO_BACKEND_PUBLISHABLE_KEY: 'sb_publishable_x',
  SORO_ADMIN_ACCESS_TOKEN: 'admin-token',
};

/** A content_items row as PostgREST returns it, from an item in the course files. */
const row = (i: Json, over: Json = {}) => ({
  item_id: i.itemId,
  version: i.version,
  language_code: i.languageCode,
  kind: i.kind,
  content_type: i.contentType ?? i.kind,
  text: i.text ?? null,
  media_path: i.mediaPath ?? null,
  provenance: i.provenance,
  approval_status: i.approval.status,
  approval: i.approval,
  withdrawn: i.withdrawn,
  ...over,
});

function setup(where: 'fixtures' | 'courses' = 'fixtures') {
  const root = tempRepo();
  const fixtureDir = path.join(root, 'content/fixtures', COURSE);
  let courseDir = fixtureDir;
  if (where === 'courses') {
    courseDir = path.join(root, 'content/courses', COURSE);
    mkdirSync(path.dirname(courseDir), { recursive: true });
    cpSync(fixtureDir, courseDir, { recursive: true });
  }
  const itemsFile = path.join(courseDir, 'items.json');
  const items = () => JSON.parse(readFileSync(itemsFile, 'utf8')) as Json[];
  const original = items();
  const byId = new Map(original.map((i) => [i.itemId, i]));
  let rows: Json[] = [];
  const urls: string[] = [];
  const fetchFn: FetchFn = async (url) => {
    urls.push(url);
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  const out: string[] = [];
  const io: Io = { out: (s) => out.push(s), err: () => {} };
  const ctx = { repoRoot: root, env: backendEnv, homeDir: root };
  const run = (args: string[] = []) =>
    main(['content', 'pull', '--course', COURSE, ...args, '--json'], ctx, io, [
      contentPullCommand(fetchFn),
    ]);
  const result = () =>
    JSON.parse(out.at(-1)!) as { ok: boolean; data?: Json; errors: Json[]; warnings: Json[] };
  return {
    root,
    itemsFile,
    items,
    byId,
    urls,
    run,
    result,
    serve: (r: Json[]) => {
      rows = r;
    },
  };
}

describe('soro content pull (T258)', () => {
  it('writes a newer approved version, with its approval record, and asks only for approved items', async () => {
    const s = setup();
    const wB = s.byId.get('zz.wB')!;
    s.serve([row({ ...wB, version: 2 })]);
    expect(await s.run()).toBe(0);
    expect(s.urls[0]).toContain('/rest/v1/content_items?');
    expect(s.urls[0]).toContain('approval_status=eq.approved');
    expect(s.urls[0]).toContain('withdrawn=is.false');
    const written = s.items().find((i) => i.itemId === 'zz.wB')!;
    expect(written.version).toBe(2);
    expect(written.approval).toEqual(wB.approval);
    expect(s.result().data).toMatchObject({ added: 0, updated: 1, unchanged: 0 });
  });

  it('adds a new approved item', async () => {
    const s = setup();
    const wB = s.byId.get('zz.wB')!;
    s.serve([
      row({
        ...wB,
        itemId: 'zz.wNew',
        approval: { ...wB.approval, validation: { ...wB.approval.validation, itemId: 'zz.wNew' } },
      }),
    ]);
    expect(await s.run()).toBe(0);
    expect(s.items().some((i) => i.itemId === 'zz.wNew')).toBe(true);
    expect(s.result().data).toMatchObject({ added: 1 });
  });

  it('never writes an unapproved, withdrawn or invalidly approved item', async () => {
    const s = setup();
    const before = readFileSync(s.itemsFile, 'utf8');
    const wB = s.byId.get('zz.wB')!;
    s.serve([
      row({ ...wB, version: 3 }, { approval_status: 'in_review' }),
      row({ ...wB, version: 4 }, { withdrawn: true }),
      row({
        ...wB,
        version: 5,
        approval: { ...wB.approval, policy: { ...wB.approval.policy, policyVersion: 99 } },
      }),
    ]);
    expect(await s.run()).toBe(0);
    expect(readFileSync(s.itemsFile, 'utf8')).toBe(before);
    expect(
      s
        .result()
        .warnings.map((w) => w.code)
        .sort(),
    ).toEqual(['APPROVAL_INVALID', 'ITEM_NOT_APPROVED', 'ITEM_WITHDRAWN']);
  });

  it('is idempotent', async () => {
    const s = setup();
    s.serve([row({ ...s.byId.get('zz.wB')!, version: 2 })]);
    await s.run();
    const once = readFileSync(s.itemsFile, 'utf8');
    expect(await s.run()).toBe(0);
    expect(readFileSync(s.itemsFile, 'utf8')).toBe(once);
    expect(s.result().data).toMatchObject({ added: 0, updated: 0, unchanged: 1 });
  });

  it('keeps a newer local version, and items the backend does not list', async () => {
    const s = setup();
    const before = s.items();
    const wB = s.byId.get('zz.wB')!;
    const local = before.map((i) => (i.itemId === 'zz.wB' ? { ...i, version: 7 } : i));
    writeFileSync(s.itemsFile, JSON.stringify(local, null, 2) + '\n');
    s.serve([row({ ...wB, version: 2 })]);
    await s.run();
    expect(s.items().find((i) => i.itemId === 'zz.wB')!.version).toBe(7);
    expect(s.items()).toHaveLength(before.length);
  });

  it('refuses a course directory inside this public repository, outside content/fixtures/', async () => {
    const s = setup('courses');
    s.serve([row({ ...s.byId.get('zz.wB')!, version: 2 })]);
    const code = await main(
      [
        'content',
        'pull',
        '--course',
        COURSE,
        '--courses',
        path.join(s.root, 'content/courses'),
        '--json',
      ],
      { repoRoot: s.root, env: backendEnv, homeDir: s.root },
      { out: () => {}, err: () => {} },
      [contentPullCommand(async () => new Response('[]'))],
    );
    expect(code).toBe(1);
    expect(s.items().find((i) => i.itemId === 'zz.wB')!.version).toBe(1);
  });
});
