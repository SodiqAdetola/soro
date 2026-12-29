// Design approvals (spec 002 T084; US7; contracts/local-api.md "Design approvals"; research D13;
// data-model.md `DesignView`, `Diff`). Owner-only. The views read the spine and the course's plan
// from the private repository: each part (spine section, spine settings, plan section, names list)
// with its hash, approvals, whether it is approved as it stands and, when it was approved before
// but has changed since, what changed: the fields that differ from the version whose hash matches
// the last approval, found in the private repository's git history. The check's issues are the
// commands' own (`spine check`, `plan check`). Approving runs `spine approve` or `plan approve`
// with `--by` the caller's reviewer ID, never sent by the browser.
import { execFile } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { designHash, isSectionApproved, type DesignApproval } from '@soro/content-schema';
import type { Issue } from '../../lib/issues.ts';
import { spineFile } from '../../lib/content-roots.ts';
import { operation, type BridgeConfig } from '../operation.ts';
import { courseFor } from './common.ts';

const run = promisify(execFile);
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

type Part = { approvals?: DesignApproval[] } & Record<string, unknown>;
export type DiffEntry = { path: string; before?: unknown; after?: unknown };

/** The fields that differ between two versions of a part, as JSON paths (approvals ignored). */
export function diffParts(before: unknown, after: unknown, at = ''): DiffEntry[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  const isObj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v);
  if (Array.isArray(before) && Array.isArray(after)) {
    return Array.from({ length: Math.max(before.length, after.length) }, (_, i) =>
      diffParts(before[i], after[i], `${at}[${i}]`),
    ).flat();
  }
  if (isObj(before) && isObj(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((k) => k !== 'approvals')
      .sort()
      .flatMap((k) => diffParts(before[k], after[k], at ? `${at}.${k}` : k));
  }
  return [
    {
      path: at || '$',
      ...(before !== undefined ? { before } : {}),
      ...(after !== undefined ? { after } : {}),
    },
  ];
}

/** Versions of a file in its git repository, newest first (none when it is not in one). */
async function history(given: string): Promise<{ text: string }[]> {
  try {
    // git reports the top level by its real path (on macOS /var is /private/var).
    const file = realpathSync(given);
    const dir = path.dirname(file);
    const top = (
      await run('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { shell: false })
    ).stdout.trim();
    const rel = path.relative(top, file);
    const shas = (
      await run('git', ['-C', top, 'log', '--format=%H', '--', rel], { shell: false })
    ).stdout
      .split('\n')
      .filter(Boolean)
      .slice(0, 200);
    const out: { text: string }[] = [];
    for (const sha of shas) {
      out.push({
        text: (
          await run('git', ['-C', top, 'show', `${sha}:${rel}`], {
            shell: false,
            maxBuffer: 8 << 20,
          })
        ).stdout,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** One part's view: approved as it stands, or what changed since its last approval. */
async function view(
  kind: 'spineSection' | 'spineSettings' | 'planSection' | 'names',
  partId: string,
  part: Part,
  versions: () => Promise<Part[]>,
  spineSection?: object,
) {
  const approvals = part.approvals ?? [];
  const approvedAsItStands = isSectionApproved(part, spineSection);
  let changedSince: DiffEntry[] | undefined;
  const last = approvals.at(-1);
  if (!approvedAsItStands && last) {
    const before = (await versions()).find((v) => designHash(v) === last.contentHash);
    if (before) changedSince = diffParts(before, part);
  }
  const { approvals: _a, ...content } = part;
  return {
    kind,
    id: partId,
    hash: designHash(part),
    approvals,
    approvedAsItStands,
    ...(changedSince ? { changedSince } : {}),
    content,
  };
}

const parseAll = <T>(
  texts: { text: string }[],
  pick: (j: Record<string, unknown>) => T | undefined,
) =>
  texts.flatMap((t) => {
    try {
      const v = pick(JSON.parse(t.text) as Record<string, unknown>);
      return v ? [v] : [];
    } catch {
      return [];
    }
  });

function spinePath(config: BridgeConfig): string | undefined {
  const found = spineFile(
    {},
    {
      ...config.ctx,
      env: {
        ...config.ctx.env,
        ...(config.roots.courses ? { SORO_COURSES_ROOT: config.roots.courses } : {}),
      },
    },
  );
  return found.ok ? found.file : undefined;
}

export const designOperations = [
  operation({
    method: 'GET',
    path: '/design/spine',
    gateway: 'O',
    async handle({ config, run: runCmd }) {
      const checked = await runCmd('spine check', {});
      const file = spinePath(config);
      if (!file) return checked;
      const spine = JSON.parse(readFileSync(file, 'utf8')) as { sections: Part[]; settings: Part };
      const versions = history(file);
      const views = [];
      for (const s of spine.sections) {
        views.push(
          await view('spineSection', String(s.spineSectionId), s, async () =>
            parseAll(await versions, (j) =>
              (j.sections as Part[] | undefined)?.find(
                (x) => x.spineSectionId === s.spineSectionId,
              ),
            ),
          ),
        );
      }
      views.push(
        await view('spineSettings', 'settings', spine.settings, async () =>
          parseAll(await versions, (j) => j.settings as Part | undefined),
        ),
      );
      return {
        ok: checked.ok,
        data: views,
        errors: checked.errors as Issue[],
        warnings: checked.warnings,
      };
    },
  }),
  operation({
    method: 'GET',
    path: '/design/plans/:courseId',
    gateway: 'O',
    async handle({ params, session, config, run: runCmd }) {
      const course = courseFor(config, session, params.courseId!);
      if (!course.ok) return course.result;
      const checked = await runCmd('plan check', { course: params.courseId });
      const file = path.join(course.dir, 'plan.json');
      let plan: { sections: Part[]; personalNames?: Part };
      try {
        plan = JSON.parse(readFileSync(file, 'utf8')) as typeof plan;
      } catch {
        return checked;
      }
      const sFile = spinePath(config);
      const spine = sFile
        ? (JSON.parse(readFileSync(sFile, 'utf8')) as { sections: Part[] })
        : { sections: [] };
      const versions = history(file);
      const views = [];
      for (const s of plan.sections) {
        const ss = spine.sections.find((x) => x.spineSectionId === s.spineSectionId);
        views.push(
          await view(
            'planSection',
            String(s.sectionId),
            s,
            async () =>
              parseAll(await versions, (j) =>
                (j.sections as Part[] | undefined)?.find((x) => x.sectionId === s.sectionId),
              ),
            ss,
          ),
        );
      }
      if (plan.personalNames) {
        views.push(
          await view('names', 'names', plan.personalNames, async () =>
            parseAll(await versions, (j) => j.personalNames as Part | undefined),
          ),
        );
      }
      return {
        ok: checked.ok,
        data: views,
        errors: checked.errors as Issue[],
        warnings: checked.warnings,
      };
    },
  }),
  operation({
    method: 'POST',
    path: '/design/approve',
    saves: 'design approvals',
    gateway: 'O',
    body: z.strictObject({
      kind: z.enum(['spineSection', 'spineSettings', 'planSection', 'names']),
      courseId: id.optional(),
      id: id.optional(),
    }),
    async handle({ body, session, config, run: runCmd }) {
      const by = session.reviewerId;
      if (body.kind === 'spineSection' || body.kind === 'spineSettings') {
        return runCmd(
          'spine approve',
          body.kind === 'spineSettings' ? { settings: true, by } : { section: body.id, by },
        );
      }
      if (!body.courseId)
        return { ok: false, errors: [{ code: 'VALIDATION', path: 'body.courseId' }], warnings: [] };
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      return runCmd(
        'plan approve',
        body.kind === 'names'
          ? { course: body.courseId, names: true, by }
          : { course: body.courseId, section: body.id, by },
      );
    },
  }),
];
