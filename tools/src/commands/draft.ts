// `soro draft` (T129, T259; contracts/tools-cli.md, contracts/ai-interface.md "Drafting tasks"):
// AI-drafts learning items and sentences for one unit of an **approved** plan section, through
// `ai/`, validates them against content-schema, writes the run to the private drafts directory
// (T290) with provenance (data-model.md `ContentItem.provenance`), then submits the content items
// for review with `content_submit_drafts`.
//
//   soro draft --course <id> --unit <id> --task draft.item
//   soro draft --course <id> --unit <id> --task draft.sentence [--count 5]
//   soro draft --course <id> (--sentence <id> | --learning-item <id>) --direction <d> --task draft.alternatives
//
// - The plan chooses the items and their order: drafts never add, drop or reorder target items,
//   and a plan's fixed `form` is used as given.
// - The model is offered only approved, non-withdrawn items. `draft.sentence` is given the plan
//   unit's `recycledItems` and fails unless every one is used in a sentence (FR-104).
// - Base-language tile items are minted from the drafted translations with the base profile's
//   tokenizer, one per distinct token in the course (a stable ID from the token).
// - From `draft.sentence` version 3, example sentences from corpora cleared for drafting context
//   are added to the prompt as unchecked style context, and their IDs recorded in provenance
//   (`retrievedExampleIds`; T180, lib/retrieval.ts). They never make a draft correct.
// - Each run's learning-item and sentence records are written beside its content items, for
//   `soro content pull` (T258) to bring in once they are approved.
//
// Drafts are never approved here: they enter the state machine as `drafted`, and `soro check`
// and review take them from there (Principle IV). The prompt version must be locked
// (ai/prompts/README.md); the task must be routed to a provider for the language, or drafting
// fails closed. Everything is refused before any provider call when the design is not approved.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  AI_OUTPUT_SCHEMAS,
  contentItemSchema,
  coursePlanSchema,
  displayForm,
  properNamesOf,
  isSectionApproved,
  learningItemSchema,
  planUnitsInOrder,
  sentenceSchema,
  spineSchema,
  type AiOutputSchemaName,
  type ContentItem,
  type LanguageProfile,
  type LearningItem,
  type PlanTargetItem,
  type Provenance,
  type Sentence,
} from '@soro/content-schema';
import { tokenize } from '@soro/engine';
import {
  createFixtureTextProvider,
  createGoogleText,
  createRouter,
  MAX_RETRIES,
  renderPrompt,
  type TextGenerator,
  type TextRecording,
} from '@soro/ai';
import {
  fsPromptStore,
  latestPromptVersion,
  liveTextProviders,
  loadRouting,
  loadTextPricing,
  routingOverrides,
  toolsAi,
  type TextProviders,
} from '../lib/ai.ts';
import { type FetchFn } from '../lib/backend.ts';
import { capFor, micro } from './budget.ts';
import { loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import { spineFile } from '../lib/content-roots.ts';
import type { Issue } from '../lib/issues.ts';
import { earlierDrafts, supersedeDraftRuns } from '../lib/draft-records.ts';
import { submitDraftFile } from '../lib/submit-draft.ts';
import { contentRoot, coursesRoot, draftsRoot, findCourseDir } from '../lib/paths.ts';
import { corporaRoot, retrieveExamples } from '../lib/retrieval.ts';

export const DRAFT_TASKS = ['draft.item', 'draft.sentence', 'draft.alternatives'] as const;
type DraftTask = (typeof DRAFT_TASKS)[number];

/** The first prompt version of each task that drafts by item and sentence (T259). Earlier
 * versions drafted per exercise and are refused (`PROMPT_RETIRED`). */
export const MIN_PROMPT_VERSION: Readonly<Record<DraftTask, number>> = {
  'draft.item': 1,
  'draft.sentence': 2,
  'draft.alternatives': 2,
};

/** `draft.sentence` is given retrieved corpus examples from this prompt version on (T180). */
export const RETRIEVAL_FROM_VERSION = 3;

/** `draft.sentence` is offered the plan's approved personal names from this prompt version on
 * (decided 2026-12-26). Earlier versions are offered none, so a sentence with a name is left out. */
export const NAMES_FROM_VERSION = 4;

/** From this `draft.sentence` version, names are the course's characters (the target profile's
 * properNames), written in their plain display form; a name the model writes with its marks is
 * put back in its display form (decided 2026-12-27). */
export const PLAIN_NAMES_FROM_VERSION = 5;

export const DIRECTIONS = ['targetToBase', 'baseToTarget'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** The shape of one draft run file in `<drafts>/<courseId>/<runId>.json`. */
export type DraftRun = {
  runId: string;
  courseId: string;
  task: DraftTask;
  unitId: string;
  sentenceId?: string;
  learningItemId?: string;
  direction?: Direction;
  promptRef: { id: string; version: string };
  createdAt: string;
  /** Every drafted content item, all `drafted`: forms, meanings, sentences, tiles, answers. */
  items: ContentItem[];
  /** `draft.item`: the learning items, in the plan's order. */
  learningItems: LearningItem[];
  /** `draft.sentence`: the sentences, with their tiles. */
  sentences: Sentence[];
  /** `draft.alternatives`: the accepted answers drafted for one item or sentence. */
  alternatives: {
    sentenceId?: string;
    learningItemId?: string;
    direction: Direction;
    itemIds: string[];
  }[];
  /** The model's notes for the reviewer. */
  notes: { itemId?: string; learningItemId?: string; note: string }[];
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
const readList = <T>(file: string): T[] => (existsSync(file) ? (readJson(file) as T[]) : []);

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

/** Text as tiles and answers are compared: NFC, lower case, no punctuation, spaces collapsed. */
const comparable = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/\p{P}/gu, '').replace(/\s+/gu, ' ').trim();
const stripPunctuation = (s: string) => s.normalize('NFC').replace(/\p{P}/gu, '');

/** A base-language tile's item ID: stable for the token, so the course has one per distinct
 * token however many runs mint it. */
export const baseTileId = (languageCode: string, token: string) =>
  `${languageCode}.tile.${createHash('sha256').update(comparable(token)).digest('hex').slice(0, 16)}`;

/** A personal name's tile item: one per name, from a hash of the name as written. */
export const nameTileId = (languageCode: string, name: string) =>
  `${languageCode}.name.${createHash('sha256').update(name.normalize('NFC')).digest('hex').slice(0, 16)}`;

type Described = { learningItemId: string; kind: string; forms: string[]; meaning: string };

/**
 * The target sentence's tiles: the form items of the offered learning items, and the offered
 * personal names, in order, matched token by token with the target profile's tokenizer (longest
 * form first). Undefined when some token belongs to no offered form or name. A name is a tile but
 * not a learning item.
 */
export function tileSentence(
  text: string,
  offered: readonly { learningItemId: string; formItemIds: readonly string[] }[],
  formText: (itemId: string) => string | undefined,
  profile: LanguageProfile,
  names: readonly { itemId: string; text: string }[] = [],
): { tiles: string[]; learningItemIds: string[] } | undefined {
  const tokens = tokenize(text, profile)
    .map((t) => comparable(t.text))
    .filter(Boolean);
  const forms = offered
    .flatMap((li) =>
      li.formItemIds.map((f) => ({
        learningItemId: li.learningItemId,
        itemId: f,
        tokens: tokenize(formText(f) ?? '', profile)
          .map((t) => comparable(t.text))
          .filter(Boolean),
      })),
    )
    .concat(
      names.map((n) => ({
        learningItemId: '',
        itemId: n.itemId,
        tokens: tokenize(n.text, profile)
          .map((t) => comparable(t.text))
          .filter(Boolean),
      })),
    )
    .filter((f) => f.tokens.length)
    .sort((a, b) => b.tokens.length - a.tokens.length);
  const tiles: string[] = [];
  const used: string[] = [];
  for (let at = 0; at < tokens.length;) {
    const f = forms.find((x) => x.tokens.every((t, k) => tokens[at + k] === t));
    if (!f) return undefined;
    tiles.push(f.itemId);
    if (f.learningItemId && !used.includes(f.learningItemId)) used.push(f.learningItemId);
    at += f.tokens.length;
  }
  return tiles.length ? { tiles, learningItemIds: used } : undefined;
}

export function draftCommand(deps: DraftDeps): Command {
  return {
    name: 'draft',
    summary:
      'AI-draft learning items or sentences for a unit of an approved plan section, validate them, write them to the private drafts directory and submit them for review.',
    usage:
      'soro draft --course <id> (--unit <id> | --sentence <id> | --learning-item <id>) --task <task> [--direction targetToBase|baseToTarget] [--count <n>] [--prompt-version <v>] [--env dev|prod] [--local-only] [--estimate] [--spine <file>] [--content <dir>] [--courses <dir>] [--drafts <dir>] [--corpora <dir>]',
    options: {
      course: { type: 'string' },
      unit: { type: 'string' },
      sentence: { type: 'string' },
      'learning-item': { type: 'string' },
      direction: { type: 'string' },
      task: { type: 'string' },
      count: { type: 'string' },
      'prompt-version': { type: 'string' },
      env: { type: 'string' },
      'local-only': { type: 'boolean' },
      estimate: { type: 'boolean' },
      spine: { type: 'string' },
      corpora: { type: 'string' },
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
      const sentenceArg = typeof values.sentence === 'string' ? values.sentence : undefined;
      const itemArg =
        typeof values['learning-item'] === 'string' ? values['learning-item'] : undefined;
      let direction: Direction | undefined;
      if (task === 'draft.alternatives') {
        if ((sentenceArg === undefined) === (itemArg === undefined)) {
          throw new UsageError('draft.alternatives needs one of --sentence or --learning-item');
        }
        if (!DIRECTIONS.includes(values.direction as Direction)) {
          throw new UsageError(`--direction must be one of ${DIRECTIONS.join(', ')}`);
        }
        direction = values.direction as Direction;
      } else if (typeof values.unit !== 'string') {
        throw new UsageError('--unit is required');
      }

      // Drafts are private (T290): resolved, and refused inside this repository, before any call.
      const drafts = draftsRoot(values, ctx);
      if (!drafts.ok) return failed(drafts.code, drafts.message);
      const root = contentRoot(values, ctx);
      const courseDir = findCourseDir(root, values.course, coursesRoot(values, ctx));
      if (!courseDir) return failed('COURSE_NOT_FOUND', values.course);
      const course = readJson(path.join(courseDir, 'course.json')) as {
        courseId: string;
        targetLanguage: string;
        baseLanguage: string;
      };
      const target = loadBundle(root, course.targetLanguage, { requireProfile: true });
      const base = loadBundle(root, course.baseLanguage, { requireProfile: true });
      if (!target.ok || !base.ok) {
        return failed('BUNDLE_INVALID', `${course.targetLanguage} or ${course.baseLanguage}`);
      }
      const targetProfile = target.value.profile!;
      const baseProfile = base.value.profile!;

      // The course data: approved, non-withdrawn items only.
      const items = readList<ContentItem>(path.join(courseDir, 'items.json'));
      const approvedText = new Map(
        items
          .filter((i) => i.approval.status === 'approved' && !i.withdrawn && i.text !== undefined)
          .map((i) => [i.itemId, i.text!]),
      );
      const learningItems = readList<LearningItem>(path.join(courseDir, 'learning-items.json'));
      const sentences = readList<Sentence>(path.join(courseDir, 'sentences.json'));
      const isApproved = (li: LearningItem) =>
        approvedText.has(li.meaningItemId) && li.formItemIds.every((f) => approvedText.has(f));
      const approvedLi = new Map(
        learningItems.filter(isApproved).map((li) => [li.learningItemId, li]),
      );

      // The approved design (FR-087; DESIGN_NOT_APPROVED), checked before any provider call.
      const planFile = path.join(courseDir, 'plan.json');
      if (!existsSync(planFile)) return failed('PLAN_NOT_FOUND', planFile);
      const plan = coursePlanSchema.safeParse(readJson(planFile));
      if (!plan.success) return failed('PLAN_SCHEMA', plan.error.issues[0]?.message ?? 'invalid');
      const sf = spineFile(values, ctx, courseDir);
      if (!sf.ok) return failed(sf.code, sf.message);
      const spine = spineSchema.safeParse(readJson(sf.file));
      if (!spine.success) {
        return failed('SPINE_SCHEMA', spine.error.issues[0]?.message ?? 'invalid');
      }
      let unitId: string;
      if (sentenceArg !== undefined) {
        const s = sentences.find((x) => x.sentenceId === sentenceArg);
        if (!s) return failed('SENTENCE_NOT_FOUND', sentenceArg);
        unitId = s.unitId;
      } else if (itemArg !== undefined) {
        const li = learningItems.find((x) => x.learningItemId === itemArg);
        if (!li) return failed('LEARNING_ITEM_NOT_FOUND', itemArg);
        unitId = li.unitId;
      } else unitId = values.unit as string;
      const planUnits = planUnitsInOrder(plan.data);
      const at = planUnits.findIndex((u) => u.unitId === unitId);
      if (at < 0) return failed('UNIT_NOT_FOUND', unitId);
      const pu = planUnits[at]!;
      const planSection = plan.data.sections.find((s) => s.sectionId === pu.sectionId)!;
      const spineSection = spine.data.sections.find(
        (s) => s.spineSectionId === planSection.spineSectionId,
      );
      if (
        !spineSection ||
        !isSectionApproved(spineSection) ||
        !isSectionApproved(planSection, spineSection)
      ) {
        return failed(
          'DESIGN_NOT_APPROVED',
          `plan section ${planSection.sectionId} (or its spine section) is not approved as it stands`,
        );
      }
      const earlierUnits = new Set(planUnits.slice(0, at).map((u) => u.unitId));
      const describe = (li: LearningItem): Described => ({
        learningItemId: li.learningItemId,
        kind: li.kind,
        forms: li.formItemIds.map((f) => approvedText.get(f)!),
        meaning: approvedText.get(li.meaningItemId)!,
      });
      const earlierApproved = [...approvedLi.values()].filter((li) => earlierUnits.has(li.unitId));

      const version =
        (values['prompt-version'] as string | undefined) ?? latestPromptVersion(ctx, task);
      if (!version) return failed('PROMPT_NOT_FOUND', task);
      if (Number(version) < MIN_PROMPT_VERSION[task]) {
        return failed(
          'PROMPT_RETIRED',
          `${task}/${version} drafts per exercise; use version ${MIN_PROMPT_VERSION[task]} or later`,
        );
      }
      const promptRef = { id: task, version };
      let schemaName: AiOutputSchemaName;
      try {
        schemaName = fsPromptStore(ctx).load(task, version).frontmatter
          ?.outputSchema as AiOutputSchemaName;
      } catch (e) {
        return failed('PROMPT_NOT_FOUND', (e as Error).message);
      }
      if (!Object.hasOwn(AI_OUTPUT_SCHEMAS, schemaName)) {
        return failed('PROMPT_NOT_FOUND', `${task}/${version}: unknown output schema`);
      }

      const common = {
        languageName: languageName(course.targetLanguage, course.baseLanguage),
        baseLanguageName: languageName(course.baseLanguage, course.baseLanguage),
        profileRules: describeProfile(targetProfile),
        baseline: targetProfile.reviewBaseline,
        canDo: pu.canDo,
        scenario: pu.scenario,
        count,
      };
      const warnings: Issue[] = [];
      let input: Record<string, unknown>;
      // draft.sentence: what the model is offered, for tiling its output.
      let offered: LearningItem[] = [];
      // draft.sentence from version 4: the approved personal names, as tiles.
      let offeredNames: { itemId: string; text: string }[] = [];
      const recycled: LearningItem[] = [];
      // draft.alternatives: the reference answer.
      let answer = '';
      // draft.sentence from version 3: the corpus examples given as context (T180).
      let retrievedExampleIds: string[] = [];
      if (task === 'draft.item') {
        input = {
          ...common,
          targetItems: pu.targetItems.map((t) => ({
            learningItemId: t.learningItemId,
            kind: t.kind,
            gloss: t.gloss,
            ...(t.form ? { fixedForm: t.form } : {}),
          })),
          knownItems: earlierApproved.map(describe),
        };
      } else if (task === 'draft.sentence') {
        const own: LearningItem[] = [];
        for (const t of pu.targetItems) {
          const li = approvedLi.get(t.learningItemId);
          if (li && li.unitId === unitId) own.push(li);
          else warnings.push({ code: 'ITEM_NOT_APPROVED', learningItemId: t.learningItemId });
        }
        if (!own.length) {
          return failed('NO_APPROVED_ITEMS', `unit ${unitId} has no approved learning item yet`);
        }
        for (const id of pu.recycledItems) {
          const li = approvedLi.get(id);
          if (!li || !earlierUnits.has(li.unitId)) {
            return {
              ok: false,
              errors: [
                {
                  code: 'ITEM_NOT_APPROVED',
                  learningItemId: id,
                  message: 'a recycled item must be approved and introduced by an earlier unit',
                },
              ],
              warnings,
            };
          }
          recycled.push(li);
        }
        const recycledIds = new Set(recycled.map((r) => r.learningItemId));
        const known = earlierApproved.filter((li) => !recycledIds.has(li.learningItemId));
        offered = [...own, ...recycled, ...known];
        input = {
          ...common,
          learningItems: own.map(describe),
          recycledItems: recycled.length ? recycled.map(describe) : '(none)',
          knownItems: known.map(describe),
        };
        if (Number(version) >= NAMES_FROM_VERSION) {
          const pn = plan.data.personalNames;
          if (pn && !isSectionApproved(pn)) {
            return failed(
              'NAMES_NOT_APPROVED',
              "the plan's personalNames list is not approved as it stands",
            );
          }
          // Names only from the characters list (the profile's properNames; decided 2026-12-27).
          const characters = new Set(properNamesOf(targetProfile).map((n) => n.display));
          const strangers = (pn?.names ?? []).filter((n) => !characters.has(n.normalize('NFC')));
          if (strangers.length) {
            return failed(
              'NAME_NOT_A_CHARACTER',
              `not one of the language's characters: ${strangers.join(', ')}`,
            );
          }
          offeredNames = (pn?.names ?? []).map((n) => ({
            itemId: nameTileId(course.targetLanguage, n),
            text: n.normalize('NFC'),
          }));
          input.personalNames = offeredNames.length ? offeredNames.map((n) => n.text) : '(none)';
        }
        if (Number(version) >= RETRIEVAL_FROM_VERSION) {
          const r = retrieveExamples({
            resources: target.value.resources.resources,
            languageCode: course.targetLanguage,
            corpora: corporaRoot(values, ctx),
            items: [...own, ...recycled].map(describe),
            profile: targetProfile,
          });
          warnings.push(...r.warnings);
          retrievedExampleIds = r.examples.map((e) => e.exampleId);
          input.examples = r.examples.length
            ? r.examples.map((e) => ({ exampleId: e.exampleId, text: e.text }))
            : '(none)';
        }
      } else {
        const known = [...approvedLi.values()]
          .filter((li) => li.unitId === unitId || earlierUnits.has(li.unitId))
          .map(describe);
        let source: string | undefined;
        let answerItem: string | undefined;
        if (sentenceArg !== undefined) {
          const s = sentences.find((x) => x.sentenceId === sentenceArg)!;
          [source, answerItem] =
            direction === 'targetToBase'
              ? [s.targetItemId, s.meaningItemId]
              : [s.meaningItemId, s.targetItemId];
        } else {
          const li = learningItems.find((x) => x.learningItemId === itemArg)!;
          const form = li.formItemIds[0];
          if (!form) return failed('NO_FORM', `${itemArg} has no form to translate`);
          [source, answerItem] =
            direction === 'targetToBase' ? [form, li.meaningItemId] : [li.meaningItemId, form];
        }
        for (const id of [source, answerItem]) {
          if (!approvedText.has(id)) {
            return { ok: false, errors: [{ code: 'ITEM_NOT_APPROVED', itemId: id }], warnings };
          }
        }
        answer = approvedText.get(answerItem)!;
        const [from, to] =
          direction === 'targetToBase'
            ? [common.languageName, common.baseLanguageName]
            : [common.baseLanguageName, common.languageName];
        input = {
          ...common,
          source: approvedText.get(source)!,
          answer,
          sourceLanguageName: from,
          answerLanguageName: to,
          knownItems: known,
        };
      }

      // --estimate (spec 002 T066; FR-012): every check above has passed; report the call and its
      // upper-bound cost, from the same per-call estimate the budget guard checks before each
      // attempt, and stop. No provider is created, so no key is read and nothing is called.
      if (values.estimate) {
        // An earlier draft of this unit, undecided or approved: drafting again would supersede it.
        const earlier =
          drafts.ok && (task === 'draft.item' || task === 'draft.sentence')
            ? await earlierDrafts(
                deps.fetchFn,
                ctx,
                path.join(drafts.dir, course.courseId),
                unitId,
                task,
              )
            : ({ ok: true } as Awaited<ReturnType<typeof earlierDrafts>>);
        if (!earlier.ok) return earlier.outcome;
        const estimate = draftEstimate({
          ctx,
          root,
          task,
          env,
          now: deps.now(),
          languageCode: course.targetLanguage,
          promptRef,
          input,
          courseId: course.courseId,
          unitId,
          ...(sentenceArg ? { sentenceId: sentenceArg } : {}),
          ...(itemArg ? { learningItemId: itemArg } : {}),
          count: task === 'draft.sentence' ? count : undefined,
        });
        return estimate.ok && (earlier.unreviewed || earlier.approved)
          ? {
              ...estimate,
              data: {
                ...(estimate.data as object),
                ...(earlier.unreviewed ? { unreviewedDraft: earlier.unreviewed } : {}),
                ...(earlier.approved ? { approvedDraft: earlier.approved } : {}),
              },
            }
          : estimate;
      }

      let generator: TextGenerator;
      try {
        generator =
          deps.generator?.(ctx, root, env) ??
          toolsAi({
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
      const result = await generator.generate({
        task,
        promptRef,
        input,
        schema: AI_OUTPUT_SCHEMAS[schemaName] as never,
        languageCode: course.targetLanguage,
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
      const drafted: Provenance = {
        origin: 'aiDrafted',
        provider: result.provenance.provider,
        model: result.provenance.model,
        promptId: promptRef.id,
        promptVersion: promptRef.version,
        createdAt: iso(now),
        ...(retrievedExampleIds.length ? { retrievedExampleIds } : {}),
      };
      const stem = `draft.${unitId}.${runId}`;
      const mk = (
        itemId: string,
        languageCode: string,
        text: string,
        provenance: Provenance = drafted,
      ) =>
        ({
          itemId,
          version: 1,
          languageCode,
          kind: 'text',
          text: text.normalize('NFC'),
          provenance,
          approval: {
            status: 'drafted',
            baseline:
              languageCode === course.targetLanguage
                ? targetProfile.reviewBaseline
                : baseProfile.reviewBaseline,
          },
          withdrawn: false,
        }) as ContentItem;
      const run: DraftRun = {
        runId,
        courseId: course.courseId,
        task,
        unitId,
        ...(sentenceArg !== undefined ? { sentenceId: sentenceArg } : {}),
        ...(itemArg !== undefined ? { learningItemId: itemArg } : {}),
        ...(direction ? { direction } : {}),
        promptRef,
        createdAt: iso(now),
        items: [],
        learningItems: [],
        sentences: [],
        alternatives: [],
        notes: [],
      };
      const fail = (code: string, extra: Partial<Issue>): Outcome => ({
        ok: false,
        errors: [{ code, ...extra }],
        warnings,
      });

      if (task === 'draft.item') {
        type Out = {
          learningItemId: string;
          form?: string;
          meaning: string;
          acceptedMeanings: string[];
          notes?: string;
        };
        const out = (result.value as { items: Out[] }).items;
        const byId = new Map(out.map((o) => [o.learningItemId, o]));
        const planned = pu.targetItems.map((t) => t.learningItemId);
        // Drafts never add, drop or merge target items; the plan's order is kept.
        if (
          byId.size !== out.length ||
          out.length !== planned.length ||
          planned.some((id) => !byId.has(id))
        ) {
          return fail('DRAFT_ITEMS_MISMATCH', {
            unitId,
            message: `expected exactly ${planned.join(', ')}`,
          });
        }
        // A fixed form is the maintainer's: authored by whoever approved the design.
        const approver = planSection.approvals.at(-1)?.approvedBy ?? 'plan';
        const fixed: Provenance = {
          origin: 'humanAuthored',
          author: approver,
          createdAt: iso(now),
        };
        for (const t of pu.targetItems as PlanTargetItem[]) {
          const o = byId.get(t.learningItemId)!;
          const id = `${stem}.${t.learningItemId}`;
          const form = t.form ?? o.form;
          if (t.form && o.form && o.form.normalize('NFC') !== t.form.normalize('NFC')) {
            warnings.push({
              code: 'FIXED_FORM_KEPT',
              learningItemId: t.learningItemId,
              message: 'the plan fixes the form; the drafted one was ignored',
            });
          }
          if (form === undefined && t.kind !== 'grammar') {
            return fail('DRAFT_FORM_MISSING', { learningItemId: t.learningItemId });
          }
          if (form !== undefined) {
            run.items.push(mk(`${id}.form`, course.targetLanguage, form, t.form ? fixed : drafted));
          }
          run.items.push(mk(`${id}.meaning`, course.baseLanguage, o.meaning));
          const seen = new Set([comparable(o.meaning)]);
          const accepted: string[] = [];
          for (const m of o.acceptedMeanings) {
            if (seen.has(comparable(m))) continue;
            seen.add(comparable(m));
            const mid = `${id}.meaning.${accepted.length + 2}`;
            run.items.push(mk(mid, course.baseLanguage, m));
            accepted.push(mid);
          }
          run.learningItems.push({
            learningItemId: t.learningItemId,
            kind: t.kind,
            unitId,
            formItemIds: form !== undefined ? [`${id}.form`] : [],
            meaningItemId: `${id}.meaning`,
            ...(accepted.length ? { acceptedMeaningItemIds: accepted } : {}),
            prerequisites: [...t.prerequisites],
          });
          if (o.notes) run.notes.push({ learningItemId: t.learningItemId, note: o.notes });
        }
      } else if (task === 'draft.sentence') {
        type Out = { text: string; meaning: string; learningItemIds: string[]; notes?: string };
        const out = (result.value as { sentences: Out[] }).sentences.map((o) =>
          // A character's name written with its marks is put back in its plain display form.
          Number(version) >= PLAIN_NAMES_FROM_VERSION
            ? { ...o, text: displayForm(o.text, properNamesOf(targetProfile)) }
            : o,
        );
        const formText = (id: string) => approvedText.get(id);
        const offeredById = new Map(offered.map((li) => [li.learningItemId, li]));
        // Existing base tiles in the course, by token, so a token keeps one tile item.
        const tileByToken = new Map<string, string>();
        for (const s of sentences) {
          for (const t of s.baseTileItemIds) {
            const text = approvedText.get(t) ?? items.find((i) => i.itemId === t)?.text;
            if (text !== undefined && !tileByToken.has(comparable(text))) {
              tileByToken.set(comparable(text), t);
            }
          }
        }
        out.forEach((o, i) => {
          const n = i + 1;
          const tiled = tileSentence(o.text, offered, formText, targetProfile, offeredNames);
          if (!tiled) {
            warnings.push({
              code: 'SENTENCE_UNTILED',
              message: `sentence ${n} uses a word that is not a form of an offered item or an approved name; left out`,
            });
            return;
          }
          for (const t of tiled.tiles) {
            const name = offeredNames.find((x) => x.itemId === t);
            if (name && !run.items.some((x) => x.itemId === t)) {
              run.items.push(mk(t, course.targetLanguage, name.text));
            }
          }
          // Grammar points the model names have no form to tile; keep them, after the words.
          const grammar = o.learningItemIds.filter(
            (id) =>
              offeredById.get(id)?.formItemIds.length === 0 && !tiled.learningItemIds.includes(id),
          );
          const baseTiles: string[] = [];
          for (const tok of tokenize(o.meaning, baseProfile)) {
            const text = stripPunctuation(tok.text);
            const key = comparable(text);
            if (!key) continue;
            let tileId = tileByToken.get(key);
            if (!tileId) {
              tileId = baseTileId(course.baseLanguage, text);
              tileByToken.set(key, tileId);
              if (!run.items.some((x) => x.itemId === tileId)) {
                run.items.push(mk(tileId, course.baseLanguage, text));
              }
            }
            baseTiles.push(tileId);
          }
          const sid = `${stem}.${n}`;
          run.items.push(mk(sid, course.targetLanguage, o.text));
          run.items.push(mk(`${sid}.meaning`, course.baseLanguage, o.meaning));
          run.sentences.push({
            sentenceId: `s.${unitId}.${runId}.${n}`,
            unitId,
            targetItemId: sid,
            meaningItemId: `${sid}.meaning`,
            acceptedTargetItemIds: [],
            acceptedMeaningItemIds: [],
            learningItemIds: [...tiled.learningItemIds, ...grammar],
            targetTileItemIds: tiled.tiles,
            baseTileItemIds: baseTiles,
          });
          if (o.notes) run.notes.push({ itemId: sid, note: o.notes });
        });
        if (!run.sentences.length) return fail('NO_SENTENCES', { unitId });
        // Planned recycling (FR-104): every recycled item in at least one sentence.
        const used = new Set(run.sentences.flatMap((s) => s.learningItemIds));
        const unused = recycled.filter((r) => !used.has(r.learningItemId));
        if (unused.length) {
          return {
            ok: false,
            errors: unused.map((r) => ({
              code: 'RECYCLE_UNUSED',
              learningItemId: r.learningItemId,
              message: 'a recycled item must be used in at least one sentence',
            })),
            warnings,
          };
        }
      } else {
        const alts = (result.value as { alternatives: string[] }).alternatives;
        const lang = direction === 'targetToBase' ? course.baseLanguage : course.targetLanguage;
        const seen = new Set([comparable(answer)]);
        const ids: string[] = [];
        for (const a of alts) {
          if (seen.has(comparable(a))) continue;
          seen.add(comparable(a));
          const id = `${stem}.${sentenceArg ?? itemArg}.${direction}.${ids.length + 1}`;
          run.items.push(mk(id, lang, a));
          ids.push(id);
        }
        run.alternatives.push({
          ...(sentenceArg !== undefined ? { sentenceId: sentenceArg } : {}),
          ...(itemArg !== undefined ? { learningItemId: itemArg } : {}),
          direction: direction!,
          itemIds: ids,
        });
      }

      for (const item of run.items) {
        const v = contentItemSchema.safeParse(item);
        if (!v.success) {
          return failed('SCHEMA_INVALID', `${item.itemId}: ${v.error.issues[0]?.message}`);
        }
      }
      for (const li of run.learningItems) {
        const v = learningItemSchema.safeParse(li);
        if (!v.success) {
          return failed('SCHEMA_INVALID', `${li.learningItemId}: ${v.error.issues[0]?.message}`);
        }
      }
      for (const s of run.sentences) {
        const v = sentenceSchema.safeParse(s);
        if (!v.success) {
          return failed('SCHEMA_INVALID', `${s.sentenceId}: ${v.error.issues[0]?.message}`);
        }
      }

      const outDir = path.join(drafts.dir, course.courseId);
      mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, `${runId}.json`);
      writeFileSync(file, JSON.stringify(run, null, 2) + '\n');
      const data = {
        runId,
        file,
        items: run.items.length,
        learningItems: run.learningItems.length,
        sentences: run.sentences.length,
        costUsd: result.provenance.costUsd,
      };
      // The newest run of a learning item, or of a unit's sentences, replaces older ones
      // (lib/draft-records.ts), once it is submitted: a refused run replaces nothing.
      const supersede = () => supersedeDraftRuns(outDir, now);
      if (values['local-only'] || !run.items.length) {
        return {
          ok: true,
          data: { ...data, superseded: supersede(), submitted: 0 },
          errors: [],
          warnings,
        };
      }
      const r = await submitDraftFile(deps.fetchFn, ctx, file);
      if (!r.ok) {
        return {
          ...r.outcome,
          data: { ...data, superseded: [], submitted: 0 },
          warnings: [
            ...warnings,
            {
              code: 'DRAFT_WRITTEN',
              path: file,
              message: `submit it without another provider call: soro draft submit --course ${course.courseId} --run ${runId}`,
            },
          ],
        };
      }
      return {
        ok: true,
        data: { ...data, superseded: supersede(), ...r.value },
        errors: [],
        warnings,
      };
    },
  };
}

/** `soro draft submit --course <id> --run <runId> [--drafts <dir>]` (added 2026-12-28): submits a
 * run that was written but not submitted, with no provider call, then marks the runs it replaces.
 * `toReview` lists the items still to be checked and put in review. */
export function draftSubmitCommand(fetchFn: FetchFn, now: () => Date = () => new Date()): Command {
  return {
    name: 'draft submit',
    summary: 'Submit a draft run that was written but not submitted. No provider call.',
    usage: 'soro draft submit --course <id> --run <runId> [--drafts <dir>] [--courses <dir>]',
    options: {
      course: { type: 'string' },
      run: { type: 'string' },
      drafts: { type: 'string' },
      courses: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
      if (typeof values.run !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(values.run)) {
        throw new UsageError('--run must be a run ID');
      }
      const drafts = draftsRoot(values, ctx);
      if (!drafts.ok) return failed(drafts.code, drafts.message);
      const dir = path.join(drafts.dir, values.course);
      const file = path.join(dir, `${values.run}.json`);
      if (!existsSync(file)) return failed('RUN_RECORD_MISSING', file);
      let raw: { runId?: unknown; items?: unknown; supersededBy?: unknown };
      try {
        raw = JSON.parse(readFileSync(file, 'utf8')) as typeof raw;
      } catch {
        return failed('RUN_RECORD_INVALID', file);
      }
      const items = contentItemSchema.array().min(1).safeParse(raw.items);
      if (raw.runId !== values.run || !items.success) return failed('RUN_RECORD_INVALID', file);
      if (items.data.some((i) => i.kind !== 'text')) {
        return failed('RUN_NOT_TEXT', 'only a text-drafting run can be submitted this way');
      }
      if (typeof raw.supersededBy === 'string') {
        return failed('RUN_SUPERSEDED', `replaced by ${raw.supersededBy}`);
      }
      const r = await submitDraftFile(fetchFn, ctx, file);
      if (!r.ok) return r.outcome;
      const approved = new Set(
        r.value.reused.filter((i) => i.status === 'approved').map((i) => i.itemId),
      );
      return {
        ok: true,
        data: {
          runId: values.run,
          ...r.value,
          superseded: supersedeDraftRuns(dir, now()),
          toReview: items.data.map((i) => i.itemId).filter((id) => !approved.has(id)),
        },
        errors: [],
        warnings: [],
      };
    },
  };
}

/** `soro draft supersede --course <id> [--drafts <dir>]` (added 2026-12-27): marks every draft run
 * of the course superseded whose learning items and sentences newer runs have all drafted again
 * (lib/draft-records.ts), as `soro draft` does after each run. No provider call; local files only. */
export function draftSupersedeCommand(now: () => Date = () => new Date()): Command {
  return {
    name: 'draft supersede',
    summary: 'Mark older draft runs superseded where newer runs drafted all their records again.',
    usage: 'soro draft supersede --course <id> [--drafts <dir>] [--courses <dir>]',
    options: {
      course: { type: 'string' },
      drafts: { type: 'string' },
      courses: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
      const drafts = draftsRoot(values, ctx);
      if (!drafts.ok) return failed(drafts.code, drafts.message);
      const superseded = supersedeDraftRuns(path.join(drafts.dir, values.course), now());
      return { ok: true, data: { courseId: values.course, superseded }, errors: [], warnings: [] };
    },
  };
}

/** Providers from the environment. `SORO_AI_FIXTURES` names a JSON file of recordings for the
 * fixture provider (dry runs; no network). Live adapters are registered once R-12 picks one. */
export function envProviders(ctx: Context): TextProviders {
  const file = ctx.env.SORO_AI_FIXTURES;
  if (!file) return liveTextProviders(ctx);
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

/** What a draft run would cost (spec 002 T066; data-model.md `Estimate`): the route, the rendered
 * prompt, the guard's per-call estimate for it, and the upper bound over every attempt the client
 * may make (a schema failure is retried up to MAX_RETRIES times), with the cap in force. */
function draftEstimate(a: {
  ctx: Context;
  root: string;
  task: string;
  env: string;
  now: Date;
  languageCode: string;
  promptRef: { id: string; version: string };
  input: Record<string, unknown>;
  courseId: string;
  unitId: string;
  sentenceId?: string;
  learningItemId?: string;
  count: number | undefined;
}): Outcome {
  let route: { provider: string; model: string };
  try {
    const routed = createRouter({
      defaults: loadRouting(a.ctx),
      overrides: Object.fromEntries(
        Object.entries(routingOverrides(a.root)).filter(([code]) => code === a.languageCode),
      ),
      providers: ['google', 'fixture'],
    }).resolve(a.task, a.languageCode);
    if (!routed.ok) return failed('UNSUPPORTED_LANGUAGE', `no provider is routed for ${a.task}`);
    route = { provider: routed.route.provider, model: routed.route.model };
  } catch (e) {
    return failed('ROUTING_INVALID', (e as Error).message);
  }
  let prompt: string;
  try {
    prompt = renderPrompt(
      fsPromptStore(a.ctx).load(a.promptRef.id, a.promptRef.version).body,
      a.input,
    );
  } catch (e) {
    return failed('PROMPT_NOT_FOUND', (e as Error).message);
  }
  const perCallUsd =
    route.provider === 'fixture'
      ? 0
      : route.provider === 'google'
        ? createGoogleText({
            env: {},
            fetchFn: () => Promise.reject(new Error('an estimate makes no call')),
            pricing: loadTextPricing(a.ctx).google,
            now: () => a.now,
          }).estimateCostUsd({ model: route.model, prompt })
        : Number.POSITIVE_INFINITY;
  const attempts = MAX_RETRIES + 1;
  const estimateUsd = perCallUsd * attempts;
  const cap = capFor(a.ctx, a.task, a.env, a.now);
  const fits = !!cap && Number.isFinite(estimateUsd) && micro(estimateUsd) <= micro(cap.leftUsd);
  return {
    ok: true,
    data: {
      operation: a.task,
      courseId: a.courseId,
      unitId: a.unitId,
      ...(a.sentenceId ? { sentenceId: a.sentenceId } : {}),
      ...(a.learningItemId ? { learningItemId: a.learningItemId } : {}),
      produces: {
        kinds: [
          a.task === 'draft.item'
            ? 'learningItem'
            : a.task === 'draft.sentence'
              ? 'sentence'
              : 'acceptedAnswer',
        ],
        ...(a.count !== undefined ? { count: a.count } : {}),
      },
      route,
      prompt,
      calls: 1,
      attemptsPerCall: attempts,
      perCallUsd: Number.isFinite(perCallUsd) ? Math.round(perCallUsd * 1e6) / 1e6 : null,
      estimateUsd: Number.isFinite(estimateUsd) ? Math.round(estimateUsd * 1e6) / 1e6 : null,
      ...(cap ? { cap } : {}),
      fits,
    },
    errors: [],
    warnings: [],
  };
}
