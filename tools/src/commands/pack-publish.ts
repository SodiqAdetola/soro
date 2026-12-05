// `soro pack publish` (T133; contracts/tools-cli.md; contracts/lesson-pack.md "Delivery
// endpoints"). Uploads built packs and course outlines to the private `packs` bucket and records
// them in `packs` and `course_outlines`, with the maintainer's own session.
//
// It refuses to publish unless `content verify` passes for every pack in the directory, and
// refuses fixture or synthetic-language courses with `--env prod`. A pack version already
// published with the same manifest is skipped; a released version never changes (CONFLICT).
// No real course is published to production before the Yoruba profile review (T159).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { isSyntheticLanguageCode } from '@soro/content-schema';
import { get, post, upload, type FetchFn } from '../lib/backend.ts';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot, coursesRoot, findCourseDir, packsOutDir } from '../lib/paths.ts';
import { trustedKeysForEnv, verifyPacks } from './content-verify.ts';

const CONTENT_TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.sig': 'text/plain',
  '.m4a': 'audio/mp4',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

const filesUnder = (dir: string, rel = ''): string[] =>
  readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? filesUnder(dir, path.posix.join(rel, e.name))
      : [path.posix.join(rel, e.name)],
  );

type Manifest = { packId: string; packVersion: number; courseId: string; lessonId: string };

export function packPublishCommand(fetchFn: FetchFn): Command {
  return {
    name: 'pack publish',
    summary: 'Upload verified packs and outlines and record them in `packs` (Storage, RPC).',
    usage: 'soro pack publish [--env dev|prod] [--packs <dir>] [--content <dir>] [--dry-run]',
    options: {
      env: { type: 'string', default: 'prod' },
      packs: { type: 'string' },
      content: { type: 'string' },
      courses: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
    async run(values, ctx): Promise<Outcome> {
      const env = values.env;
      if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
      const root = contentRoot(values, ctx);
      const packsDir =
        typeof values.packs === 'string' ? path.resolve(values.packs) : packsOutDir({}, ctx, env);
      if (!existsSync(packsDir)) return failed('NO_PACKS', packsDir);

      const packDirs = readdirSync(packsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== 'outlines' && !e.name.startsWith('.'))
        .map((e) => e.name)
        .sort();
      const manifests = new Map<string, Manifest>();
      for (const d of packDirs) {
        try {
          manifests.set(
            d,
            JSON.parse(readFileSync(path.join(packsDir, d, 'manifest.json'), 'utf8')),
          );
        } catch {
          return failed('MANIFEST_INVALID', d);
        }
      }

      // Fixtures and synthetic languages are never published to production.
      if (env === 'prod') {
        const errors: Issue[] = [];
        for (const [d, m] of manifests) {
          const courseDir = findCourseDir(root, m.courseId, coursesRoot(values, ctx));
          const config = JSON.parse(
            readFileSync(path.join(packsDir, d, 'course-config.json'), 'utf8'),
          ) as { language?: { profile?: { languageCode?: string } } };
          const lang = config.language?.profile?.languageCode ?? '';
          const inFixtures =
            courseDir !== undefined &&
            path.relative(path.join(root, 'fixtures'), courseDir).split(path.sep)[0] !== '..';
          if (inFixtures || isSyntheticLanguageCode(lang)) {
            errors.push({ code: 'FIXTURE_IN_PROD', packId: m.packId, path: d });
          }
        }
        if (errors.length) return { ok: false, errors, warnings: [] };
      }

      // `content verify` must pass for everything in the directory.
      const { trusted, revoked } = trustedKeysForEnv(root, env, ctx);
      const verified = verifyPacks({
        packsDir,
        contentRoot: root,
        trustedKeys: trusted,
        revokedKeyIds: revoked,
      });
      if (!verified.ok) {
        return {
          ok: false,
          errors: [{ code: 'VERIFY_FAILED', message: 'content verify failed' }, ...verified.errors],
          warnings: verified.warnings,
        };
      }

      const plan = packDirs.map((d) => {
        const dir = path.join(packsDir, d);
        const files = filesUnder(dir);
        const m = manifests.get(d)!;
        return {
          dir,
          files,
          row: {
            packId: m.packId,
            packVersion: m.packVersion,
            courseId: m.courseId,
            lessonId: m.lessonId,
            storagePath: `${m.packId}@${m.packVersion}`,
            bytes: files.reduce((s, f) => s + statSync(path.join(dir, f)).size, 0),
            manifestSha256: createHash('sha256')
              .update(readFileSync(path.join(dir, 'manifest.json')))
              .digest('hex'),
          },
        };
      });
      const outlinesDir = path.join(packsDir, 'outlines');
      const outlines = existsSync(outlinesDir)
        ? readdirSync(outlinesDir, { withFileTypes: true })
            .filter((e) => e.isDirectory() && /^.+@\d+\.\d+\.\d+$/.test(e.name))
            .map((e) => e.name)
            .sort()
        : [];
      if (values['dry-run']) {
        return {
          ok: true,
          data: { packs: plan.map((p) => p.row), outlines, published: [] },
          errors: [],
          warnings: [],
        };
      }

      const existing = await get(
        fetchFn,
        ctx,
        '/rest/v1/packs?select=pack_id,pack_version,manifest_sha256',
      );
      if (!existing.ok) return existing.outcome;
      const released = new Map(
        (existing.data as { pack_id: string; pack_version: number; manifest_sha256: string }[]).map(
          (r) => [`${r.pack_id}@${r.pack_version}`, r.manifest_sha256],
        ),
      );

      const published: string[] = [];
      const skipped: string[] = [];
      for (const p of plan) {
        const before = released.get(p.row.storagePath);
        if (before !== undefined) {
          if (before !== p.row.manifestSha256) {
            return failed('CONFLICT', `${p.row.storagePath} was released with another manifest`);
          }
          skipped.push(p.row.storagePath);
          continue;
        }
        for (const f of p.files) {
          const u = await upload(
            fetchFn,
            ctx,
            'packs',
            `${p.row.storagePath}/${f}`,
            readFileSync(path.join(p.dir, f)),
            CONTENT_TYPES[path.extname(f)] ?? 'application/octet-stream',
          );
          if (!u.ok) return u.outcome;
        }
        const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_publish_pack', { pack: p.row });
        if (!r.ok) return r.outcome;
        published.push(p.row.storagePath);
      }
      for (const o of outlines) {
        const [courseId, courseVersion] = o.split('@') as [string, string];
        for (const f of ['outline.json', 'outline.sig']) {
          const u = await upload(
            fetchFn,
            ctx,
            'packs',
            `outlines/${o}/${f}`,
            readFileSync(path.join(outlinesDir, o, f)),
            CONTENT_TYPES[path.extname(f)]!,
          );
          if (!u.ok) return u.outcome;
        }
        const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_publish_outline', {
          course_id: courseId,
          course_version: courseVersion,
        });
        if (!r.ok) return r.outcome;
      }
      return { ok: true, data: { published, skipped, outlines }, errors: [], warnings: [] };
    },
  };
}
