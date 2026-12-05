// T133: `soro pack publish` uploads verified packs and outlines and records them, refuses when
// `content verify` fails, and refuses fixtures with `--env prod` (contracts/tools-cli.md).
// The backend is a fake (no network); the SQL side is tested in
// backend/tests/pgtap/pack-publish.test.sql against the local stack.
import { appendFileSync, cpSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { buildPacks } from '../src/commands/pack-build.ts';
import { packPublishCommand } from '../src/commands/pack-publish.ts';
import { devSigningKey } from '../src/lib/signing-key.ts';
import { repoRoot } from './helpers/bundle.ts';
import { addImage, defaultCourse, writeCourse } from './helpers/course.ts';
import { backendEnv, captureIo, fakeBackend, type Call } from './helpers/fake-backend.ts';

const content = path.join(repoRoot, 'content');

async function setup(opts: { course?: 'fixture' | 'temp'; released?: (c: Call) => unknown } = {}) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'soro-publish-'));
  const env = { ...backendEnv, SORO_DEV_KEY_FILE: path.join(tmp, 'dev-key.json') };
  const ctx = { repoRoot, env, homeDir: tmp };
  const signingKey = devSigningKey(ctx, true)!;
  const outDir = path.join(tmp, 'packs');
  let courseDir: string;
  if (opts.course === 'temp') {
    const c = defaultCourse();
    addImage(c, 'yo.pic1');
    courseDir = writeCourse(c);
  } else {
    // A copy, so building never touches the repository's fixture (its pack-versions.json).
    courseDir = path.join(tmp, 'zz-synthetic-dev');
    cpSync(path.join(content, 'fixtures/zz-synthetic-dev'), courseDir, { recursive: true });
  }
  const built = await buildPacks({
    courseDir,
    outDir,
    env: 'dev',
    signingKey,
    contentRoot: content,
    fixturesRoot: path.join(content, 'fixtures'),
    spineFile: path.join(content, 'fixtures/spine/spine.json'),
  });
  expect(built.errors).toEqual([]);
  const b = fakeBackend((c) => {
    if (c.method === 'GET') return { body: opts.released?.(c) ?? [] };
    if (c.url.includes('/rpc/')) return { body: true };
    return { body: { Key: 'ok' } };
  });
  const cap = captureIo();
  const run = (args: string[]) =>
    main(['pack', 'publish', '--packs', outDir, ...args, '--json'], ctx, cap.io, [
      packPublishCommand(b.fetchFn),
    ]);
  return { ...b, ...cap, run, outDir, built };
}

describe('soro pack publish', () => {
  it('uploads every file of every pack and outline, then records each pack and outline', async () => {
    const s = await setup();
    expect(await s.run(['--env', 'dev'])).toBe(0);
    const uploads = s.calls.filter((c) => c.url.includes('/storage/v1/object/packs/'));
    const pack = s.built.packs[0]!;
    const storagePath = `${pack.packId}@${pack.packVersion}`;
    const files = readdirSync(path.join(s.outDir, storagePath), { recursive: true }).filter((f) =>
      String(f).includes('.'),
    );
    expect(
      uploads.filter((u) => u.url.includes(`/packs/${encodeURIComponent(storagePath)}/`)),
    ).toHaveLength(files.length);
    const all = s.calls.filter((c) => c.url.endsWith('/rpc/content_publish_pack'));
    expect(all).toHaveLength(s.built.packs.length);
    // Packs are published in directory order; take this pack's record.
    const rpcs = all.filter(
      (c) => (c.body as { pack: { packId: string } }).pack.packId === pack.packId,
    );
    expect((rpcs[0]!.body as { pack: Record<string, unknown> }).pack).toMatchObject({
      packId: pack.packId,
      packVersion: pack.packVersion,
      courseId: 'zz-synthetic-dev',
      storagePath,
    });
    expect((rpcs[0]!.body as { pack: { manifestSha256: string } }).pack.manifestSha256).toMatch(
      /^[0-9a-f]{64}$/,
    );
    // Each pack is recorded only after its files are uploaded.
    const firstRpc = s.calls.indexOf(rpcs[0]!);
    expect(
      s.calls.slice(0, firstRpc).filter((c) => c.url.includes(encodeURIComponent(storagePath))),
    ).toHaveLength(files.length);
    expect(s.calls.filter((c) => c.url.endsWith('/rpc/content_publish_outline'))[0]!.body).toEqual({
      course_id: 'zz-synthetic-dev',
      course_version: '1.2.0',
    });
    expect(s.last().data.published).toHaveLength(s.built.packs.length);
  });

  it('skips a version already published with the same manifest', async () => {
    const first = await setup();
    await first.run(['--env', 'dev']);
    const rows = first.calls
      .filter((c) => c.url.endsWith('/rpc/content_publish_pack'))
      .map(
        (c) =>
          (c.body as { pack: { packId: string; packVersion: number; manifestSha256: string } })
            .pack,
      );
    const s = await setup({
      released: () =>
        rows.map((r) => ({
          pack_id: r.packId,
          pack_version: r.packVersion,
          manifest_sha256: 'x'.repeat(64),
        })),
    });
    // Same IDs, different manifests (a rebuild with a fresh key): a released version never changes.
    expect(await s.run(['--env', 'dev'])).toBe(1);
    expect(s.last().errors[0].code).toBe('CONFLICT');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('refuses fixtures with --env prod, before anything is uploaded', async () => {
    const s = await setup();
    expect(await s.run(['--env', 'prod', '--content', content])).toBe(1);
    expect(s.last().errors.map((e: { code: string }) => e.code)).toContain('FIXTURE_IN_PROD');
    expect(s.calls).toHaveLength(0);
  });

  it('refuses when content verify fails, before anything is uploaded', async () => {
    const s = await setup({ course: 'temp' });
    const pack = s.built.packs[0]!;
    appendFileSync(path.join(s.outDir, `${pack.packId}@${pack.packVersion}`, 'lesson.json'), ' ');
    expect(await s.run(['--env', 'dev'])).toBe(1);
    expect(s.last().errors[0].code).toBe('VERIFY_FAILED');
    expect(s.calls).toHaveLength(0);
  });

  it('a pack signed with the dev key does not verify for prod', async () => {
    const s = await setup({ course: 'temp' });
    expect(await s.run(['--env', 'prod'])).toBe(1);
    expect(s.last().errors[0].code).toBe('VERIFY_FAILED');
    expect(s.calls).toHaveLength(0);
  });

  it('--dry-run lists what would be published without calling the backend', async () => {
    const s = await setup();
    expect(await s.run(['--env', 'dev', '--dry-run'])).toBe(0);
    expect(s.calls).toHaveLength(0);
    expect(s.last().data.packs).toHaveLength(s.built.packs.length);
  });
});
