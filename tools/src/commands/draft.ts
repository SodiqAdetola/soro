// `soro draft` (T129; contracts/tools-cli.md): AI-drafts content items through `ai/`, validates
// them against content-schema, writes them to the private drafts directory (T290) with provenance (data-model.md
// `ContentItem.provenance`), then submits them for review with `content_submit_drafts`.
//
//   soro draft --course <id> --unit <id> --task draft.sentence [--count 5]
//   soro draft --course <id> --exercise <id> --task draft.distractors|draft.alternatives
//
// Drafts are never approved here: they enter the state machine as `drafted`, and `soro check`
// and review take them from there (Principle IV). The prompt version must be locked
// (ai/prompts/README.md); the task must be routed to a provider for the language, or drafting
// fails closed.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  AI_OUTPUT_SCHEMAS,
  contentItemSchema,
  type ContentItem,
  type LanguageProfile,
} from '@soro/content-schema';
import { createFixtureTextProvider, type TextGenerator, type TextRecording } from '@soro/ai';
import { latestPromptVersion, toolsAi, type TextProviders } from '../lib/ai.ts';
import { post, type FetchFn } from '../lib/backend.ts';
import { loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import { contentRoot, coursesRoot, draftsRoot, findCourseDir } from '../lib/paths.ts';

export const DRAFT_TASKS = ['draft.sentence', 'draft.distractors', 'draft.alternatives'] as const;
type DraftTask = (typeof DRAFT_TASKS)[number];

/** The shape of one draft run file in `<drafts>/<courseId>/<runId>.json`. */
export type DraftRun = {
  runId: string;
  courseId: string;
  task: DraftTask;
  unitId?: string;
  exerciseId?: string;
  promptRef: { id: string; version: string };
  createdAt: string;
  items: ContentItem[];
  /** How the items relate: a sentence and its meaning, or a distractor and why it is wrong. */
  links: { itemId: string; meaningItemId?: string; note?: string }[];
};

export type DraftDeps = {
  fetchFn: FetchFn;
  /** Text provider adapters (live adapters arrive with R-12, T134). */
  providers: (ctx: Context) => TextProviders;
  now: () => Date;
  newRunId: (now: Date) => string;
  /** For tests: a generator to use instead of the configured one. */
  generator?: (ctx: Context, root: string, env: string) => TextGenerator;
};

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

const defaultRunId = (now: Date) =>
  `${iso(now)
    .replace(/[-:TZ]/g, '')
    .slice(0, 14)}-${randomBytes(3).toString('hex')}`;

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

/** The language's name in the base language, for prompts. Data from ICU, not code. */
const languageName = (code: string, displayIn: string) => {
  try {
    return new Intl.DisplayNames([displayIn], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
};

const codePoint = (m: string) =>
  [...m].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join('');

/** The writing rules a prompt needs, described from the profile (Principle I: data, not code). */
export function describeProfile(p: LanguageProfile): string {
  const lines = [
    `Script ${p.script}, written ${p.direction}. Standard variety: ${p.reviewBaseline}.`,
    'Text is Unicode NFC.',
  ];
  for (const d of p.dimensions) {
    const marks = d.marks.combining
      .map(
        (m) =>
          `${m} (${codePoint(m)}${d.marks.valueLabelKeys?.[m] ? `, ${d.marks.valueLabelKeys[m]}` : ''})`,
      )
      .join(', ');
    const parts = [`Dimension "${d.id}" (${d.kind}): combining marks ${marks}`];
    if (d.marks.unmarkedValue) parts.push(`unmarked means ${d.marks.unmarkedValue}`);
    if (d.marks.baseLetters) parts.push(`only on ${d.marks.baseLetters.join(', ')}`);
    if (d.toneBearing) {
      parts.push(
        `marked on every tone-bearing vowel (${d.toneBearing.vowels.join(', ')}) and syllabic nasal (${d.toneBearing.syllabicNasals.join(', ')})`,
      );
    }
    lines.push(parts.join('; ') + '. Every mark is required.');
  }
  return lines.join('\n');
}

type Course = {
  courseId: string;
  targetLanguage: string;
  baseLanguage: string;
  sections: { units: { unitId: string; order: number; canDoItemId?: string }[] }[];
};
type LearningItem = {
  learningItemId: string;
  unitId: string;
  formItemIds: string[];
  meaningItemId: string;
};
type Exercise = {
  exerciseId: string;
  promptItemIds: string[];
  accepted: { text: string; itemId: string }[];
  practises?: string[];
};

function loadCourse(dir: string) {
  const course = readJson(path.join(dir, 'course.json')) as Course;
  const learningItems = existsSync(path.join(dir, 'learning-items.json'))
    ? (readJson(path.join(dir, 'learning-items.json')) as LearningItem[])
    : [];
  const items = readJson(path.join(dir, 'items.json')) as ContentItem[];
  const exercises = existsSync(path.join(dir, 'exercises.json'))
    ? (readJson(path.join(dir, 'exercises.json')) as Exercise[])
    : [];
  const text = new Map(items.filter((i) => !i.withdrawn).map((i) => [i.itemId, i.text ?? '']));
  return { course, learningItems, text, exercises };
}

type Loaded = ReturnType<typeof loadCourse>;

const describeItems = (l: Loaded, items: LearningItem[]) =>
  items
    .map((li) => ({
      forms: li.formItemIds.map((f) => l.text.get(f)).filter(Boolean),
      meaning: l.text.get(li.meaningItemId) ?? '',
    }))
    .filter((x) => x.forms.length);

/** The units before `unitId`, in course order. */
function earlierUnits(course: Course, unitId: string): Set<string> | undefined {
  const units = course.sections.flatMap((s) => s.units);
  const idx = units.findIndex((u) => u.unitId === unitId);
  return idx < 0 ? undefined : new Set(units.slice(0, idx).map((u) => u.unitId));
}

export function draftCommand(deps: DraftDeps): Command {
  return {
    name: 'draft',
    summary:
      'AI-draft content items, validate them, write them to the private drafts directory and submit them for review.',
    usage:
      'soro draft --course <id> (--unit <id> | --exercise <id>) --task <task> [--count <n>] [--prompt-version <v>] [--env dev|prod] [--local-only] [--content <dir>] [--drafts <dir>]',
    options: {
      course: { type: 'string' },
      unit: { type: 'string' },
      exercise: { type: 'string' },
      task: { type: 'string' },
      count: { type: 'string' },
      'prompt-version': { type: 'string' },
      env: { type: 'string' },
      'local-only': { type: 'boolean' },
      content: { type: 'string' },
      courses: { type: 'string' },
      drafts: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      const task = values.task as DraftTask;
      if (!DRAFT_TASKS.includes(task)) {
        throw new UsageError(`--task must be one of ${DRAFT_TASKS.join(', ')}`);
      }
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
      const env = (values.env as string | undefined) ?? 'dev';
      if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
      const count = values.count === undefined ? 5 : Number(values.count);
      if (!Number.isInteger(count) || count < 1 || count > 20) {
        throw new UsageError('--count must be 1 to 20');
      }
      const byUnit = task === 'draft.sentence';
      if (byUnit ? typeof values.unit !== 'string' : typeof values.exercise !== 'string') {
        throw new UsageError(byUnit ? '--unit is required' : '--exercise is required');
      }

      // Drafts are private (T290): resolved, and refused inside this repository, before any call.
      const drafts = draftsRoot(values, ctx);
      if (!drafts.ok) return failed(drafts.code, drafts.message);
      const root = contentRoot(values, ctx);
      const courseDir = findCourseDir(root, values.course, coursesRoot(values, ctx));
      if (!courseDir) return failed('COURSE_NOT_FOUND', values.course);
      const l = loadCourse(courseDir);
      const target = loadBundle(root, l.course.targetLanguage, { requireProfile: true });
      const base = loadBundle(root, l.course.baseLanguage, { requireProfile: true });
      if (!target.ok || !base.ok) {
        return failed('BUNDLE_INVALID', `${l.course.targetLanguage} or ${l.course.baseLanguage}`);
      }
      const targetProfile = target.value.profile!;
      const baseProfile = base.value.profile!;

      const version =
        (values['prompt-version'] as string | undefined) ?? latestPromptVersion(ctx, task);
      if (!version) return failed('PROMPT_NOT_FOUND', task);
      const promptRef = { id: task, version };

      const common = {
        languageName: languageName(l.course.targetLanguage, l.course.baseLanguage),
        baseLanguageName: languageName(l.course.baseLanguage, l.course.baseLanguage),
        profileRules: describeProfile(targetProfile),
        count,
      };
      let input: Record<string, unknown>;
      let unitId: string | undefined;
      let exerciseId: string | undefined;
      if (byUnit) {
        unitId = values.unit as string;
        const unit = l.course.sections.flatMap((s) => s.units).find((u) => u.unitId === unitId);
        const before = earlierUnits(l.course, unitId);
        if (!unit || !before) return failed('UNIT_NOT_FOUND', unitId);
        input = {
          ...common,
          baseline: targetProfile.reviewBaseline,
          canDo: (unit.canDoItemId && l.text.get(unit.canDoItemId)) || '(none)',
          learningItems: describeItems(
            l,
            l.learningItems.filter((li) => li.unitId === unitId),
          ),
          knownItems: describeItems(
            l,
            l.learningItems.filter((li) => before.has(li.unitId)),
          ),
        };
      } else {
        exerciseId = values.exercise as string;
        const ex = l.exercises.find((e) => e.exerciseId === exerciseId);
        if (!ex) return failed('EXERCISE_NOT_FOUND', exerciseId);
        const prompt = ex.promptItemIds.map((i) => l.text.get(i) ?? '').join(' ');
        const known = describeItems(
          l,
          l.learningItems.filter((li) => (ex.practises ?? []).includes(li.learningItemId)),
        );
        input = {
          ...common,
          answer: ex.accepted[0]!.text,
          knownItems: known,
          ...(task === 'draft.distractors' ? { prompt } : { source: prompt }),
        };
      }

      let generator: TextGenerator;
      try {
        generator =
          deps.generator?.(ctx, root, env) ??
          toolsAi({ ctx, contentRoot: root, env, providers: deps.providers(ctx), now: deps.now });
      } catch (e) {
        return failed('ROUTING_INVALID', (e as Error).message);
      }
      const schema = AI_OUTPUT_SCHEMAS[outputSchemaName(task)];
      const result = await generator.generate({
        task,
        promptRef,
        input,
        schema: schema as never,
        languageCode: l.course.targetLanguage,
      });
      if (!result.ok) {
        const hint =
          result.error === 'UNSUPPORTED_LANGUAGE'
            ? `no provider is routed for ${task} (ai/config/routing.json or the bundle's ai-routing.json; R-12)`
            : result.error;
        return failed(result.error, hint);
      }

      const now = deps.now();
      const runId = deps.newRunId(now);
      const provenance = {
        origin: 'aiDrafted' as const,
        provider: result.provenance.provider,
        model: result.provenance.model,
        promptId: promptRef.id,
        promptVersion: promptRef.version,
        createdAt: iso(now),
      };
      const stem = `draft.${unitId ?? exerciseId}.${runId}`;
      const mk = (itemId: string, languageCode: string, text: string, baseline: string) =>
        ({
          itemId,
          version: 1,
          languageCode,
          kind: 'text',
          text: text.normalize('NFC'),
          provenance,
          approval: { status: 'drafted', baseline },
          withdrawn: false,
        }) as ContentItem;
      const items: ContentItem[] = [];
      const links: DraftRun['links'] = [];
      const value = result.value as Record<string, unknown>;
      if (task === 'draft.sentence') {
        (value.sentences as { text: string; meaning: string; notes?: string }[]).forEach((s, i) => {
          const id = `${stem}.${i + 1}`;
          items.push(mk(id, l.course.targetLanguage, s.text, targetProfile.reviewBaseline));
          items.push(
            mk(`${id}.meaning`, l.course.baseLanguage, s.meaning, baseProfile.reviewBaseline),
          );
          links.push({
            itemId: id,
            meaningItemId: `${id}.meaning`,
            ...(s.notes ? { note: s.notes } : {}),
          });
        });
      } else if (task === 'draft.distractors') {
        (value.distractors as { text: string; whyWrong: string }[]).forEach((d, i) => {
          const id = `${stem}.${i + 1}`;
          items.push(mk(id, l.course.targetLanguage, d.text, targetProfile.reviewBaseline));
          links.push({ itemId: id, note: d.whyWrong });
        });
      } else {
        (value.alternatives as string[]).forEach((a, i) => {
          const id = `${stem}.${i + 1}`;
          items.push(mk(id, l.course.targetLanguage, a, targetProfile.reviewBaseline));
          links.push({ itemId: id });
        });
      }
      for (const item of items) {
        const v = contentItemSchema.safeParse(item);
        if (!v.success) {
          return failed('SCHEMA_INVALID', `${item.itemId}: ${v.error.issues[0]?.message}`);
        }
      }

      const run: DraftRun = {
        runId,
        courseId: l.course.courseId,
        task,
        ...(unitId ? { unitId } : {}),
        ...(exerciseId ? { exerciseId } : {}),
        promptRef,
        createdAt: iso(now),
        items,
        links,
      };
      const outDir = path.join(drafts.dir, l.course.courseId);
      mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, `${runId}.json`);
      writeFileSync(file, JSON.stringify(run, null, 2) + '\n');

      const data = { runId, file, items: items.length, costUsd: result.provenance.costUsd };
      if (values['local-only'] || !items.length) {
        return { ok: true, data: { ...data, submitted: 0 }, errors: [], warnings: [] };
      }
      const r = await post(deps.fetchFn, ctx, '/rest/v1/rpc/content_submit_drafts', {
        items: items.map((i) => ({
          itemId: i.itemId,
          version: i.version,
          languageCode: i.languageCode,
          kind: i.kind,
          contentType: i.contentType ?? i.kind,
          text: i.text,
          provenance: i.provenance,
          baseline: i.approval.baseline,
        })),
      });
      if (!r.ok) {
        return {
          ...r.outcome,
          data: { ...data, submitted: 0 },
          warnings: [{ code: 'DRAFT_WRITTEN', path: file, message: 'submit again with the file' }],
        };
      }
      return { ok: true, data: { ...data, submitted: r.data }, errors: [], warnings: [] };
    },
  };
}

const outputSchemaName = (task: DraftTask) =>
  (
    ({
      'draft.sentence': 'draftSentenceOutput',
      'draft.distractors': 'draftDistractorsOutput',
      'draft.alternatives': 'draftAlternativesOutput',
    }) as const
  )[task];

/** Providers from the environment. `SORO_AI_FIXTURES` names a JSON file of recordings for the
 * fixture provider (dry runs; no network). Live adapters are registered once R-12 picks one. */
export function envProviders(ctx: Context): TextProviders {
  const file = ctx.env.SORO_AI_FIXTURES;
  if (!file) return {};
  const recordings = readJson(path.resolve(file)) as TextRecording[];
  const p = createFixtureTextProvider(recordings);
  return { [p.name]: p };
}

export const defaultDraftDeps = (): DraftDeps => ({
  fetchFn: (u, i) => fetch(u, i),
  providers: envProviders,
  now: () => new Date(),
  newRunId: defaultRunId,
});
