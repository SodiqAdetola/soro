// Building and publishing a release (spec 002 T092; US9; FR-033, FR-034; research D14;
// contracts/local-api.md "Publish"). Owner-only. The console publishes exactly what the commands
// would, and refuses what they refuse:
//
// POST /releases/build    `course generate --check` (a designed course only: one without plan.json
//                         is hand-made, as `pack build` treats it), `pack build --env prod` into
//                         its own folder outside this repository, then `content verify` on it,
//                         stopping at the first failure. Its release plan lists the packs (and the
//                         version each replaces) and the units refused, with their issues; a
//                         build that fails has no buildId and cannot be published.
// POST /releases/publish  `pack publish --env prod --packs <that folder>`, only with
//                         `confirmed: true` and that build, every time: single use, 30 minutes,
//                         and refused when the course has changed since (BUILD_STALE).
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { Issue } from '../../lib/issues.ts';
import { refuse } from '../auth.ts';
import { operation } from '../operation.ts';
import { courseFor } from './common.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

/** A fingerprint of the course's files: any change since the build makes it stale. */
function fingerprint(dir: string): string {
  const h = createHash('sha256');
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile())
        h.update(`${path.relative(dir, p)}\0${statSync(p).size}\0`).update(readFileSync(p));
    }
  };
  walk(dir);
  return h.digest('hex');
}

const conflict = (code: string, message: string) => {
  const r = refuse(409, code, message);
  return { status: r.status, body: r.outcome };
};

export const releaseOperations = [
  operation({
    method: 'POST',
    path: '/releases/build',
    gateway: 'O',
    body: z.strictObject({ courseId: id }),
    async handle({ body, session, config, run, paid }) {
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      if (existsSync(path.join(course.dir, 'plan.json'))) {
        const generated = await run('course generate', { course: body.courseId, check: true });
        if (!generated.ok) return generated;
      }
      const out = mkdtempSync(path.join(tmpdir(), 'soro-release-'));
      const built = await run('pack build', { course: body.courseId, env: 'prod', out });
      const packs =
        (
          built.data as
            { packs?: { packId: string; packVersion: number; dir: string }[] } | undefined
        )?.packs ?? [];
      if (!built.ok) {
        const byUnit = new Map<string, Issue[]>();
        for (const e of built.errors) {
          const unit = typeof e.unitId === 'string' ? e.unitId : '';
          byUnit.set(unit, [...(byUnit.get(unit) ?? []), e]);
        }
        const refused = [...byUnit]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([unitId, issues]) => ({ unitId, issues }));
        return { ...built, data: { packs: [], refused } };
      }
      const verified = await run('content verify', { env: 'prod', packs: out });
      if (!verified.ok) return { ...verified, data: { packs: [], refused: [] } };
      const versions = existsSync(path.join(course.dir, 'pack-versions.json'))
        ? ((
            JSON.parse(readFileSync(path.join(course.dir, 'pack-versions.json'), 'utf8')) as {
              packs: Record<string, { version: number }>;
            }
          ).packs ?? {})
        : {};
      const plan = packs.map((p) => {
        const dir = path.isAbsolute(p.dir) ? p.dir : path.join(out, path.basename(p.dir));
        const lesson = existsSync(path.join(dir, 'lesson.json'))
          ? (JSON.parse(readFileSync(path.join(dir, 'lesson.json'), 'utf8')) as {
              items?: { kind: string }[];
              exercises?: unknown[];
            })
          : {};
        return {
          packId: p.packId,
          unitId: p.packId.split('.').at(-2) ?? '',
          ...(versions[p.packId] ? { fromVersion: versions[p.packId]!.version } : {}),
          toVersion: p.packVersion,
          items: (lesson.items ?? []).filter((i) => i.kind !== 'audio').length,
          clips: (lesson.items ?? []).filter((i) => i.kind === 'audio').length,
          exercises: (lesson.exercises ?? []).length,
        };
      });
      const stored = paid.builds.put({
        userId: session.userId,
        courseId: body.courseId,
        out,
        fingerprint: fingerprint(course.dir),
      });
      return {
        ok: true,
        data: {
          buildId: stored.buildId,
          expiresAt: new Date(stored.expiresAt).toISOString(),
          packs: plan,
          refused: [],
        },
        errors: [],
        warnings: [...built.warnings, ...verified.warnings],
      };
    },
  }),
  operation({
    method: 'POST',
    path: '/releases/publish',
    saves: 'a release',
    gateway: 'O',
    body: z.strictObject({ buildId: z.string().max(100), confirmed: z.unknown().optional() }),
    async handle({ body, session, config, run, paid }) {
      if (body.confirmed !== true) {
        return conflict('CONFIRMATION_REQUIRED', 'Confirm the release in the dialog, every time.');
      }
      const build = paid.builds.take(body.buildId, session.userId);
      if (!build) return conflict('BUILD_STALE', 'This build is no longer valid. Build again.');
      const course = courseFor(config, session, build.courseId);
      if (!course.ok) return course.result;
      if (fingerprint(course.dir) !== build.fingerprint) {
        return conflict('BUILD_STALE', 'The course has changed since this build. Build again.');
      }
      return run('pack publish', { env: 'prod', packs: build.out });
    },
  }),
];
