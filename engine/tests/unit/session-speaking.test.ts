// T113 (TDD): speaking in the lesson session (FR-025, FR-027, FR-028, FR-029, FR-032;
// data-model.md `Exercise.replacementExerciseId`; contracts/engine-api.md "Lesson runner").
//
// With no speech source for the language (`speechSource: "none"`), speaking turned off
// (`speakingEnabled: false`), or speech checking unavailable during the lesson
// (`speechUnavailable()`, which is also "can't speak now"), no speaking exercise is presented. A
// speaking exercise is replaced by its `replacementExerciseId` when that is not itself a speaking
// exercise; otherwise, or with no replacement, it is skipped. Nothing counts as an error, and the
// lesson still completes.
import type { Exercise, ExerciseType, Lesson } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import {
  createLessonSession,
  restoreLessonSession,
  type Session,
  type SessionOptions,
} from '../../src/index.ts';
import { makeExercise } from '../helpers/lesson.ts';

const ex = (id: string, type: ExerciseType, replacementExerciseId?: string): Exercise => ({
  ...makeExercise(id, type),
  ...(replacementExerciseId ? { replacementExerciseId } : {}),
});

const exercises: Exercise[] = [
  ex('e1', 'typeTranslation'),
  ex('e2', 'readAloud', 'r2'), // non-speaking replacement: used
  ex('e3', 'speakTranslation', 'r3'), // speaking replacement: skipped
  ex('e4', 'listenRepeat', 'r4'), // audio-dependent, speaking replacement: skipped
  ex('e5', 'dialogueRespond', 'r5'), // audio-dependent, non-speaking replacement: used
  ex('e6', 'speakTranslation'), // no replacement: skipped
  ex('e7', 'chooseTranslation'),
  ex('r2', 'typeTranslation'),
  ex('r3', 'readAloud'),
  ex('r4', 'readAloud'),
  ex('r5', 'chooseTranslation'),
];
const lesson: Lesson = {
  lessonId: 'l1',
  kind: 'core' as const,
  unitId: 'u1',
  order: 1,
  exerciseIds: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'],
};

const NO_SPEAKING = ['e1', 'r2', 'r5', 'e7'];
const SPEAKING_SKIPS = [
  { exerciseId: 'e2', reason: 'replaced' },
  { exerciseId: 'e3', reason: 'modality' },
  { exerciseId: 'e4', reason: 'modality' },
  { exerciseId: 'e5', reason: 'replaced' },
  { exerciseId: 'e6', reason: 'modality' },
];

function presented(s: Session): { ids: string[]; end: Session } {
  const ids: string[] = [];
  let guard = 0;
  while (!s.isComplete()) {
    const id = s.next()!.exerciseId;
    ids.push(id);
    s = s.submit(id, 'correct');
    if (++guard > 100) throw new Error('did not complete');
  }
  return { ids, end: s };
}

const create = (opts: SessionOptions = {}) => createLessonSession(lesson, exercises, opts);

describe('speaking available', () => {
  it('presents speaking exercises with a speech source and speaking on (the defaults)', () => {
    expect(presented(create({ speechSource: 'platform', speakingEnabled: true })).ids).toEqual(
      lesson.exerciseIds,
    );
    expect(presented(create()).ids).toEqual(lesson.exerciseIds);
  });
});

describe.each([
  ['speechSource "none" (FR-025)', { speechSource: 'none' } as SessionOptions],
  ['speaking turned off (FR-028)', { speakingEnabled: false } as SessionOptions],
])('%s', (_label, opts) => {
  it('presents no speaking exercises, replacing or skipping them', () => {
    const s = create(opts);
    expect(s.serialize().skippedModalities).toEqual(['speaking']);
    expect(s.serialize().skipped).toEqual(SPEAKING_SKIPS);
    expect(presented(s).ids).toEqual(NO_SPEAKING);
  });

  it('completes, with nothing recorded as an error (FR-029)', () => {
    const { end } = presented(create(opts));
    expect(end.isComplete()).toBe(true);
    expect(end.serialize().position).toBe(NO_SPEAKING.length);
    expect(end.progress()).toEqual({ done: NO_SPEAKING.length, total: NO_SPEAKING.length });
  });

  it('is re-applied on restore', () => {
    const saved = create().submit('e1', 'correct').serialize();
    const r = restoreLessonSession(lesson, exercises, saved, opts);
    expect(r.ok && presented(r.value).ids).toEqual(NO_SPEAKING.slice(1));
  });
});

describe('speechUnavailable(): speech checking unavailable, or "can\'t speak now" (FR-025, FR-027)', () => {
  it('replaces or skips the current and remaining speaking exercises', () => {
    const s = create({ speechSource: 'gatewayTranscribe' }).submit('e1', 'correct');
    expect(s.next()?.exerciseId).toBe('e2');
    const u = s.speechUnavailable();
    expect(u.next()?.exerciseId).toBe('r2');
    expect(presented(u).ids).toEqual(NO_SPEAKING.slice(1));
  });

  it('records skips, not errors, and leaves answered exercises alone', () => {
    const s = create().submit('e1', 'correct').submit('e2', 'correct').speechUnavailable();
    const state = s.serialize();
    expect(state.answered).toEqual(['e1', 'e2']);
    expect(state.position).toBe(2);
    expect(state.skippedModalities).toEqual(['speaking']);
    expect(state.skipped.map((x) => x.exerciseId)).toEqual(['e3', 'e4', 'e5', 'e6']);
  });

  it('a speaking exercise answered incorrectly and queued again is removed too', () => {
    const s = create().submit('e1', 'correct').submit('e2', 'incorrect').speechUnavailable();
    expect(presented(s).ids).toEqual(['r5', 'e7', 'r2']); // replaced in place, at the end
  });

  it('is idempotent, and the same as skipModality("speaking")', () => {
    const s = create().submit('e1', 'correct');
    const once = s.speechUnavailable();
    expect(once.speechUnavailable()).toBe(once);
    expect(s.skipModality('speaking').serialize()).toEqual(once.serialize());
  });

  it('is kept across serialize and restore', () => {
    const saved = create().speechUnavailable().serialize();
    const r = restoreLessonSession(lesson, exercises, saved);
    expect(r.ok && presented(r.value).ids).toEqual(NO_SPEAKING);
  });

  it('with listening also skipped, audio-dependent speaking exercises still never reach speaking', () => {
    const s = create({ listeningEnabled: false }).speechUnavailable();
    expect(presented(s).ids).toEqual(NO_SPEAKING);
  });
});
