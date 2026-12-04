// Exercise generation (contracts/engine-api.md "Exercise generation"; data-model.md "Exercise
// templates" and `Exercise.generated`; FR-092, FR-096; T253, T254).
//
// Pure and deterministic, run by `tools/` when a course is generated; the device never generates.
// One function per template turns an approved sentence or learning item into an exercise made
// only of approved items: no template holds target- or base-language text. There is no clock and
// no random source: every choice is ranked by a hash of stable IDs, so the order in which
// templates, the pool, texts and clips are given never matters. `sources` is in teaching order,
// which `matchPairs` groups follow, and its order is the order of the output.
//
// The engine reads no language code: profiles are passed in, and `clips` maps each target text
// item to its approved audio item (the contract's `texts` holds no clip IDs).
import {
  exerciseItemRefs,
  modalityOf,
  TEMPLATE_EXERCISE_TYPES,
  TEMPLATE_IDS,
  type Exercise,
  type LearningItem,
  type Sentence,
  type TemplateId,
} from '@soro/content-schema';
import { normalize } from '../normalize/index.ts';
import type { LanguageProfile } from '../profile/index.ts';
import type { Result } from '../result.ts';
import { fnv1a64 } from './hash.ts';

/** The template versions this code makes. A version not passed in as approved is refused. */
export const TEMPLATE_CODE_VERSIONS: Readonly<Record<TemplateId, number>> = Object.fromEntries(
  TEMPLATE_IDS.map((t) => [t, 1]),
) as Record<TemplateId, number>;

/** Options in a `choose` exercise: the answer and two distractors. */
export const CHOOSE_OPTIONS = 3;
/** Extra tiles a word bank may add that belong to no accepted answer. */
export const WORD_BANK_EXTRA_TILES = 2;
/** A word bank needs at least this many tiles on the side being built (data-model.md). */
export const WORD_BANK_MIN_TILES = 3;

export type GenerateSource =
  { kind: 'sentence'; sentence: Sentence } | { kind: 'item'; item: LearningItem };

export type GenerateArgs = {
  lessonId: string;
  /** In teaching order. */
  sources: readonly GenerateSource[];
  /** Approved template versions only (`content/templates/templates.json`). */
  templates: readonly { templateId: TemplateId; version: number }[];
  /** Approved learning items that distractors may come from. */
  pool: readonly LearningItem[];
  /** Approved, non-withdrawn text items only. */
  texts: Readonly<Record<string, string>>;
  /** Target text item → its approved audio item (FR-082). */
  clips: Readonly<Record<string, string>>;
  profiles: { target: LanguageProfile; base: LanguageProfile };
  /** False when the target bundle's tts.json provider is "none" (FR-010, T234). */
  audio: boolean;
  /** Tests only: replaces the ID hash, to force a collision. */
  hashIds?: (key: string) => string;
};

export type GenerateErrorCode =
  | 'TEMPLATE_NOT_APPROVED'
  | 'ITEM_NOT_APPROVED'
  | 'SENTENCE_NOT_READY'
  | 'NOT_ENOUGH_DISTRACTORS'
  | 'NOT_ENOUGH_SOURCES'
  | 'NOT_ENOUGH_RECYCLING'
  | 'SPEAKING_DEPENDENT'
  | 'ID_COLLISION';

export type GenerateError = {
  code: GenerateErrorCode;
  templateId?: string;
  sentenceId?: string;
  learningItemId?: string;
  itemId?: string;
  exerciseId?: string;
};

type Side = 'target' | 'base';
type Answer = { text: string; itemId: string };

/** Text as answers and distractors are compared: NFC, lower case, no punctuation, one space. */
export const comparableText = (s: string): string =>
  normalize(s).toLowerCase().replace(/\p{P}/gu, '').replace(/\s+/gu, ' ').trim();

/** A source's ID and what it is made of, whatever its kind. */
type Unit = {
  key: string;
  sentenceId?: string;
  learningItemIds: string[];
  /** Kind for distractors: `sentence`, or the learning item's kind. */
  kind: string;
  /** The text items shown as the prompt on each side. */
  prompt: Record<Side, string>;
  /** Every approved answer on each side, main first (T254). */
  answerIds: Record<Side, string[]>;
  tiles?: Record<Side, string[]>;
};

function unitOf(source: GenerateSource): Unit | undefined {
  if (source.kind === 'sentence') {
    const s = source.sentence;
    return {
      key: s.sentenceId,
      sentenceId: s.sentenceId,
      learningItemIds: [...s.learningItemIds],
      kind: 'sentence',
      prompt: { target: s.targetItemId, base: s.meaningItemId },
      answerIds: {
        target: [s.targetItemId, ...s.acceptedTargetItemIds],
        base: [s.meaningItemId, ...s.acceptedMeaningItemIds],
      },
      tiles: { target: [...s.targetTileItemIds], base: [...s.baseTileItemIds] },
    };
  }
  const i = source.item;
  // A learning item with no form (a grammar point) is taught through sentences, not alone.
  if (i.formItemIds.length === 0) return undefined;
  return {
    key: i.learningItemId,
    learningItemIds: [i.learningItemId],
    kind: i.kind,
    prompt: { target: i.formItemIds[0]!, base: i.meaningItemId },
    answerIds: {
      target: [...i.formItemIds],
      base: [i.meaningItemId, ...(i.acceptedMeaningItemIds ?? [])],
    },
  };
}

/** Every text item a unit shows, for the approval check. */
const unitItemIds = (u: Unit) => [
  ...u.answerIds.target,
  ...u.answerIds.base,
  ...(u.tiles ? [...u.tiles.target, ...u.tiles.base] : []),
];

export function generateExercises(args: GenerateArgs): Result<Exercise[], GenerateError[]> {
  const errors: GenerateError[] = [];

  // 1. Templates: only those passed in are used, and each must be the version this code makes.
  const enabled = new Set<TemplateId>();
  for (const t of args.templates) {
    if (TEMPLATE_CODE_VERSIONS[t.templateId] !== t.version) {
      errors.push({ code: 'TEMPLATE_NOT_APPROVED', templateId: t.templateId });
    } else enabled.add(t.templateId);
  }
  if (errors.length) return { ok: false, error: errors };

  // 2. Every item a source or a pool item shows must be approved (in `texts`): an error, never a gap.
  const has = (id: string) => Object.hasOwn(args.texts, id);
  const text = (id: string) => args.texts[id]!;
  const units: Unit[] = [];
  for (const source of args.sources) {
    const u = unitOf(source);
    if (!u) continue;
    for (const itemId of new Set(unitItemIds(u))) {
      if (has(itemId)) continue;
      errors.push(
        u.sentenceId
          ? { code: 'SENTENCE_NOT_READY', sentenceId: u.sentenceId, itemId }
          : { code: 'ITEM_NOT_APPROVED', learningItemId: u.key, itemId },
      );
    }
    if (args.audio && enabled.has('listenAndType') && !Object.hasOwn(args.clips, u.prompt.target)) {
      errors.push({
        code: 'ITEM_NOT_APPROVED',
        itemId: u.prompt.target,
        templateId: 'listenAndType',
      });
    }
    units.push(u);
  }
  const poolUnits: Unit[] = [];
  for (const item of [...args.pool].sort((a, b) => cmp(a.learningItemId, b.learningItemId))) {
    const u = unitOf({ kind: 'item', item });
    if (!u) continue;
    for (const itemId of new Set(unitItemIds(u))) {
      if (!has(itemId)) errors.push({ code: 'ITEM_NOT_APPROVED', learningItemId: u.key, itemId });
    }
    poolUnits.push(u);
  }
  if (errors.length) return { ok: false, error: errors };

  const hashIds = args.hashIds ?? fnv1a64;
  const rank = (key: string, id: string) => fnv1a64(`${key}\u0000${id}`);
  const byRank = (key: string) => (a: string, b: string) => cmp(rank(key, a), rank(key, b));

  /** Approved answers for a side, de-duplicated after normalisation, main first (T254). */
  const answers = (u: Unit, side: Side): Answer[] => {
    const seen = new Set<string>();
    const out: Answer[] = [];
    for (const itemId of u.answerIds[side]) {
      const k = comparableText(text(itemId));
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ text: text(itemId), itemId });
    }
    return out;
  };
  const answerTexts = (u: Unit, side: Side) =>
    new Set(u.answerIds[side].map((id) => comparableText(text(id))));

  // 3. IDs: `<lessonId>.<templateId>.<hash>`, the hash over the source IDs in order and how many
  // times this lesson already used the template on them.
  const uses = new Map<string, number>();
  const idFor = (templateId: TemplateId, sourceIds: readonly string[], variant = '') => {
    const useKey = `${templateId}\u0000${sourceIds.join('\u001f')}\u0000${variant}`;
    const n = uses.get(useKey) ?? 0;
    uses.set(useKey, n + 1);
    const key = `${sourceIds.join('\u001f')}\u001e${n}${variant ? `\u001e${variant}` : ''}`;
    return `${args.lessonId}.${templateId}.${hashIds(key)}`;
  };

  const make = (
    templateId: TemplateId,
    u: { sentenceId?: string; learningItemIds: string[] },
    e: Omit<Exercise, 'modality' | 'dependsOnItemIds' | 'practises' | 'introduces' | 'generated'>,
  ): Exercise => {
    const core = { ...e, optionItemIds: e.optionItemIds ?? [] };
    const refs = [...new Set(exerciseItemRefs(core))];
    return {
      exerciseId: e.exerciseId,
      type: e.type,
      ...(e.direction ? { direction: e.direction } : {}),
      modality: modalityOf(e.type),
      promptItemIds: e.promptItemIds,
      optionItemIds: core.optionItemIds,
      accepted: e.accepted,
      ...(e.accessibleAlternative ? { accessibleAlternative: e.accessibleAlternative } : {}),
      ...(e.replacementExerciseId ? { replacementExerciseId: e.replacementExerciseId } : {}),
      dependsOnItemIds: refs,
      practises: [...u.learningItemIds],
      introduces: [],
      generated: {
        templateId,
        templateVersion: TEMPLATE_CODE_VERSIONS[templateId],
        ...(u.sentenceId ? { sentenceId: u.sentenceId } : {}),
        learningItemIds: [...u.learningItemIds],
      },
    };
  };

  /** Distractors for a choose prompt: approved items of the same kind whose text is no accepted
   * answer and whose accepted meanings share none with the source's. */
  const distractors = (u: Unit, side: Side, key: string): string[] | undefined => {
    const candidates = (
      u.kind === 'sentence' ? units.filter((x) => x.kind === 'sentence') : poolUnits
    ).filter((c) => c.kind === u.kind && c.key !== u.key);
    const own = answerTexts(u, side);
    const ownMeanings = answerTexts(u, 'base');
    const chosen: string[] = [];
    const chosenTexts = new Set<string>();
    const byId = new Map(candidates.map((c) => [c.prompt[side], c]));
    for (const id of [...byId.keys()].sort(byRank(key))) {
      const c = byId.get(id)!;
      const t = comparableText(text(id));
      if (own.has(t) || chosenTexts.has(t)) continue;
      if ([...answerTexts(c, side)].some((x) => own.has(x))) continue;
      if ([...answerTexts(c, 'base')].some((x) => ownMeanings.has(x))) continue;
      chosen.push(id);
      chosenTexts.add(t);
      if (chosen.length === CHOOSE_OPTIONS - 1) return chosen;
    }
    return undefined;
  };

  const choose = (u: Unit, toSide: Side): Exercise | GenerateError => {
    const templateId: TemplateId = toSide === 'base' ? 'chooseToBase' : 'chooseToTarget';
    const fromSide: Side = toSide === 'base' ? 'target' : 'base';
    const exerciseId = idFor(templateId, [u.key]);
    const correct = u.prompt[toSide];
    const others = distractors(u, toSide, exerciseId);
    if (!others) return { code: 'NOT_ENOUGH_DISTRACTORS', templateId, exerciseId };
    return make(templateId, u, {
      exerciseId,
      type: 'chooseTranslation',
      direction: toSide === 'base' ? 'targetToBase' : 'baseToTarget',
      promptItemIds: [u.prompt[fromSide]],
      optionItemIds: [correct, ...others].sort(byRank(`${exerciseId}\u0000options`)),
      accepted: [{ text: text(correct), itemId: correct }],
    });
  };

  const extraTiles = (u: Unit, side: Side, key: string): string[] => {
    const own = new Set(u.tiles![side].map((id) => comparableText(text(id))));
    const pool = new Set<string>();
    for (const x of units)
      if (x.tiles && x.key !== u.key) x.tiles[side].forEach((t) => pool.add(t));
    if (side === 'target') for (const p of poolUnits) pool.add(p.prompt.target);
    const out: string[] = [];
    const texts = new Set<string>();
    for (const id of [...pool].sort(byRank(key))) {
      const t = comparableText(text(id));
      if (own.has(t) || texts.has(t)) continue;
      out.push(id);
      texts.add(t);
      if (out.length === WORD_BANK_EXTRA_TILES) break;
    }
    return out;
  };

  const out: Exercise[] = [];
  const failures: GenerateError[] = [];
  const add = (r: Exercise | GenerateError | undefined) => {
    if (!r) return;
    if ('code' in r) failures.push(r);
    else out.push(r);
  };
  const isPhraseOrSentence = (u: Unit) => u.kind === 'sentence' || u.kind === 'phrase';

  // 4. One exercise per applicable template, source by source, templates in a fixed order.
  for (const u of units) {
    for (const templateId of TEMPLATE_IDS) {
      if (!enabled.has(templateId)) continue;
      switch (templateId) {
        case 'translateToBase':
        case 'translateToTarget': {
          if (!isPhraseOrSentence(u)) break;
          const to: Side = templateId === 'translateToBase' ? 'base' : 'target';
          const from: Side = to === 'base' ? 'target' : 'base';
          add(
            make(templateId, u, {
              exerciseId: idFor(templateId, [u.key]),
              type: TEMPLATE_EXERCISE_TYPES[templateId],
              direction: to === 'base' ? 'targetToBase' : 'baseToTarget',
              promptItemIds: [u.prompt[from]],
              optionItemIds: [],
              accepted: answers(u, to),
            }),
          );
          break;
        }
        case 'wordBankToBase':
        case 'wordBankToTarget': {
          if (!u.tiles) break;
          const to: Side = templateId === 'wordBankToBase' ? 'base' : 'target';
          const from: Side = to === 'base' ? 'target' : 'base';
          if (u.tiles[to].length < WORD_BANK_MIN_TILES) {
            // Too few tiles: the choose template in the same direction, from the same sentence.
            const fallback: TemplateId = to === 'base' ? 'chooseToBase' : 'chooseToTarget';
            if (enabled.has(fallback)) add(choose(u, to));
            break;
          }
          const exerciseId = idFor(templateId, [u.key]);
          add(
            make(templateId, u, {
              exerciseId,
              type: 'wordBankBuild',
              direction: to === 'base' ? 'targetToBase' : 'baseToTarget',
              promptItemIds: [u.prompt[from]],
              optionItemIds: [...u.tiles[to], ...extraTiles(u, to, exerciseId)].sort(
                byRank(`${exerciseId}\u0000tiles`),
              ),
              accepted: answers(u, to),
            }),
          );
          break;
        }
        case 'listenAndType': {
          if (!args.audio) break;
          add(
            make(templateId, u, {
              exerciseId: idFor(templateId, [u.key]),
              type: 'typeWhatYouHear',
              promptItemIds: [args.clips[u.prompt.target]!],
              optionItemIds: [],
              accepted: answers(u, 'target'),
              accessibleAlternative: { kind: 'text', itemId: u.prompt.base },
            }),
          );
          break;
        }
        case 'speak': {
          if (!isPhraseOrSentence(u)) break;
          const exerciseId = idFor(templateId, [u.key]);
          const replacementId = idFor(templateId, [u.key], 'replacement');
          add(
            make(templateId, u, {
              exerciseId,
              type: 'readAloud',
              promptItemIds: [u.prompt.target],
              optionItemIds: [],
              accepted: answers(u, 'target'),
              replacementExerciseId: replacementId,
            }),
          );
          // The non-speaking replacement over the same source (FR-032, FR-096).
          add(
            make(templateId, u, {
              exerciseId: replacementId,
              type: 'typeTranslation',
              direction: 'baseToTarget',
              promptItemIds: [u.prompt.base],
              optionItemIds: [],
              accepted: answers(u, 'target'),
            }),
          );
          break;
        }
        case 'chooseToBase':
        case 'chooseToTarget':
          add(choose(u, templateId === 'chooseToBase' ? 'base' : 'target'));
          break;
        case 'matchPairs':
          break; // after the loop: its sources are groups of the lesson's items
      }
    }
  }

  // 5. matchPairs: the lesson's items in teaching order, in groups of 5; a last group of under 4
  // joins the one before, or is left out when the lesson has under 4.
  if (enabled.has('matchPairs')) {
    const items = units.filter((u) => u.kind !== 'sentence');
    const groups: Unit[][] = [];
    for (let i = 0; i < items.length; i += 5) groups.push(items.slice(i, i + 5));
    const last = groups.at(-1);
    if (last && last.length < 4) {
      groups.pop();
      if (groups.length) groups[groups.length - 1]!.push(...last);
    }
    for (const g of groups) {
      const ids = g.map((u) => u.key);
      const exerciseId = idFor('matchPairs', ids);
      add(
        make(
          'matchPairs',
          { learningItemIds: ids },
          {
            exerciseId,
            type: 'matchPairs',
            promptItemIds: g.map((u) => u.prompt.base),
            optionItemIds: g.map((u) => u.prompt.target).sort(byRank(`${exerciseId}\u0000options`)),
            accepted: g.map((u) => ({ text: text(u.prompt.target), itemId: u.prompt.target })),
          },
        ),
      );
    }
  }
  if (failures.length) return { ok: false, error: failures };

  // 6. Two exercises with one ID fail generation; they are never renamed.
  const seen = new Set<string>();
  for (const e of out) {
    if (seen.has(e.exerciseId)) failures.push({ code: 'ID_COLLISION', exerciseId: e.exerciseId });
    seen.add(e.exerciseId);
  }
  if (failures.length) return { ok: false, error: dedupe(failures) };
  return { ok: true, value: out };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const dedupe = (list: GenerateError[]) => {
  const keys = new Set<string>();
  return list.filter((e) => {
    const k = JSON.stringify(e);
    if (keys.has(k)) return false;
    keys.add(k);
    return true;
  });
};
