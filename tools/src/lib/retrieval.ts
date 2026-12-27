// Retrieval for drafting (T180; research A19; FR-068). `soro draft --task draft.sentence` may give
// the model example sentences from a corpus, as unchecked style context. They help drafts; they
// never make one correct: correctness comes from review under the approval policy.
//
// Only a resource the licence audit cleared for `draftingContext`, with commercial use allowed and
// no share-alike duty, is ever read. content-schema already refuses `draftingContext` on anything
// else; this checks again, so a bundle edited by hand cannot slip one through.
//
// Corpora are private data, like drafts: `--corpora <dir>`, else `SORO_CORPORA_ROOT`, else
// `../corpora/` beside the courses root. A resource's examples are in
// `<corpora>/<languageCode>/<resourceId>.json`: `{ "examples": [{ "exampleId", "text" }] }`.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { LanguageProfile, Resource } from '@soro/content-schema';
import { tokenize } from '@soro/engine';
import type { Context, Values } from './command.ts';
import type { Issue } from './issues.ts';
import { coursesRoot } from './paths.ts';

/** At most this many examples go into one prompt. */
export const RETRIEVED_EXAMPLES_MAX = 5;

export type CorpusExample = { exampleId: string; text: string };

/** The resources drafting may read: cleared for `draftingContext`, commercial use allowed, no
 * share-alike. */
export function draftingResources(resources: readonly Resource[]): Resource[] {
  return resources.filter(
    (r) =>
      r.audit.status === 'cleared' &&
      r.allowedUses.includes('draftingContext') &&
      r.licence.commercialUse === 'yes' &&
      r.licence.shareAlike === 'no',
  );
}

export function corporaRoot(values: Values, ctx: Context): string | undefined {
  if (typeof values.corpora === 'string') return path.resolve(values.corpora);
  if (ctx.env.SORO_CORPORA_ROOT) return path.resolve(ctx.env.SORO_CORPORA_ROOT);
  const courses = coursesRoot(values, ctx);
  return courses ? path.resolve(courses, '..', 'corpora') : undefined;
}

const comparable = (s: string) => s.normalize('NFC').toLowerCase().replace(/\p{P}/gu, '').trim();
const words = (text: string, profile: LanguageProfile) =>
  tokenize(text, profile)
    .map((t) => comparable(t.text))
    .filter(Boolean);
const contains = (hay: readonly string[], needle: readonly string[]) =>
  needle.length > 0 && hay.some((_, i) => needle.every((w, k) => hay[i + k] === w));

/**
 * The examples that use the most of the given forms (each learning item counted once), best
 * first, ties by example ID; an example that uses none is never chosen. Examples are read from
 * the cleared resources only. Returns their IDs prefixed with the resource ID.
 */
export function retrieveExamples(opts: {
  resources: readonly Resource[];
  languageCode: string;
  corpora: string | undefined;
  /** Each offered learning item's form texts. */
  items: readonly { learningItemId: string; forms: readonly string[] }[];
  profile: LanguageProfile;
  max?: number;
}): { examples: CorpusExample[]; warnings: Issue[] } {
  const warnings: Issue[] = [];
  const pool: CorpusExample[] = [];
  for (const r of draftingResources(opts.resources)) {
    const file = opts.corpora
      ? path.join(opts.corpora, opts.languageCode, `${r.id}.json`)
      : undefined;
    if (!file || !existsSync(file)) {
      warnings.push({
        code: 'CORPUS_NOT_FOUND',
        message: `${r.id}: no examples at ${file ?? '(no corpora directory)'}`,
      });
      continue;
    }
    let examples: unknown;
    try {
      examples = (JSON.parse(readFileSync(file, 'utf8')) as { examples?: unknown }).examples;
    } catch {
      examples = undefined;
    }
    if (!Array.isArray(examples)) {
      warnings.push({ code: 'CORPUS_INVALID', path: file });
      continue;
    }
    for (const e of examples as { exampleId?: unknown; text?: unknown }[]) {
      if (typeof e?.exampleId === 'string' && typeof e.text === 'string' && e.text.trim()) {
        pool.push({ exampleId: `${r.id}:${e.exampleId}`, text: e.text.normalize('NFC') });
      }
    }
  }
  const forms = opts.items.map((i) => ({
    id: i.learningItemId,
    forms: i.forms.map((f) => words(f, opts.profile)),
  }));
  const scored = pool
    .map((e) => {
      const w = words(e.text, opts.profile);
      return { e, score: forms.filter((f) => f.forms.some((x) => contains(w, x))).length };
    })
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.e.exampleId < b.e.exampleId ? -1 : a.e.exampleId > b.e.exampleId ? 1 : 0),
    );
  return {
    examples: scored.slice(0, opts.max ?? RETRIEVED_EXAMPLES_MAX).map((x) => x.e),
    warnings,
  };
}
