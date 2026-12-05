// assembleUnit (T255; contracts/engine-api.md "Exercise generation"; FR-004, FR-071, FR-096).
// Builds a plan unit's core lessons from its approved items and sentences:
//   - the plan's target items are split over `lessonCount` lessons in plan order;
//   - each sentence goes to the first lesson in which every one of its items has been introduced;
//   - each lesson opens by introducing its new items (a `choose` from the item, or, for an item with
//     no form, a recognition exercise from a sentence that uses it), then moves from recognition to
//     recall, speaking last;
//   - each lesson has 10–15 exercises and at least 10 that are not speaking. When the approved
//     sources cannot give that, it returns NOT_ENOUGH_SOURCES, never a shorter unit.
// It also adds the unit's review pool (T272), and assembleSectionReview and assembleJumpAhead make
// the section pools. Pure and deterministic like generateExercises.
import {
  demandOf,
  RECYCLE_MIN_SHARE,
  type Exercise,
  type LearningItem,
  type Lesson,
  type Sentence,
  type TemplateId,
} from '@soro/content-schema';
import type { LanguageProfile } from '../profile/index.ts';
import type { Result } from '../result.ts';
import { generateExercises, type GenerateError, type GenerateSource } from './index.ts';

export const CORE_LESSON_MIN = 10;
export const CORE_LESSON_MAX = 15;
/** Pool limits (data-model.md `Lesson.kind`). A review node presents 10 (FR-095: 10–15). */
export const REVIEW_POOL_MAX = 60;
export const SECTION_POOL_MAX = 120;
export const REVIEW_PRESENT = 10;
/** The share of a core lesson's exercises that practise an earlier unit's item (FR-104; the same
 * constant as content-schema's RECYCLE_MIN_SHARE, which the build checks). */
const RECYCLE_SHARE = RECYCLE_MIN_SHARE;
const SPEAKING_TYPES = new Set([
  'readAloud',
  'listenRepeat',
  'speakTranslation',
  'dialogueRespond',
]);

export type AssembleArgs = {
  /** The plan unit: its ID, lesson count, target items in teaching order and recycled items. */
  unit: {
    unitId: string;
    lessonCount: number;
    targetItems: readonly string[];
    recycledItems: readonly string[];
  };
  /** The plan units before this one, in course order (FR-104): their items are the "earlier"
   * items the recycling share counts. Empty for the course's first unit. */
  earlierUnits: readonly { unitId: string; targetItems: readonly string[] }[];
  /** Approved learning items of this unit and earlier ones. */
  learningItems: readonly LearningItem[];
  /** The unit's approved sentences. */
  sentences: readonly Sentence[];
  templates: readonly { templateId: TemplateId; version: number }[];
  pool: readonly LearningItem[];
  texts: Readonly<Record<string, string>>;
  clips: Readonly<Record<string, string>>;
  profiles: { target: LanguageProfile; base: LanguageProfile };
  audio: boolean;
};

export type AssembleError = GenerateError & { lessonId?: string };

export type AssembledUnit = {
  lessons: Lesson[];
  /** Every exercise, including speaking replacements (which are in no lesson's list). */
  exercises: Exercise[];
  /** Every tile item the sentences use, for the pack. */
  tiles: string[];
};

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function assembleUnit(args: AssembleArgs): Result<AssembledUnit, AssembleError[]> {
  const { unit } = args;
  const errors: AssembleError[] = [];
  const itemById = new Map(args.learningItems.map((li) => [li.learningItemId, li]));
  const unitItems: LearningItem[] = [];
  for (const id of unit.targetItems) {
    const li = itemById.get(id);
    if (!li) errors.push({ code: 'NOT_ENOUGH_SOURCES', learningItemId: id });
    else unitItems.push(li);
  }
  if (errors.length) return { ok: false, error: errors };
  const count = unit.lessonCount;
  if (count < 1 || unitItems.length < count) {
    return { ok: false, error: [{ code: 'NOT_ENOUGH_SOURCES' }] };
  }

  // Items over lessons in plan order, as evenly as possible (earlier lessons take the extra).
  const lessonOfItem = new Map<string, number>();
  const per = Math.floor(unitItems.length / count);
  const extra = unitItems.length % count;
  let at = 0;
  const itemsByLesson: LearningItem[][] = [];
  for (let l = 0; l < count; l++) {
    const n = per + (l < extra ? 1 : 0);
    const chunk = unitItems.slice(at, at + n);
    chunk.forEach((li) => lessonOfItem.set(li.learningItemId, l));
    itemsByLesson.push(chunk);
    at += n;
  }

  // Each sentence goes to the first lesson that has introduced all of its own items. Sentences
  // that use the plan's recycled items (FR-104; T295) are placed in plan order instead: sorted by
  // the first recycled item they use, then cut into `count` consecutive runs, one per lesson, so
  // each lesson gets its share and earlier lessons reuse the plan's first items. A sentence never
  // goes before the lesson that introduces its own items.
  const sentencesByLesson: Sentence[][] = Array.from({ length: count }, () => []);
  const sorted = [...args.sentences].sort((a, b) => cmp(a.sentenceId, b.sentenceId));
  const planIndex = new Map(unit.recycledItems.map((id, i) => [id, i]));
  const firstRecycled = (s: Sentence) =>
    Math.min(...s.learningItemIds.map((id) => planIndex.get(id) ?? Infinity));
  const earliest = (s: Sentence) => {
    const own = s.learningItemIds.filter((id) => lessonOfItem.has(id));
    return own.length ? Math.max(...own.map((id) => lessonOfItem.get(id)!)) : 0;
  };
  const recyclingSentences: Sentence[] = [];
  for (const s of sorted) {
    const unknown = s.learningItemIds.filter((id) => !lessonOfItem.has(id) && !itemById.has(id));
    if (unknown.length) {
      errors.push({
        code: 'SENTENCE_NOT_READY',
        sentenceId: s.sentenceId,
        learningItemId: unknown[0]!,
      });
      continue;
    }
    if (firstRecycled(s) !== Infinity) recyclingSentences.push(s);
    else sentencesByLesson[earliest(s)]!.push(s);
  }
  const inPlanOrder = recyclingSentences
    .map((s, i) => ({ s, i, k: firstRecycled(s) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((x) => x.s);
  inPlanOrder.forEach((s, i) => {
    const run = Math.floor((i * count) / inPlanOrder.length);
    sentencesByLesson[Math.max(run, earliest(s))]!.push(s);
  });
  if (errors.length) return { ok: false, error: errors };

  const lessons: Lesson[] = [];
  const exercises: Exercise[] = [];
  const recycling = unit.recycledItems.length > 0;
  const earlierIds = new Set(args.earlierUnits.flatMap((u) => u.targetItems));
  let unitEarlier = 0;
  let unitTotal = 0;
  for (let l = 0; l < count; l++) {
    const lessonId = `${unit.unitId}.l${l + 1}`;
    const sources: GenerateSource[] = [
      ...itemsByLesson[l]!.map((item) => ({ kind: 'item' as const, item })),
      ...sentencesByLesson[l]!.map((sentence) => ({ kind: 'sentence' as const, sentence })),
    ];
    const g = generateExercises({
      lessonId,
      sources,
      templates: args.templates,
      pool: args.pool,
      texts: args.texts,
      clips: args.clips,
      profiles: args.profiles,
      audio: args.audio,
    });
    if (!g.ok) {
      errors.push(...g.error.map((e) => ({ ...e, lessonId })));
      continue;
    }
    const all = g.value;
    const replacements = new Set(
      all.flatMap((e) => (e.replacementExerciseId ? [e.replacementExerciseId] : [])),
    );
    const primaries = all.filter((e) => !replacements.has(e.exerciseId));

    // Introductions: each new item, in plan order.
    const intros: Exercise[] = [];
    const used = new Set<string>();
    for (const li of itemsByLesson[l]!) {
      const isRecognition = (e: Exercise) =>
        !used.has(e.exerciseId) && e.modality === 'readWrite' && demandOf(e.type) === 'recognition';
      const fromItem = li.formItemIds.length
        ? primaries.find(
            (e) =>
              isRecognition(e) &&
              !e.generated?.sentenceId &&
              e.generated?.templateId !== 'matchPairs' &&
              e.practises.length === 1 &&
              e.practises[0] === li.learningItemId,
          )
        : primaries.find(
            (e) =>
              isRecognition(e) &&
              e.generated?.sentenceId &&
              e.practises.includes(li.learningItemId) &&
              e.practises.every(
                (p) =>
                  p === li.learningItemId ||
                  used.has(`intro:${p}`) ||
                  !lessonOfItem.has(p) ||
                  lessonOfItem.get(p)! < l,
              ),
          );
      if (!fromItem) {
        errors.push({ code: 'NOT_ENOUGH_SOURCES', lessonId, learningItemId: li.learningItemId });
        continue;
      }
      used.add(fromItem.exerciseId);
      used.add(`intro:${li.learningItemId}`);
      const deps = new Set(fromItem.dependsOnItemIds);
      if (!Object.hasOwn(args.texts, li.meaningItemId)) {
        errors.push({
          code: 'ITEM_NOT_APPROVED',
          lessonId,
          learningItemId: li.learningItemId,
          itemId: li.meaningItemId,
        });
      }
      deps.add(li.meaningItemId);
      intros.push({ ...fromItem, introduces: [li.learningItemId], dependsOnItemIds: [...deps] });
    }

    // The rest: recognition, then recall, then speaking; generation order within each.
    const rank = (e: Exercise) =>
      SPEAKING_TYPES.has(e.type) ? 2 : demandOf(e.type) === 'recognition' ? 0 : 1;
    const rest = primaries
      .filter((e) => !used.has(e.exerciseId))
      .map((e, i) => ({ e, i }))
      .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
      .map((x) => x.e);
    // Planned recycling (FR-104, minimal placement): when the unit recycles, make sure at least
    // RECYCLE share of the lesson's slots go to exercises practising an earlier unit's item, taken
    // in the same order; the lesson keeps its recognition-to-recall order.
    const slots = Math.min(CORE_LESSON_MAX, intros.length + rest.length);
    const isEarlier = (e: Exercise) => e.practises.some((p) => earlierIds.has(p));
    const need = recycling ? Math.ceil(slots * RECYCLE_SHARE) : 0;
    // The pinned slots go round-robin over the recycled items in plan order (then any other
    // earlier item), so each recycled item the lesson's sentences use is practised.
    const byRecycled = new Map<number, Exercise[]>();
    for (const e of rest.filter(isEarlier)) {
      const k = Math.min(...e.practises.map((p) => planIndex.get(p) ?? unit.recycledItems.length));
      byRecycled.set(k, [...(byRecycled.get(k) ?? []), e]);
    }
    const queues = [...byRecycled.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => list);
    const pinned = new Set<string>();
    for (let round = 0; pinned.size < need; round++) {
      const before = pinned.size;
      for (const list of queues) {
        if (pinned.size >= need) break;
        const e = list[round];
        if (e) pinned.add(e.exerciseId);
      }
      if (pinned.size === before) break;
    }
    const free = Math.max(0, slots - intros.length - pinned.size);
    const others = rest.filter((e) => !pinned.has(e.exerciseId)).slice(0, free);
    const keep = new Set([...pinned, ...others.map((e) => e.exerciseId)]);
    const chosen = [...intros, ...rest.filter((e) => keep.has(e.exerciseId))];
    if (recycling) {
      unitEarlier += chosen.filter(isEarlier).length;
      unitTotal += chosen.length;
    }
    const nonSpeaking = chosen.filter((e) => !SPEAKING_TYPES.has(e.type)).length;
    if (
      chosen.length > CORE_LESSON_MAX ||
      chosen.length < CORE_LESSON_MIN ||
      nonSpeaking < CORE_LESSON_MIN
    ) {
      errors.push({ code: 'NOT_ENOUGH_SOURCES', lessonId });
      continue;
    }
    const keptReplacements = new Set(
      chosen.flatMap((e) => (e.replacementExerciseId ? [e.replacementExerciseId] : [])),
    );
    lessons.push({
      lessonId,
      kind: 'core',
      unitId: unit.unitId,
      order: l + 1,
      exerciseIds: chosen.map((e) => e.exerciseId),
    });
    exercises.push(...chosen, ...all.filter((e) => keptReplacements.has(e.exerciseId)));
  }
  if (errors.length) return { ok: false, error: errors };
  if (recycling && unitEarlier * 10 < unitTotal * RECYCLE_SHARE * 10) {
    return { ok: false, error: [{ code: 'NOT_ENOUGH_RECYCLING' }] };
  }

  // The review node (FR-095): a pool over the unit's own items only, from its items and the
  // sentences that use nothing else. Earlier units come back on the device, not from here.
  const ownIds = new Set(unit.targetItems);
  const review = assemblePool({
    ...args,
    lessonId: `${unit.unitId}.review`,
    items: unitItems,
    sentences: args.sentences.filter((s) => s.learningItemIds.every((id) => ownIds.has(id))),
    groups: unitItems.map((li) => [li.learningItemId]),
    max: REVIEW_POOL_MAX,
    present: REVIEW_PRESENT,
    readWriteOnly: false,
  });
  if (!review.ok) return review;
  lessons.push({
    lessonId: `${unit.unitId}.review`,
    kind: 'review',
    unitId: unit.unitId,
    order: count + 1,
    exerciseIds: review.value.exerciseIds,
    presentCount: REVIEW_PRESENT,
  });
  exercises.push(...review.value.exercises);

  const tiles = [
    ...new Set(args.sentences.flatMap((s) => [...s.targetTileItemIds, ...s.baseTileItemIds])),
  ].sort(cmp);
  return { ok: true, value: { lessons, exercises, tiles } };
}

/** What a section pool needs: AssembleArgs without the unit, plus the section and its units. */
export type SectionPoolArgs = Omit<AssembleArgs, 'unit' | 'earlierUnits'> & {
  section: { sectionId: string };
  /** The spine's sectionReview.questions or jumpAhead.questions: what the pool presents. */
  questions: number;
};
export type PlanUnitRef = { unitId: string; targetItems: readonly string[] };
export type AssembledPool = { lesson: Lesson; exercises: Exercise[] };

/** The section review node (FR-103): a pool over every item the section's units introduce, at
 * least one exercise per item, at least `questions` that are not speaking, introducing none. */
export function assembleSectionReview(
  args: SectionPoolArgs & { units: readonly PlanUnitRef[] },
): Result<AssembledPool, AssembleError[]> {
  const lessonId = `${args.section.sectionId}.review`;
  return sectionPool(args, lessonId, 'sectionReview', args.units, (ids) => ids.map((id) => [id]));
}

/** The jump-ahead test (FR-102): a pool over the items of every earlier unit, reading and writing
 * only, so a full test never depends on audio or speech, spread over the units. */
export function assembleJumpAhead(
  args: SectionPoolArgs & { earlierUnits: readonly PlanUnitRef[] },
): Result<AssembledPool, AssembleError[]> {
  const lessonId = `${args.section.sectionId}.jump`;
  return sectionPool(args, lessonId, 'jumpAhead', args.earlierUnits, () =>
    args.earlierUnits.map((u) => [...u.targetItems]),
  );
}

function sectionPool(
  args: SectionPoolArgs,
  lessonId: string,
  kind: 'sectionReview' | 'jumpAhead',
  units: readonly PlanUnitRef[],
  groupsOf: (ids: string[]) => string[][],
): Result<AssembledPool, AssembleError[]> {
  const itemById = new Map(args.learningItems.map((li) => [li.learningItemId, li]));
  const ids = units.flatMap((u) => u.targetItems);
  const missing = ids.filter((id) => !itemById.has(id));
  if (missing.length) {
    return {
      ok: false,
      error: missing.map((id) => ({ code: 'NOT_ENOUGH_SOURCES', lessonId, learningItemId: id })),
    };
  }
  const own = new Set(ids);
  const pool = assemblePool({
    ...args,
    lessonId,
    items: ids.map((id) => itemById.get(id)!),
    sentences: args.sentences.filter((s) => s.learningItemIds.every((id) => own.has(id))),
    groups: groupsOf(ids),
    max: SECTION_POOL_MAX,
    present: args.questions,
    readWriteOnly: kind === 'jumpAhead',
  });
  if (!pool.ok) return pool;
  return {
    ok: true,
    value: {
      lesson: {
        lessonId,
        kind,
        sectionId: args.section.sectionId,
        order: 1,
        exerciseIds: pool.value.exerciseIds,
        presentCount: args.questions,
      },
      exercises: pool.value.exercises,
    },
  };
}

/** Generates exercises from `items` and `sentences` under `lessonId` and chooses up to `max` of
 * them, round by round over `groups` (each group a set of learning items, in course order): each
 * round takes, for each group, the next unused exercise practising one of its items, so every group
 * is covered first and the pool spreads evenly. Within a group, reading/writing comes first, then
 * listening, then speaking, each in generation order. Fails NOT_ENOUGH_SOURCES when a group has no
 * exercise, or fewer than `present` are not speaking (or reading/writing, `readWriteOnly`). */
function assemblePool(
  args: Omit<AssembleArgs, 'unit' | 'earlierUnits' | 'learningItems' | 'sentences'> & {
    lessonId: string;
    items: readonly LearningItem[];
    sentences: readonly Sentence[];
    groups: readonly (readonly string[])[];
    max: number;
    present: number;
    readWriteOnly: boolean;
  },
): Result<{ exerciseIds: string[]; exercises: Exercise[] }, AssembleError[]> {
  const { lessonId } = args;
  const sorted = [...args.sentences].sort((a, b) => cmp(a.sentenceId, b.sentenceId));
  const g = generateExercises({
    lessonId,
    sources: [
      ...args.items.map((item) => ({ kind: 'item' as const, item })),
      ...sorted.map((sentence) => ({ kind: 'sentence' as const, sentence })),
    ],
    templates: args.templates,
    pool: args.pool,
    texts: args.texts,
    clips: args.clips,
    profiles: args.profiles,
    audio: args.audio,
  });
  if (!g.ok) return { ok: false, error: g.error.map((e) => ({ ...e, lessonId })) };
  const all = g.value;
  const replacements = new Set(
    all.flatMap((e) => (e.replacementExerciseId ? [e.replacementExerciseId] : [])),
  );
  const rank = (e: Exercise) =>
    e.modality === 'readWrite' ? 0 : e.modality === 'listening' ? 1 : 2;
  const candidates = all
    .filter((e) => !replacements.has(e.exerciseId))
    .filter((e) => !args.readWriteOnly || e.modality === 'readWrite')
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
    .map((x) => ({ ...x.e, introduces: [] as string[] }));

  const chosen: Exercise[] = [];
  const used = new Set<string>();
  const errors: AssembleError[] = [];
  for (let round = 0; chosen.length < args.max; round++) {
    let progress = false;
    for (const group of args.groups) {
      if (chosen.length >= args.max) break;
      const next = candidates.find(
        (e) => !used.has(e.exerciseId) && e.practises.some((p) => group.includes(p)),
      );
      if (!next) {
        if (round === 0) {
          errors.push({ code: 'NOT_ENOUGH_SOURCES', lessonId, learningItemId: group[0]! });
        }
        continue;
      }
      used.add(next.exerciseId);
      chosen.push(next);
      progress = true;
    }
    if (!progress || errors.length) break;
  }
  const usable = chosen.filter((e) =>
    args.readWriteOnly ? e.modality === 'readWrite' : !SPEAKING_TYPES.has(e.type),
  );
  if (!errors.length && usable.length < args.present) {
    errors.push({ code: 'NOT_ENOUGH_SOURCES', lessonId });
  }
  if (errors.length) return { ok: false, error: errors };
  const kept = new Set(
    chosen.flatMap((e) => (e.replacementExerciseId ? [e.replacementExerciseId] : [])),
  );
  return {
    ok: true,
    value: {
      exerciseIds: chosen.map((e) => e.exerciseId),
      exercises: [...chosen, ...all.filter((e) => kept.has(e.exerciseId))],
    },
  };
}
