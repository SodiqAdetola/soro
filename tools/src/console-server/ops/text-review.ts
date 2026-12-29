// The text review list (spec 002 T043; contracts/local-api.md "Text review"; data-model.md
// `TextReviewEntry`) and corrections in review. The list is `soro review queue --by sentence
// --pass text` for the course, kept to the unit and given in data-model.md's shape: each part's
// role and, for accepted answers and tiles, the translation direction it serves; its language's
// writing direction and screen-reader language (from the language bundle), so target text is shown
// exactly as stored (FR-019) with the right `lang` and direction; and a validation summary.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { checkKindOf } from '@soro/content-schema';
import { loadBundle } from '../../lib/bundle.ts';
import { operation } from '../operation.ts';
import { toAudioReviewEntries } from './audio-review.ts';
import { courseFor } from './common.ts';

type Check = {
  checkId: string;
  verdict: string;
  score: number;
  informational?: boolean;
  kind?: string;
};
type Validation = { score: number; verdict: string; checks: Check[] } | null;

/** One unit of `review queue --by sentence` output. */
type QueueUnit = {
  sentenceId?: string;
  learningItemId?: string;
  unitTexts?: string;
  /** The unit, as the queue gives it (drafted content is in no course file yet). */
  unitId?: string;
  pass: string;
  parts: {
    role: string;
    itemId: string;
    version: number;
    languageCode: string;
    text?: string;
    status: string;
    validation: Validation;
  }[];
};

export type Role =
  'form' | 'meaning' | 'sentence' | 'translation' | 'acceptedAnswer' | 'tile' | 'goal' | 'scenario';
export type Direction = 'targetToBase' | 'baseToTarget';

export type Part = {
  role: Role;
  direction?: Direction;
  itemId: string;
  version: number;
  text: string;
  languageCode: string;
  /** The language's writing direction and screen-reader language (its profile). */
  writingDirection: 'ltr' | 'rtl';
  lang: string;
  status: string;
  validation: Validation;
};

export type TextReviewEntry = {
  /** `unitTexts`: the unit's goal and scenario, from its plan (2026-12-29). */
  kind: 'learningItem' | 'sentence' | 'unitTexts';
  id: string;
  unitId: string;
  languageCode: string;
  parts: Part[];
  validation: { score: number; verdict: string; failedChecks: string[] };
  allPartsInReview: boolean;
};

/** The command's part roles as data-model.md names them. */
const ROLES: Record<string, { role: Role; direction?: Direction }> = {
  goal: { role: 'goal' },
  scenario: { role: 'scenario' },
  form: { role: 'form' },
  meaning: { role: 'meaning' },
  target: { role: 'sentence' },
  acceptedTarget: { role: 'acceptedAnswer', direction: 'baseToTarget' },
  acceptedMeaning: { role: 'acceptedAnswer', direction: 'targetToBase' },
  targetTile: { role: 'tile', direction: 'baseToTarget' },
  baseTile: { role: 'tile', direction: 'targetToBase' },
};

const VERDICT_ORDER = ['approve', 'review'];

function readList(dir: string, file: string): Record<string, unknown>[] {
  const f = path.join(dir, file);
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>[]) : [];
}

export function toTextReviewEntries(
  units: QueueUnit[],
  opts: { courseDir: string; unitId: string; repoRoot: string },
): TextReviewEntry[] {
  const unitOf = new Map<string, string>();
  for (const s of readList(opts.courseDir, 'sentences.json')) {
    unitOf.set(`s:${String(s.sentenceId)}`, String(s.unitId));
  }
  for (const l of readList(opts.courseDir, 'learning-items.json')) {
    unitOf.set(`l:${String(l.learningItemId)}`, String(l.unitId));
  }
  const display = new Map<string, { writingDirection: 'ltr' | 'rtl'; lang: string }>();
  const displayOf = (code: string) => {
    if (!display.has(code)) {
      const b = loadBundle(path.join(opts.repoRoot, 'content'), code);
      const p = b.ok ? b.value.profile : undefined;
      display.set(code, {
        writingDirection: p?.direction === 'rtl' ? 'rtl' : 'ltr',
        lang: p?.screenReaderLang ?? code,
      });
    }
    return display.get(code)!;
  };
  const out: TextReviewEntry[] = [];
  for (const u of units) {
    const key = u.sentenceId ? `s:${u.sentenceId}` : `l:${u.learningItemId}`;
    if ((u.unitId ?? unitOf.get(key)) !== opts.unitId) continue;
    const parts: Part[] = u.parts.map((p) => ({
      // A sentence's meaning is its translation; a learning item's is its meaning.
      ...(u.sentenceId && p.role === 'meaning'
        ? { role: 'translation' as const }
        : (ROLES[p.role] ?? { role: 'tile' as const })),
      itemId: p.itemId,
      version: p.version,
      text: p.text ?? '',
      languageCode: p.languageCode,
      ...displayOf(p.languageCode),
      status: p.status,
      // The reviewer judges the content, so only its quality checks are shown (2026-12-29).
      validation: p.validation && {
        ...p.validation,
        checks: p.validation.checks.filter((c) => checkKindOf(c) === 'quality'),
      },
    }));
    const vs = parts.map((p) => p.validation);
    const failed = new Set<string>();
    for (const v of vs) {
      for (const c of v?.checks ?? []) {
        if (!c.informational && (c.verdict === 'fail' || c.verdict === 'error'))
          failed.add(c.checkId);
      }
    }
    out.push({
      kind: u.sentenceId ? 'sentence' : u.unitTexts ? 'unitTexts' : 'learningItem',
      id: (u.sentenceId ?? u.unitTexts ?? u.learningItemId)!,
      unitId: opts.unitId,
      languageCode:
        parts.find((p) => p.role === 'sentence' || p.role === 'form')?.languageCode ??
        parts[0]?.languageCode ??
        '',
      parts,
      validation: {
        score: vs.length ? Math.min(...vs.map((v) => v?.score ?? 0)) : 0,
        verdict: vs.some((v) => !v)
          ? 'review'
          : (vs
              .map((v) => v!.verdict)
              .sort((a, b) => VERDICT_ORDER.indexOf(b) - VERDICT_ORDER.indexOf(a))[0] ?? 'review'),
        failedChecks: [...failed].sort(),
      },
      allPartsInReview: parts.every((p) => p.status === 'in_review'),
    });
  }
  return out;
}

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

export const textReviewOperations = [
  operation({
    method: 'GET',
    path: '/courses/:courseId/units/:unitId/review',
    gateway: 'R',
    query: z.strictObject({ pass: z.enum(['text', 'audio']) }),
    async handle({ params, query, session, config, run }) {
      const course = courseFor(config, session, params.courseId!);
      if (!course.ok) return course.result;
      if (!id.safeParse(params.unitId).success) {
        return { ok: false, errors: [{ code: 'VALIDATION', path: 'unitId' }], warnings: [] };
      }
      // A language with no text-to-speech provider has no clips to review (T055; T234).
      if (query.pass === 'audio') {
        const b = loadBundle(path.join(config.ctx.repoRoot, 'content'), course.targetLanguage);
        if (b.ok && b.value.tts.provider === 'none') {
          return {
            ok: false,
            errors: [{ code: 'NO_TTS_PROVIDER', message: `${course.targetLanguage} has no audio` }],
            warnings: [],
          };
        }
      }
      const r = await run('review queue', {
        by: 'sentence',
        pass: query.pass,
        course: params.courseId,
      });
      if (!r.ok) return r;
      const opts = { courseDir: course.dir, unitId: params.unitId!, repoRoot: config.ctx.repoRoot };
      return {
        ...r,
        data:
          query.pass === 'text'
            ? toTextReviewEntries(r.data as QueueUnit[], opts)
            : toAudioReviewEntries(r.data as never, opts),
      };
    },
  }),
  operation({
    method: 'POST',
    path: '/corrections',
    saves: 'corrections',
    gateway: 'O',
    body: z.strictObject({ courseId: id, itemId: id, text: z.string().min(1).max(2000) }),
    async handle({ body, session, config, run }) {
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      return run('review correct', { item: body.itemId, text: body.text });
    },
  }),
];
