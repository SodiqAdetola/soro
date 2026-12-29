// Problem reports (spec 002 T080; US6; contracts/local-api.md "Problem reports"; FR-027, FR-028,
// FR-028a). The groups are `soro review reports list` in the caller's languages, with, when the
// course is on disk, the exercise's prompt, expected answer, source and direction, and an accepted
// answer from these reports still awaiting review (`pendingAnswer`). Nothing identifying a learner
// is ever shown: the reports carry none.
//
// POST /reports/resolve        dismiss (noAction, with a note)            review-only
// POST /reports/accept-answer  `soro review reports accept-answer`        owner-only
// POST /content/correct        `soro content correct`, then resolve       owner-only
// POST /content/withdraw       `soro content withdraw`, then resolve      owner-only
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Outcome } from '../../lib/command.ts';
import { operation, type BridgeConfig, type RunCommand } from '../operation.ts';
import { courseFor } from './common.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
const uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

type Group = {
  exerciseId: string;
  languageCode: string;
  courseId: string;
  lessonId: string;
  reportIds: string[];
  [k: string]: unknown;
};

const readList = (dir: string, f: string): Record<string, unknown>[] =>
  existsSync(path.join(dir, f))
    ? (JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Record<string, unknown>[])
    : [];

/** The exercise as the learner met it, from the course on disk (when it is there). */
function exerciseOf(config: BridgeConfig, g: Group) {
  const dir = config.roots.courses ? path.join(config.roots.courses, g.courseId) : undefined;
  if (
    !dir ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(g.courseId) ||
    !existsSync(path.join(dir, 'exercises.json'))
  ) {
    return undefined;
  }
  const e = readList(dir, 'exercises.json').find((x) => x.exerciseId === g.exerciseId);
  if (!e) return undefined;
  const items = new Map(readList(dir, 'items.json').map((i) => [String(i.itemId), i]));
  const text = (itemId: unknown) => {
    const t = items.get(String(itemId))?.text;
    return typeof t === 'string' ? t : '';
  };
  return {
    type: e.type,
    direction: e.direction,
    prompt: ((e.promptItemIds as string[] | undefined) ?? []).map(text),
    expected: ((e.accepted as { text?: string }[] | undefined) ?? []).map((a) => a.text ?? ''),
  };
}

/** An accepted answer from these reports that is awaiting review, from the drafts run records. */
async function pendingAnswer(config: BridgeConfig, run: RunCommand, g: Group) {
  const dir = config.roots.drafts ? path.join(config.roots.drafts, g.courseId) : undefined;
  if (!dir || !existsSync(dir)) return undefined;
  for (const f of readdirSync(dir).filter((x) => x.startsWith('accept-') && x.endsWith('.json'))) {
    const rec = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as {
      items?: {
        itemId: string;
        version: number;
        languageCode: string;
        provenance?: { problemReport?: { reportIds?: string[] } };
      }[];
    };
    const item = rec.items?.find((i) =>
      i.provenance?.problemReport?.reportIds?.some((r) => g.reportIds.includes(r)),
    );
    if (!item) continue;
    const q = await run('review queue', { language: item.languageCode });
    const row = q.ok
      ? (q.data as { itemId: string; version: number; status: string }[]).find(
          (r) => r.itemId === item.itemId,
        )
      : undefined;
    return {
      itemId: item.itemId,
      version: row?.version ?? item.version,
      status: row?.status ?? 'decided',
    };
  }
  return undefined;
}

const resolveAfter = async (
  run: RunCommand,
  done: Outcome,
  b: { exerciseId?: string | undefined; reportIds?: string[] | undefined },
  resolution: 'corrected' | 'withdrawn',
  note: string,
): Promise<Outcome> => {
  if (!done.ok || !b.exerciseId || !b.reportIds?.length) return done;
  const r = await run('review reports resolve', {
    exercise: b.exerciseId,
    reports: b.reportIds.join(','),
    resolution,
    note,
  });
  return r.ok ? { ...done, data: { ...(done.data as object), resolved: r.data } } : r;
};

export const reportOperations = [
  operation({
    method: 'GET',
    path: '/reports',
    gateway: 'R',
    query: z.strictObject({
      languageCode: z.string().max(40).optional(),
      status: z.enum(['open', 'resolved']).optional(),
    }),
    async handle({ query, session, config, run }) {
      const r = await run('review reports list', {
        ...(query.languageCode ? { language: query.languageCode } : {}),
        status: query.status ?? 'open',
      });
      if (!r.ok) return r;
      const groups = ((r.data as Group[] | null) ?? []).filter((g) =>
        session.languages.includes(g.languageCode),
      );
      const out = [];
      for (const g of groups) {
        const exercise = exerciseOf(config, g);
        const pending = await pendingAnswer(config, run, g);
        out.push({
          ...g,
          ...(exercise ? { exercise } : {}),
          ...(pending ? { pendingAnswer: pending } : {}),
        });
      }
      return { ...r, data: out };
    },
  }),
  operation({
    method: 'POST',
    path: '/reports/resolve',
    gateway: 'R',
    body: z.strictObject({
      exerciseId: id,
      reportIds: z.array(uuid).min(1).max(500),
      resolution: z.literal('noAction'),
      note: z.string().trim().min(1).max(2000),
    }),
    handle: ({ body, run }) =>
      run('review reports resolve', {
        exercise: body.exerciseId,
        reports: body.reportIds.join(','),
        resolution: 'noAction',
        note: body.note,
      }),
  }),
  operation({
    method: 'POST',
    path: '/reports/accept-answer',
    saves: 'accepted answers',
    gateway: 'O',
    body: z.strictObject({
      courseId: id,
      exerciseId: id,
      reportIds: z.array(uuid).min(1).max(500),
      answer: z.string().min(1).max(2000),
    }),
    async handle({ body, session, config, run }) {
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      return run('review reports accept-answer', {
        course: body.courseId,
        exercise: body.exerciseId,
        answer: body.answer,
        reports: body.reportIds.join(','),
      });
    },
  }),
  operation({
    method: 'POST',
    path: '/content/correct',
    saves: 'corrections',
    gateway: 'O',
    body: z.strictObject({
      itemId: id,
      text: z.string().min(1).max(2000),
      reason: z.string().trim().min(1).max(2000),
      exerciseId: id.optional(),
      reportIds: z.array(uuid).max(500).optional(),
    }),
    async handle({ body, session, run }) {
      const done = await run('content correct', {
        item: body.itemId,
        text: body.text,
        author: session.reviewerId,
        reason: body.reason,
      });
      return resolveAfter(run, done, body, 'corrected', body.reason);
    },
  }),
  operation({
    method: 'POST',
    path: '/content/withdraw',
    saves: 'withdrawals',
    gateway: 'O',
    body: z.strictObject({
      itemId: id,
      reason: z.string().trim().min(1).max(2000),
      exerciseId: id.optional(),
      reportIds: z.array(uuid).max(500).optional(),
    }),
    async handle({ body, run }) {
      const done = await run('content withdraw', { item: body.itemId, reason: body.reason });
      return resolveAfter(run, done, body, 'withdrawn', body.reason);
    },
  }),
];
