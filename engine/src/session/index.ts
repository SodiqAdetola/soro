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
// Modality skips (T106; FR-027, FR-028, FR-032): `skipModality('listening')` ("can't listen
// now") and `listeningEnabled: false` remove listening exercises and present audio-dependent
// speaking exercises as their declared replacements (modality.ts). Skipped modalities are saved
// in the state and re-applied on restore. Speech availability (T116; speaking.ts):
// `speechSource: "none"` and `speakingEnabled: false` skip speaking from the start, and
// `speechUnavailable()` skips it for the rest of the attempt, by the same modality rules. Withdrawn content (T079) is skipped on
// creation, on restore and after a replacement, so a withdrawal that arrives while an attempt is
// saved still applies when it resumes.
import type { Exercise, Lesson, Modality } from '@soro/content-schema';
import type { Result } from '../result.ts';
import type { Outcome } from '../validate/index.ts';
import { applyModalitySkips } from './modality.ts';
import { modalitiesOff, type SpeakingOptions } from './speaking.ts';
import { withdrawnExerciseIds } from './withdrawn.ts';

/** Why the runner skips one exercise: its media failed to load, its content was withdrawn, or
 * the learner took the exercise's accessible "skip" alternative (FR-032). */
export type ExerciseSkipReason = 'mediaFailure' | 'withdrawn' | 'alternative';
/** Every reason recorded in `skipped`. `modality`: removed by a modality skip; `replaced`:
 * presented as its replacement exercise instead (FR-027, FR-028, FR-032). */
export type SkipReason = ExerciseSkipReason | 'modality' | 'replaced';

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
  /** Exercise IDs answered incorrectly at least once in this attempt, so a retry can be marked
   * "Missed earlier" (FR-021; T235). Absent in older states, which read as empty. */
  missed?: string[];
};

export type SessionOptions = SpeakingOptions & {
  /** Items with any non-skipped recorded outcome on this device (FR-071; T203). */
  seenLearningItemIds?: Iterable<string>;
  /** Items withdrawn on this device (FR-013; T079). Exercises that depend on them are skipped
   * with reason `withdrawn`. */
  withdrawnItemIds?: Iterable<string>;
  /** The listening setting (FR-028). False skips listening as "can't listen now" does, from the
   * start of the attempt. Defaults to true. */
  listeningEnabled?: boolean;
  /** For a pool lesson (review, sectionReview, jumpAhead), the selected exercise IDs (T273);
   * they may come from other packs, so `exercises` must include them. Ignored for core lessons. */
  queue?: readonly string[];
};

export type RestoreError = 'invalidState' | 'lessonMismatch';

export interface Session {
  /** The current exercise, or null when the lesson is complete. */
  next(): Exercise | null;
  /** Learning items to mark as new on this exercise, with their meaning shown (FR-071): its
   * `introduces`, plus any item it practises that is neither seen on this device nor shown
   * earlier in this attempt (the fallback when an introduction was skipped). */
  newItems(exerciseId: string): string[];
  /** True when the exercise was answered incorrectly earlier in this attempt, so it is being
   * retried (FR-021; T235). */
  missedEarlier(exerciseId: string): boolean;
  /** Records the outcome for the current exercise. Throws if `exerciseId` is not current. */
  submit(exerciseId: string, outcome: Outcome): Session;
  /** Removes every queued copy of the exercise, without penalty. */
  skipExercise(exerciseId: string, reason: ExerciseSkipReason): Session;
  /** Skips the rest of a modality for this attempt, without penalty (FR-027). With listening
   * skipped, audio-dependent speaking exercises are presented as their replacements (FR-032). */
  skipModality(modality: Modality): Session;
  /** Speech checking is unavailable, or the learner chose "can't speak now": the same as
   * `skipModality('speaking')` for the rest of the attempt (FR-025, FR-027). */
  speechUnavailable(): Session;
  isComplete(): boolean;
  /** done: exercises answered correctly; total: done plus the distinct exercises still queued. */
  progress(): { done: number; total: number };
  serialize(): AttemptState;
}

type Catalogue = ReadonlyMap<string, Exercise>;

type Env = {
  catalogue: Catalogue;
  /** A jump-ahead test never re-queues and shows no new items (FR-102). */
  jumpAhead: boolean;
  /** Items with a recorded outcome on this device (FR-071). */
  seenOnDevice: ReadonlySet<string>;
  /** Exercises that depend on a withdrawn item (FR-013). */
  withdrawn: ReadonlySet<string>;
};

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
    missed: [...(s.missed ?? [])],
  };
}

/** Applies the skipped modalities, then skips withdrawn exercises (including a withdrawn
 * replacement). Idempotent, so it runs on every creation, restore and modality skip. */
function normalise(state: AttemptState, env: Env): AttemptState {
  const s = cloneState(state);
  const { queue, skips } = applyModalitySkips(
    s.queue,
    s.answered,
    env.catalogue,
    s.skippedModalities,
  );
  s.queue = queue;
  s.skipped.push(...skips);
  for (const id of new Set(s.queue)) {
    if (!env.withdrawn.has(id)) continue;
    s.queue = s.queue.filter((q) => q !== id);
    s.skipped.push({ exerciseId: id, reason: 'withdrawn' });
  }
  return s;
}

function makeSession(state: AttemptState, env: Env): Session {
  const { catalogue, seenOnDevice } = env;
  const frozen = cloneState(state);
  const head = () => frozen.queue[0];
  const make = (s: AttemptState) => makeSession(s, env);
  const session: Session = {
    next: () => {
      const id = head();
      return id === undefined ? null : catalogue.get(id)!;
    },
    newItems: (exerciseId) => {
      const e = catalogue.get(exerciseId);
      if (!e || env.jumpAhead) return [];
      const shown = new Set(frozen.seenItems);
      const fallback = e.practises.filter(
        (id) => !e.introduces.includes(id) && !seenOnDevice.has(id) && !shown.has(id),
      );
      return [...new Set([...e.introduces, ...fallback])];
    },
    missedEarlier: (exerciseId) => !env.jumpAhead && frozen.missed!.includes(exerciseId),
    submit: (exerciseId, outcome) => {
      if (head() !== exerciseId) {
        throw new Error(`submit: ${exerciseId} is not the current exercise (${head() ?? 'none'})`);
      }
      const s = cloneState(frozen);
      s.queue.shift();
      s.position += 1;
      if (outcome === 'incorrect') {
        if (!env.jumpAhead) s.queue.push(exerciseId);
        if (!s.missed!.includes(exerciseId)) s.missed!.push(exerciseId);
      } else if (!s.answered.includes(exerciseId)) s.answered.push(exerciseId);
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
    skipModality: (modality) => {
      if (frozen.skippedModalities.includes(modality)) return session;
      const s = cloneState(frozen);
      s.skippedModalities.push(modality);
      return make(normalise(s, env));
    },
    speechUnavailable: () => session.skipModality('speaking'),
    isComplete: () => frozen.queue.length === 0,
    progress: () => ({
      done: frozen.answered.length,
      total: frozen.answered.length + new Set(frozen.queue).size,
    }),
    serialize: () => cloneState(frozen),
  };
  return Object.freeze(session);
}

function catalogueOf(exercises: readonly Exercise[]): Catalogue {
  return new Map(exercises.map((e) => [e.exerciseId, e]));
}

function envOf(
  lesson: Lesson,
  catalogue: Catalogue,
  exercises: readonly Exercise[],
  opts: SessionOptions,
): Env {
  return {
    catalogue,
    jumpAhead: lesson.kind === 'jumpAhead',
    seenOnDevice: new Set(opts.seenLearningItemIds ?? []),
    withdrawn: withdrawnExerciseIds(exercises, new Set(opts.withdrawnItemIds ?? [])),
  };
}

/** The saved modalities plus any the options turn off. */
function withSettings(state: AttemptState, opts: SessionOptions): AttemptState {
  const added = modalitiesOff(opts).filter((m) => !state.skippedModalities.includes(m));
  if (added.length === 0) return state;
  return { ...state, skippedModalities: [...state.skippedModalities, ...added] };
}

/** Starts a new attempt at `lesson`. `exercises` must include every exercise the lesson names. */
export function createLessonSession(
  lesson: Lesson,
  exercises: readonly Exercise[],
  opts: SessionOptions = {},
): Session {
  const catalogue = catalogueOf(exercises);
  const pool = lesson.kind !== undefined && lesson.kind !== 'core';
  const queue = pool && opts.queue ? [...opts.queue] : [...lesson.exerciseIds];
  for (const id of queue) {
    if (!catalogue.has(id)) throw new Error(`createLessonSession: exercise ${id} was not supplied`);
  }
  const env = envOf(lesson, catalogue, exercises, opts);
  const state: AttemptState = {
    v: 1,
    lessonId: lesson.lessonId,
    queue,
    answered: [],
    skipped: [],
    skippedModalities: [],
    position: 0,
    seenItems: [],
    missed: [],
  };
  return makeSession(normalise(withSettings(state, opts), env), env);
}

const SKIP_REASONS: ReadonlySet<string> = new Set<SkipReason>([
  'mediaFailure',
  'withdrawn',
  'alternative',
  'modality',
  'replaced',
]);
const MODALITIES: ReadonlySet<string> = new Set<Modality>(['readWrite', 'listening', 'speaking']);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

function parseState(raw: unknown): AttemptState | undefined {
  if (!isObject(raw) || raw.v !== 1 || typeof raw.lessonId !== 'string') return undefined;
  const { queue, answered, skipped, skippedModalities, position, seenItems, missed } = raw;
  if (!isStringArray(queue) || !isStringArray(answered)) return undefined;
  if (seenItems !== undefined && !isStringArray(seenItems)) return undefined;
  if (missed !== undefined && !isStringArray(missed)) return undefined;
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
    missed: missed ? [...missed] : [],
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
  const env = envOf(lesson, catalogue, exercises, opts);
  return { ok: true, value: makeSession(normalise(withSettings(state, opts), env), env) };
}
