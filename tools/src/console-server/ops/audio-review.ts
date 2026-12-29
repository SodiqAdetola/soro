// Audio review, pass 2 (spec 002 T052; contracts/local-api.md "Audio review"; data-model.md
// `AudioReviewEntry`, `Take`). The list is `soro review queue --by sentence --pass audio` for the
// course, kept to the unit: each clip beside its approved text, with every take waiting for
// review (voice, take number, trim) and the checks that failed or flagged it. Clips play through
// the bridge's media paths, never a file path. A clip is offered only once all the text of its
// item or sentence is approved (FR-020): the command already holds those back. A word's clip is
// listed once, under its learning item when that is listed too, though the command also gives it
// under each sentence that has the word as a tile: listed twice, the second decision was refused
// as already made (2026-12-29).
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { checkKindOf } from '@soro/content-schema';
import { loadBundle } from '../../lib/bundle.ts';
import { readClip, readMaster } from '../media.ts';
import { operation, type RunCommand } from '../operation.ts';
import { API_PREFIX } from '../server.ts';
import { courseFor } from './common.ts';

type Check = {
  checkId: string;
  verdict: string;
  informational?: boolean;
  kind?: string;
  details?: { message?: string; expected?: string; actual?: string }[];
};
type QueueTake = {
  itemId: string;
  version: number;
  status: string;
  voice: { provider?: string; model?: string; voiceName?: string; voiceKey?: string };
  take?: { index: number; of: number };
  trim?: {
    sourceSeconds: number;
    pauseStartSec: number;
    pauseEndSec: number;
    cutSec: number;
    fadeMs: number;
  };
  validation: { checks: Check[] } | null;
};
type QueueUnit = {
  sentenceId?: string;
  learningItemId?: string;
  parts: {
    role: string;
    itemId: string;
    of?: string;
    text?: string | null;
    languageCode: string;
    takes?: QueueTake[];
  }[];
};

export type Take = {
  itemId: string;
  version: number;
  takeIndex?: number;
  of?: number;
  status: string;
  voiceName: string;
  voiceKey?: string;
  provider: string;
  model: string;
  clipUrl: string;
  masterUrl?: string;
  trim?: QueueTake['trim'];
};

/** A check that did not pass, and what it said. */
export type ClipFlag = { checkId: string; verdict: string; details: string[] };

export type AudioReviewEntry = {
  ownerKind: 'learningItem' | 'sentence';
  ownerId: string;
  text: { itemId: string; text: string; writingDirection: 'ltr' | 'rtl'; lang: string };
  takes: Take[];
  flags: ClipFlag[];
};

const media = (kind: 'clip' | 'master', itemId: string, version: number) =>
  `${API_PREFIX}/media/${kind}/${encodeURIComponent(itemId)}/${version}`;

function unitOf(courseDir: string) {
  const m = new Map<string, string>();
  const read = (f: string) =>
    existsSync(path.join(courseDir, f))
      ? (JSON.parse(readFileSync(path.join(courseDir, f), 'utf8')) as Record<string, unknown>[])
      : [];
  for (const s of read('sentences.json')) m.set(`s:${String(s.sentenceId)}`, String(s.unitId));
  for (const l of read('learning-items.json'))
    m.set(`l:${String(l.learningItemId)}`, String(l.unitId));
  return m;
}

export function toAudioReviewEntries(
  units: QueueUnit[],
  opts: { courseDir: string; unitId: string; repoRoot: string },
): AudioReviewEntry[] {
  const units_ = unitOf(opts.courseDir);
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
  const out = new Map<string, AudioReviewEntry>();
  for (const u of units) {
    const key = u.sentenceId ? `s:${u.sentenceId}` : `l:${u.learningItemId}`;
    if (units_.get(key) !== opts.unitId) continue;
    for (const p of u.parts.filter((x) => x.role === 'clip')) {
      const takes = (p.takes ?? []).map((t): Take => ({
        itemId: t.itemId,
        version: t.version,
        ...(t.take ? { takeIndex: t.take.index, of: t.take.of } : {}),
        status: t.status,
        voiceName: t.voice.voiceName ?? '',
        ...(t.voice.voiceKey ? { voiceKey: t.voice.voiceKey } : {}),
        provider: t.voice.provider ?? '',
        model: t.voice.model ?? '',
        clipUrl: media('clip', t.itemId, t.version),
        ...(t.trim ? { masterUrl: media('master', t.itemId, t.version), trim: t.trim } : {}),
      }));
      if (!takes.length) continue;
      const clip = takes[0]!.itemId;
      if (out.has(clip) && (u.sentenceId || out.get(clip)!.ownerKind === 'learningItem')) continue;
      const flags = new Map<string, ClipFlag>();
      for (const t of p.takes ?? []) {
        for (const c of t.validation?.checks ?? []) {
          if (c.informational || c.verdict === 'pass' || checkKindOf(c) === 'integrity') continue;
          const key = `${c.checkId} ${c.verdict}`;
          const flag = flags.get(key) ?? { checkId: c.checkId, verdict: c.verdict, details: [] };
          for (const d of c.details ?? []) {
            const said = [d.message, d.actual && d.expected ? `${d.actual} (${d.expected})` : '']
              .filter(Boolean)
              .join(': ');
            if (said && !flag.details.includes(said)) flag.details.push(said);
          }
          flags.set(key, flag);
        }
      }
      out.set(clip, {
        ownerKind: u.sentenceId ? 'sentence' : 'learningItem',
        ownerId: (u.sentenceId ?? u.learningItemId)!,
        text: { itemId: p.of ?? p.itemId, text: p.text ?? '', ...displayOf(p.languageCode) },
        takes,
        flags: [...flags.values()].sort((a, b) => a.checkId.localeCompare(b.checkId)),
      });
    }
  }
  return [...out.values()];
}

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
const version = z.coerce.number().int().min(1);
const ANOTHER_TAKE = 'another take chosen';

/** A clip's takes in review, as `soro review queue --pass audio` lists them. */
async function takesInReview(run: RunCommand, language: string, itemId: string) {
  const queue = await run('review queue', { pass: 'audio', language });
  if (!queue.ok) return { ok: false as const, result: queue };
  return {
    ok: true as const,
    versions: (queue.data as { itemId: string; version: number }[])
      .filter((r) => r.itemId === itemId)
      .map((r) => r.version)
      .sort((a, b) => a - b),
  };
}

const notInReview = (itemId: string, message: string) => ({
  ok: false,
  errors: [{ code: 'TAKE_NOT_IN_REVIEW', itemId, message }],
  warnings: [],
});

export const audioReviewOperations = [
  operation({
    method: 'GET',
    path: '/media/clip/:itemId/:version',
    gateway: 'R',
    async handle({ params, session, config }) {
      return readClip(config.roots, session, params.itemId!, Number(params.version));
    },
  }),
  operation({
    method: 'GET',
    path: '/media/master/:itemId/:version',
    gateway: 'R',
    async handle({ params, session, config }) {
      return readMaster(config.roots, session, params.itemId!, Number(params.version));
    },
  }),
  operation({
    method: 'POST',
    path: '/takes/choose',
    saves: 'review decisions',
    gateway: 'R',
    body: z.strictObject({
      courseId: id,
      itemId: id,
      version: version,
      note: z.string().max(2000).optional(),
    }),
    async handle({ body, session, config, run }) {
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      const takes = await takesInReview(run, course.targetLanguage, body.itemId);
      if (!takes.ok) return takes.result;
      const inReview = takes.versions;
      if (!inReview.includes(body.version))
        return notInReview(body.itemId, `version ${body.version} is not in review`);
      const decide = (v: number, approve: boolean) =>
        run('review decide', {
          item: body.itemId,
          version: String(v),
          pass: 'audio',
          ...(approve
            ? { approve: true, ...(body.note ? { note: body.note } : {}) }
            : { 'request-changes': true, note: ANOTHER_TAKE }),
        });
      const chosen = await decide(body.version, true);
      if (!chosen.ok) return chosen;
      const others: { version: number; ok: boolean; errors: unknown[] }[] = [];
      for (const v of inReview.filter((x) => x !== body.version)) {
        const r = await decide(v, false);
        others.push({ version: v, ok: r.ok, errors: r.errors });
      }
      return {
        ok: others.every((o) => o.ok),
        data: { chosen: { itemId: body.itemId, version: body.version }, others },
        errors: others.flatMap((o) => o.errors as never[]),
        warnings: [],
      };
    },
  }),
  // A new take is asked for when none of the takes will do, so every take still in review is sent
  // back with the reason. One left in review would keep the clip from being voiced again.
  operation({
    method: 'POST',
    path: '/takes/request',
    saves: 'review decisions',
    gateway: 'R',
    body: z.strictObject({ courseId: id, itemId: id, note: z.string().trim().min(1).max(2000) }),
    async handle({ body, session, config, run }) {
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      const takes = await takesInReview(run, course.targetLanguage, body.itemId);
      if (!takes.ok) return takes.result;
      if (!takes.versions.length) return notInReview(body.itemId, 'no take is in review');
      const sentBack: { version: number; ok: boolean; errors: unknown[] }[] = [];
      for (const v of takes.versions) {
        const r = await run('review decide', {
          item: body.itemId,
          version: String(v),
          pass: 'audio',
          'request-changes': true,
          note: body.note,
        });
        sentBack.push({ version: v, ok: r.ok, errors: r.errors });
      }
      return {
        ok: sentBack.every((s) => s.ok),
        data: { itemId: body.itemId, sentBack },
        errors: sentBack.flatMap((s) => s.errors as never[]),
        warnings: [],
      };
    },
  }),
];
