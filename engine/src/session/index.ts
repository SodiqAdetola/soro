// The lesson session (contracts/engine-api.md "Lesson runner"; data-model.md "Lesson attempt
// state machine"; FR-021, FR-029).
//
//   inProgress: answer correct | acceptedWithDifferences → remove from queue
//               answer incorrect                         → re-append to queue end
//               skip (media failure, withdrawn)          → remove (skipped)
//               queue empty                              → complete
//
// The queue only shrinks or repeats exercises answered incorrectly, so a lesson always completes,
// whatever is skipped (FR-029). Sessions are immutable: every transition returns a new session.
// Modality skips and replacements (skipModality, speechUnavailable, the creation options) are
// added by T106 and T116; `skippedModalities` is already part of the saved state. Withdrawn
// content (T079) is skipped on creation and on restore, so a withdrawal that arrives while an
// attempt is saved still applies when it resumes.
import type { Exercise, Lesson, Modality } from '@soro/content-schema';
import type { Result } from '../result.ts';
import type { Outcome } from '../validate/index.ts';
import { withdrawnExerciseIds } from './withdrawn.ts';

export type SkipReason = 'mediaFailure' | 'withdrawn';

/** The saved state of a lesson attempt, persisted after every answer (FR-036). Plain JSON. */
export type AttemptState = {
  v: 1;
  lessonId: string;
  /** Exercise IDs still to answer; the head is the current exercise. */
  queue: string[];
  /** Exercise IDs answered correctly (or accepted with differences), in the order answered. */
  answered: string[];
  skipped: { exerciseId: string; reason: SkipReason }[];
  skippedModalities: Modality[];
  /** Number of answers submitted so far, including incorrect ones. */
  position: number;
  /** Learning items this attempt has shown: everything practised by an answered exercise,
   * correct or not (FR-071). Absent in states saved before T202, which read as empty. */
  seenItems?: string[];
};

export type SessionOptions = {
  /** Items with any non-skipped recorded outcome on this device (FR-071; T203). */
  seenLearningItemIds?: Iterable<string>;
  /** Items withdrawn on this device (FR-013; T079). Exercises that depend on them are skipped
   * with reason `withdrawn`. */
  withdrawnItemIds?: Iterable<string>;
};

export type RestoreError = 'invalidState' | 'lessonMismatch';

export interface Session {
  /** The current exercise, or null when the lesson is complete. */
  next(): Exercise | null;
  /** Learning items to mark as new on this exercise, with their meaning shown (FR-071): its
   * `introduces`, plus any item it practises that is neither seen on this device nor shown
   * earlier in this attempt (the fallback when an introduction was skipped). */
  newItems(exerciseId: string): string[];
  /** Records the outcome for the current exercise. Throws if `exerciseId` is not current. */
  submit(exerciseId: string, outcome: Outcome): Session;
  /** Removes every queued copy of the exercise, without penalty. */
  skipExercise(exerciseId: string, reason: SkipReason): Session;
  isComplete(): boolean;
  /** done: exercises answered correctly; total: done plus the distinct exercises still queued. */
  progress(): { done: number; total: number };
  serialize(): AttemptState;
}

type Catalogue = ReadonlyMap<string, Exercise>;

function cloneState(s: AttemptState): AttemptState {
  return {
    v: 1,
    lessonId: s.lessonId,
    queue: [...s.queue],
    answered: [...s.answered],
    skipped: s.skipped.map((x) => ({ ...x })),
    skippedModalities: [...s.skippedModalities],
    position: s.position,
    seenItems: [...(s.seenItems ?? [])],
  };
}

function makeSession(
  state: AttemptState,
  catalogue: Catalogue,
  seenOnDevice: ReadonlySet<string>,
): Session {
  const frozen = cloneState(state);
  const head = () => frozen.queue[0];
  const make = (s: AttemptState) => makeSession(s, catalogue, seenOnDevice);
  const session: Session = {
    next: () => {
      const id = head();
      return id === undefined ? null : catalogue.get(id)!;
    },
    newItems: (exerciseId) => {
      const e = catalogue.get(exerciseId);
      if (!e) return [];
      const shown = new Set(frozen.seenItems);
      const fallback = e.practises.filter(
        (id) => !e.introduces.includes(id) && !seenOnDevice.has(id) && !shown.has(id),
      );
      return [...new Set([...e.introduces, ...fallback])];
    },
    submit: (exerciseId, outcome) => {
      if (head() !== exerciseId) {
        throw new Error(`submit: ${exerciseId} is not the current exercise (${head() ?? 'none'})`);
      }
      const s = cloneState(frozen);
      s.queue.shift();
      s.position += 1;
      if (outcome === 'incorrect') s.queue.push(exerciseId);
      else if (!s.answered.includes(exerciseId)) s.answered.push(exerciseId);
      const practised = catalogue.get(exerciseId)!.practises;
      s.seenItems = [...new Set([...s.seenItems!, ...practised])];
      return make(s);
    },
    skipExercise: (exerciseId, reason) => {
      if (!frozen.queue.includes(exerciseId)) return session;
      const s = cloneState(frozen);
      s.queue = s.queue.filter((id) => id !== exerciseId);
      s.skipped.push({ exerciseId, reason });
      return make(s);
    },
    isComplete: () => frozen.queue.length === 0,
    progress: () => ({
      done: frozen.answered.length,
      total: frozen.answered.length + new Set(frozen.queue).size,
    }),
    serialize: () => cloneState(frozen),
  };
  return Object.freeze(session);
}

/** Skips every queued exercise that depends on a withdrawn item. */
function skipWithdrawn(
  session: Session,
  exercises: readonly Exercise[],
  opts: SessionOptions,
): Session {
  let s = session;
  const queued = new Set(s.serialize().queue);
  for (const id of withdrawnExerciseIds(exercises, new Set(opts.withdrawnItemIds ?? []))) {
    if (queued.has(id)) s = s.skipExercise(id, 'withdrawn');
  }
  return s;
}

function catalogueOf(exercises: readonly Exercise[]): Catalogue {
  return new Map(exercises.map((e) => [e.exerciseId, e]));
}

/** Starts a new attempt at `lesson`. `exercises` must include every exercise the lesson names. */
export function createLessonSession(
  lesson: Lesson,
  exercises: readonly Exercise[],
  opts: SessionOptions = {},
): Session {
  const catalogue = catalogueOf(exercises);
  for (const id of lesson.exerciseIds) {
    if (!catalogue.has(id)) throw new Error(`createLessonSession: exercise ${id} was not supplied`);
  }
  const session = makeSession(
    {
      v: 1,
      lessonId: lesson.lessonId,
      queue: [...lesson.exerciseIds],
      answered: [],
      skipped: [],
      skippedModalities: [],
      position: 0,
      seenItems: [],
    },
    catalogue,
    new Set(opts.seenLearningItemIds ?? []),
  );
  return skipWithdrawn(session, exercises, opts);
}

const SKIP_REASONS: ReadonlySet<string> = new Set<SkipReason>(['mediaFailure', 'withdrawn']);
const MODALITIES: ReadonlySet<string> = new Set<Modality>(['readWrite', 'listening', 'speaking']);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

function parseState(raw: unknown): AttemptState | undefined {
  if (!isObject(raw) || raw.v !== 1 || typeof raw.lessonId !== 'string') return undefined;
  const { queue, answered, skipped, skippedModalities, position, seenItems } = raw;
  if (!isStringArray(queue) || !isStringArray(answered)) return undefined;
  if (seenItems !== undefined && !isStringArray(seenItems)) return undefined;
  if (!isStringArray(skippedModalities) || !skippedModalities.every((m) => MODALITIES.has(m))) {
    return undefined;
  }
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) return undefined;
  if (
    !Array.isArray(skipped) ||
    !skipped.every(
      (x) =>
        isObject(x) &&
        typeof x.exerciseId === 'string' &&
        typeof x.reason === 'string' &&
        SKIP_REASONS.has(x.reason),
    )
  ) {
    return undefined;
  }
  return {
    v: 1,
    lessonId: raw.lessonId,
    queue,
    answered,
    skipped: (skipped as { exerciseId: string; reason: SkipReason }[]).map((x) => ({
      exerciseId: x.exerciseId,
      reason: x.reason,
    })),
    skippedModalities: skippedModalities as Modality[],
    position,
    seenItems: seenItems ? [...seenItems] : [],
  };
}

/** Resumes an attempt from a saved state (for example read back from SQLite). The state is
 * untrusted: anything malformed is `invalidState`, and a state for another lesson, or naming an
 * exercise that is not supplied, is `lessonMismatch`. */
export function restoreLessonSession(
  lesson: Lesson,
  exercises: readonly Exercise[],
  raw: unknown,
  opts: SessionOptions = {},
): Result<Session, RestoreError> {
  const state = parseState(raw);
  if (!state) return { ok: false, error: 'invalidState' };
  const catalogue = catalogueOf(exercises);
  const ids = [...state.queue, ...state.answered, ...state.skipped.map((s) => s.exerciseId)];
  if (state.lessonId !== lesson.lessonId || !ids.every((id) => catalogue.has(id))) {
    return { ok: false, error: 'lessonMismatch' };
  }
  const session = makeSession(state, catalogue, new Set(opts.seenLearningItemIds ?? []));
  return { ok: true, value: skipWithdrawn(session, exercises, opts) };
}
