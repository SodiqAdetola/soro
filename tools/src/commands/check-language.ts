// `soro check language --course <id> --unit <id>` (added 2026-12-29; research D18): a model's
// opinion on a unit's target-language texts (marks, spelling, naturalness, levels of respect,
// meaning), recorded in Shadow Mode beside the reviewer's decisions (`content_record_shadow`).
//
// It changes nothing: no status, no check the reviewer sees, no approval. The agreement report
// measures it against the human decisions, and only that record can later make it a check that
// counts. It is run only when asked for: no other command and no console step calls it.
//
// What it judges: the unit's words, phrases and sentences that wait for review or are approved,
// and the earlier versions and drafts a reviewer has already decided, because the ones sent back
// are what show whether it misses mistakes. A version it has judged with the same prompt and model
// is not sent again, so an interrupted run goes on where it stopped. The prompt never says what a
// reviewer decided, nor which texts have been decided.
//
// A suspect text is recorded as `fail`, not `flag`: the report counts a flag as one the policy
// would approve.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AI_OUTPUT_SCHEMAS,
  properNamesOf,
  type LearningItem,
  type Sentence,
} from '@soro/content-schema';
import { renderPrompt, type TextGenerator } from '@soro/ai';
import {
  answersDir,
  fsPromptStore,
  latestPromptVersion,
  toolsAi,
  type TextProviders,
} from '../lib/ai.ts';
import { estimateCalls, routeFor } from '../lib/ai-estimate.ts';
import { getAll, post, type FetchFn } from '../lib/backend.ts';
import { bundleInvalid, loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import { currentDraftRecords, readDraftRuns } from '../lib/draft-records.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot, coursesRoot, draftsRoot, findCourseDir } from '../lib/paths.ts';
import { describeConversation, describeProfile, envProviders, languageName } from './draft.ts';

export const LANGUAGE_CHECK_TASK = 'check.toneDiacritics';
export const LANGUAGE_CHECK_ID = 'toneDiacritics';
/** Texts judged in one call. */
export const LANGUAGE_CHECK_BATCH = 10;

export type LanguageCheckDeps = {
  fetchFn: FetchFn;
  providers: (ctx: Context) => TextProviders;
  now: () => Date;
};
export const defaultLanguageCheckDeps = (): LanguageCheckDeps => ({
  fetchFn: (u, i) => fetch(u, i),
  providers: envProviders,
  now: () => new Date(),
});

type Row = {
  item_id: string;
  version: number;
  language_code: string;
  text: string | null;
  approval_status: string;
  withdrawn: boolean;
};
type Entry = { itemId: string; version: number; text: string; meaning: string };

const WAITING = new Set(['auto_checked', 'in_review', 'approved']);
const DECIDED = new Set(['approved', 'changes_requested']);

const readList = <T>(file: string): T[] =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T[]) : [];

/** Each target-language text of the records, with its meaning's item. */
const pairs = (items: readonly LearningItem[], sentences: readonly Sentence[]) => [
  ...items.flatMap((li) => li.formItemIds.map((id) => [id, li.meaningItemId] as const)),
  ...sentences.flatMap((s) =>
    [s.targetItemId, ...(s.acceptedTargetItemIds ?? [])].map(
      (id) => [id, s.meaningItemId] as const,
    ),
  ),
];

const inChunks = async (
  ids: readonly string[],
  read: (list: string) => ReturnType<typeof getAll>,
): ReturnType<typeof getAll> => {
  const data: unknown[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await read(
      ids
        .slice(i, i + 100)
        .map(encodeURIComponent)
        .join(','),
    );
    if (!r.ok) return r;
    data.push(...r.data);
  }
  return { ok: true, data };
};

export function checkLanguageCommand(
  deps: LanguageCheckDeps = defaultLanguageCheckDeps(),
): Command {
  return {
    name: 'check language',
    summary:
      'Ask a model to judge a unit’s texts and record its verdicts in Shadow Mode, beside the reviewer’s decisions. Approves nothing. Paid: see --estimate first.',
    usage:
      'soro check language --course <id> --unit <id> [--items <id,id>] [--estimate] [--courses <dir>] [--drafts <dir>] [--content <dir>] [--env <env>]',
    options: {
      course: { type: 'string' },
      unit: { type: 'string' },
      items: { type: 'string' },
      estimate: { type: 'boolean' },
      courses: { type: 'string' },
      drafts: { type: 'string' },
      content: { type: 'string' },
      env: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
      if (typeof values.unit !== 'string') throw new UsageError('--unit is required');
      const unitId = values.unit;
      const env = typeof values.env === 'string' ? values.env : 'dev';
      const only = typeof values.items === 'string' ? new Set(values.items.split(',')) : undefined;
      const root = contentRoot(values, ctx);
      const courseDir = findCourseDir(root, values.course, coursesRoot(values, ctx));
      if (!courseDir) return failed('COURSE_NOT_FOUND', values.course);
      const drafts = draftsRoot(values, ctx);
      if (!drafts.ok) return failed(drafts.code, drafts.message);
      const course = JSON.parse(readFileSync(path.join(courseDir, 'course.json'), 'utf8')) as {
        targetLanguage: string;
        baseLanguage: string;
      };
      const target = loadBundle(root, course.targetLanguage, { requireProfile: true });
      if (!target.ok) return bundleInvalid(target);
      const profile = target.value.profile!;

      // The unit's texts: the course's own and its current drafts, then every draft ever made.
      const runs = readDraftRuns(path.join(drafts.dir, values.course));
      const now_ = currentDraftRecords(runs);
      const ofUnit = <T extends { unitId: string }>(xs: Iterable<T>) =>
        [...xs].filter((x) => x.unitId === unitId);
      const current = new Map(
        pairs(
          ofUnit([
            ...readList<LearningItem>(path.join(courseDir, 'learning-items.json')),
            ...[...now_.learningItems.values()].map((d) => d.record),
          ]),
          ofUnit([
            ...readList<Sentence>(path.join(courseDir, 'sentences.json')),
            ...[...now_.sentences.values()].map((d) => d.record),
          ]),
        ),
      );
      const every = new Map([
        ...pairs(
          ofUnit(runs.flatMap((r) => r.learningItems)),
          ofUnit(runs.flatMap((r) => r.sentences)),
        ),
        ...current,
      ]);
      if (!every.size) return failed('UNIT_HAS_NO_TEXTS', unitId);

      const read = await inChunks([...new Set([...every].flat())], (list) =>
        getAll(
          deps.fetchFn,
          ctx,
          `/rest/v1/content_items?select=item_id,version,language_code,text,approval_status,withdrawn&item_id=in.(${list})&order=item_id,version`,
        ),
      );
      if (!read.ok) return read.outcome;
      const rows = read.data as Row[];
      const latest = new Map(rows.map((r) => [r.item_id, r]));

      const version = latestPromptVersion(ctx, LANGUAGE_CHECK_TASK);
      if (!version) return failed('PROMPT_NOT_FOUND', LANGUAGE_CHECK_TASK);
      const promptRef = { id: LANGUAGE_CHECK_TASK, version };
      const routed = routeFor(ctx, root, LANGUAGE_CHECK_TASK, course.targetLanguage);
      if (!routed.ok) return routed.outcome;
      const adapter = `${routed.route.provider}/${routed.route.model}`;
      const seen = await inChunks([...every.keys()], (list) =>
        getAll(
          deps.fetchFn,
          ctx,
          `/rest/v1/content_shadow_checks?select=id,item_id,version,result&check_id=eq.${LANGUAGE_CHECK_ID}&item_id=in.(${list})&order=id`,
        ),
      );
      if (!seen.ok) return seen.outcome;
      const judged = new Set(
        (
          seen.data as {
            item_id: string;
            version: number;
            result: { adapter?: string; adapterVersion?: string };
          }[]
        )
          .filter((s) => s.result.adapter === adapter && s.result.adapterVersion === version)
          .map((s) => `${s.item_id}@${s.version}`),
      );

      let already = 0;
      const entries: Entry[] = [];
      for (const r of rows) {
        const meaningId = every.get(r.item_id);
        if (meaningId === undefined || r.language_code !== course.targetLanguage) continue;
        if (!r.text || r.withdrawn || (only && !only.has(r.item_id))) continue;
        const isCurrent = current.has(r.item_id) && latest.get(r.item_id) === r;
        if (!(isCurrent && WAITING.has(r.approval_status)) && !DECIDED.has(r.approval_status)) {
          continue;
        }
        if (judged.has(`${r.item_id}@${r.version}`)) {
          already++;
          continue;
        }
        const meaning = latest.get(meaningId)?.text;
        if (!meaning) continue;
        entries.push({ itemId: r.item_id, version: r.version, text: r.text, meaning });
      }

      const batches: Entry[][] = [];
      for (let i = 0; i < entries.length; i += LANGUAGE_CHECK_BATCH) {
        batches.push(entries.slice(i, i + LANGUAGE_CHECK_BATCH));
      }
      const names = properNamesOf(profile).map((n) => n.display);
      const inputOf = (batch: Entry[]) => ({
        languageName: languageName(course.targetLanguage, course.baseLanguage),
        baseLanguageName: languageName(course.baseLanguage, course.baseLanguage),
        baseline: profile.reviewBaseline,
        profileRules: describeProfile(profile),
        conversation: describeConversation(profile),
        personalNames: names.length ? names : '(none)',
        entries: batch.map((e, i) => ({ n: i + 1, text: e.text, meaning: e.meaning })),
      });
      let prompts: string[];
      try {
        const { body } = fsPromptStore(ctx).load(promptRef.id, promptRef.version);
        prompts = batches.map((b) => renderPrompt(body, inputOf(b)));
      } catch (e) {
        return failed('PROMPT_NOT_FOUND', (e as Error).message);
      }
      const summary = { unitId, texts: entries.length, alreadyJudged: already };
      if (values.estimate === true) {
        return {
          ok: true,
          data: {
            operation: LANGUAGE_CHECK_TASK,
            ...summary,
            ...estimateCalls({
              ctx,
              route: routed.route,
              task: LANGUAGE_CHECK_TASK,
              env,
              now: deps.now(),
              prompts,
            }),
          },
          errors: [],
          warnings: [],
        };
      }

      const verdicts: { itemId: string; version: number; verdict: string; problems: unknown[] }[] =
        [];
      const warnings: Issue[] = [];
      let costUsd = 0;
      const outcome = (errors: Issue[]): Outcome => ({
        ok: errors.length === 0,
        data: {
          ...summary,
          recorded: verdicts.length,
          suspect: verdicts.filter((v) => v.verdict === 'suspect').length,
          costUsd: Math.round(costUsd * 1e6) / 1e6,
        },
        errors,
        warnings,
      });
      if (!entries.length) return outcome([]);

      let ai: TextGenerator;
      try {
        ai = toolsAi({
          ctx,
          contentRoot: root,
          env,
          providers: deps.providers(ctx),
          now: deps.now,
          languageCode: course.targetLanguage,
        });
      } catch (e) {
        return failed('ROUTING_INVALID', (e as Error).message);
      }
      for (const batch of batches) {
        const schema = AI_OUTPUT_SCHEMAS.checkToneDiacriticsOutputV2;
        const r = await ai.generate({
          task: LANGUAGE_CHECK_TASK,
          promptRef,
          input: inputOf(batch),
          schema,
          languageCode: course.targetLanguage,
        });
        costUsd += r.provenance?.costUsd ?? 0;
        const value = r.ok ? r.value : (r.partial as ReturnType<typeof schema.parse> | undefined);
        // Each text by its number, once; one the answer left out stays unjudged.
        const byN = new Map((value?.items ?? []).map((i) => [i.n, i]));
        for (const [i, e] of batch.entries()) {
          const v = byN.get(i + 1);
          if (!v || !r.provenance) {
            if (value) warnings.push({ code: 'NOT_JUDGED', itemId: e.itemId });
            continue;
          }
          const saved = await post(deps.fetchFn, ctx, '/rest/v1/rpc/content_record_shadow', {
            item_id: e.itemId,
            version: e.version,
            result: {
              checkId: LANGUAGE_CHECK_ID,
              kind: 'quality',
              adapter,
              adapterVersion: version,
              verdict: v.verdict === 'ok' ? 'pass' : 'fail',
              score: v.verdict === 'ok' ? 1 : 0,
              details: v.problems.map((p) => ({
                message: `${p.aspect}: ${p.reason}`,
                ...(p.suggestion ? { expected: p.suggestion.normalize('NFC') } : {}),
                ...(p.word ? { actual: p.word.normalize('NFC') } : {}),
              })),
            },
            provenance: {
              provider: r.provenance.provider,
              model: r.provenance.model,
              promptId: promptRef.id,
              promptVersion: promptRef.version,
              requestId: r.provenance.requestId,
              createdAt: deps.now().toISOString(),
            },
          });
          if (!saved.ok) return { ...outcome([]), ok: false, errors: saved.outcome.errors };
          verdicts.push({
            itemId: e.itemId,
            version: e.version,
            verdict: v.verdict,
            problems: v.problems,
          });
        }
        if (!r.ok) {
          return outcome([
            {
              code: r.error,
              message: `stopped after ${verdicts.length} of ${entries.length} texts; what was judged is recorded and is not sent again. Every answer is kept in ${answersDir(ctx)}`,
            },
          ]);
        }
      }
      return outcome([]);
    },
  };
}
