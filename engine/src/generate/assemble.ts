// assembleUnit (T255; contracts/engine-api.md "Exercise generation"; FR-004, FR-071, FR-096).
// Builds a plan unit's core lessons from its approved items and sentences:
//   - the plan's target items are split over `lessonCount` lessons in plan order;
//   - each sentence goes to the first lesson in which every one of its items has been introduced;
//   - each lesson opens by introducing its new items (a `choose` from the item, or, for an item with
//     no form, a recognition exercise from a sentence that uses it), then moves from recognition to
//     recall, speaking last;
//   - each lesson has 10–15 exercises and at least 10 that are not speaking. When the approved
//     sources cannot give that, it returns NOT_ENOUGH_SOURCES, never a shorter unit.
// Pure and deterministic like generateExercises. Review pools and planned recycling are added by
// later tasks (T272, T295).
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

  // Each sentence goes to the first lesson that has introduced all of its items. A sentence of only
  // earlier units' items is spread over the lessons by its position (T295 places recycling).
  const sentencesByLesson: Sentence[][] = Array.from({ length: count }, () => []);
  const sorted = [...args.sentences].sort((a, b) => cmp(a.sentenceId, b.sentenceId));
  let spread = 0;
  for (const s of sorted) {
    const own = s.learningItemIds.filter((id) => lessonOfItem.has(id));
    const unknown = s.learningItemIds.filter((id) => !lessonOfItem.has(id) && !itemById.has(id));
    if (unknown.length) {
      errors.push({
        code: 'SENTENCE_NOT_READY',
        sentenceId: s.sentenceId,
        learningItemId: unknown[0]!,
      });
      continue;
    }
    const l = own.length ? Math.max(...own.map((id) => lessonOfItem.get(id)!)) : spread++ % count;
    sentencesByLesson[l]!.push(s);
  }
  if (errors.length) return { ok: false, error: errors };

  const lessons: Lesson[] = [];
  const exercises: Exercise[] = [];
  const recycling = unit.recycledItems.length > 0;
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
    const isEarlier = (e: Exercise) => e.practises.some((p) => !lessonOfItem.has(p));
    const need = recycling ? Math.ceil(slots * RECYCLE_SHARE) : 0;
    const pinned = new Set(
      rest
        .filter(isEarlier)
        .slice(0, need)
        .map((e) => e.exerciseId),
    );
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

  const tiles = [
    ...new Set(args.sentences.flatMap((s) => [...s.targetTileItemIds, ...s.baseTileItemIds])),
  ].sort(cmp);
  return { ok: true, value: { lessons, exercises, tiles } };
}
