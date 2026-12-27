// T103 (TDD): listening in the lesson session (FR-027, FR-028, FR-029, FR-032; data-model.md
// `Exercise.replacementExerciseId` and "Lesson attempt state machine"; contracts/engine-api.md
// "Lesson runner").
//
// "Can't listen now" (`skipModality('listening')`) and listening turned off
// (`listeningEnabled: false`) both remove listening exercises without recording errors, and
// present the audio-dependent speaking exercises (`listenRepeat`, `dialogueRespond`) as their
// declared replacements. The lesson always still completes.
import type { Exercise, ExerciseType, Lesson } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { createLessonSession, restoreLessonSession, type Session } from '../../src/index.ts';
import { makeExercise } from '../helpers/lesson.ts';

const ex = (id: string, type: ExerciseType, replacementExerciseId?: string): Exercise => ({
  ...makeExercise(id, type),
  ...(type === 'typeWhatYouHear' || type === 'chooseWhatYouHear' || type === 'buildWhatYouHear'
    ? { accessibleAlternative: { kind: 'skip' as const } }
    : {}),
  ...(replacementExerciseId ? { replacementExerciseId } : {}),
});

// A mixed lesson: reading/writing, the three listening types, both audio-dependent speaking
// types (with replacements that are not in the lesson's own list) and a readAloud, which does
// not depend on hearing audio.
const exercises: Exercise[] = [
  ex('e1', 'typeTranslation'),
  ex('e2', 'typeWhatYouHear'),
  ex('e3', 'listenRepeat', 'r3'),
  ex('e4', 'chooseTranslation'),
  ex('e5', 'chooseWhatYouHear'),
  ex('e6', 'dialogueRespond', 'r6'),
  ex('e7', 'readAloud'),
  ex('e8', 'buildWhatYouHear'),
  ex('e9', 'wordBankBuild'),
  ex('e10', 'typeMissingWord'),
  ex('r3', 'readAloud'),
  ex('r6', 'chooseTranslation'),
];
const lesson: Lesson = {
  lessonId: 'l1',
  kind: 'core' as const,
  unitId: 'u1',
  order: 1,
  exerciseIds: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9', 'e10'],
};

/** The exercise IDs the session presents, answering each one correctly, until it completes. */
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

const AFTER_LISTENING_SKIPPED = ['e1', 'r3', 'e4', 'r6', 'e7', 'e9', 'e10'];

describe("skipModality('listening'): can't listen now (FR-027)", () => {
  it('removes the current and remaining listening exercises, and replaces audio-dependent speaking ones', () => {
    const s = createLessonSession(lesson, exercises).submit('e1', 'correct');
    expect(s.next()?.exerciseId).toBe('e2');
    const skipped = s.skipModality('listening');
    expect(skipped.next()?.exerciseId).toBe('r3');
    expect(presented(skipped).ids).toEqual(AFTER_LISTENING_SKIPPED.slice(1));
  });

  it('records nothing as an error: no answers, no position change, skips without penalty', () => {
    const s = createLessonSession(lesson, exercises).submit('e1', 'correct');
    const state = s.skipModality('listening').serialize();
    expect(state.answered).toEqual(['e1']);
    expect(state.position).toBe(1);
    expect(state.skippedModalities).toEqual(['listening']);
    expect(state.skipped).toEqual([
      { exerciseId: 'e2', reason: 'modality' },
      { exerciseId: 'e3', reason: 'replaced' },
      { exerciseId: 'e5', reason: 'modality' },
      { exerciseId: 'e6', reason: 'replaced' },
      { exerciseId: 'e8', reason: 'modality' },
    ]);
  });

  it('keeps listening exercises already answered, and removes one re-queued after a wrong answer', () => {
    let s = createLessonSession(lesson, exercises).submit('e1', 'correct').submit('e2', 'correct');
    s = s.submit('e3', 'incorrect'); // e3 re-queued at the end
    s = s.submit('e4', 'correct').submit('e5', 'incorrect').skipModality('listening');
    const state = s.serialize();
    expect(state.answered).toEqual(['e1', 'e2', 'e4']);
    expect(state.queue).toEqual(['r6', 'e7', 'e9', 'e10', 'r3']);
    expect(presented(s).end.isComplete()).toBe(true);
  });

  it('leaves speaking exercises that do not depend on hearing audio (readAloud)', () => {
    const s = createLessonSession(lesson, exercises).skipModality('listening');
    expect(s.serialize().queue).toContain('e7');
  });

  it('keeps the progress total consistent: replacements count once, removals drop out', () => {
    const s = createLessonSession(lesson, exercises).skipModality('listening');
    expect(s.progress()).toEqual({ done: 0, total: 7 });
  });

  it('is idempotent', () => {
    const once = createLessonSession(lesson, exercises).skipModality('listening');
    expect(once.skipModality('listening').serialize()).toEqual(once.serialize());
  });

  it('is immutable: the earlier session is unchanged', () => {
    const s0 = createLessonSession(lesson, exercises).submit('e1', 'correct');
    s0.skipModality('listening');
    expect(s0.next()?.exerciseId).toBe('e2');
    expect(s0.serialize().skippedModalities).toEqual([]);
  });

  it('still completes the lesson and gives a completed session (FR-029)', () => {
    const { ids, end } = presented(
      createLessonSession(lesson, exercises).skipModality('listening'),
    );
    expect(ids).toEqual(AFTER_LISTENING_SKIPPED);
    expect(end.isComplete()).toBe(true);
    expect(end.next()).toBeNull();
  });

  it('completes at once when every remaining exercise is a listening exercise', () => {
    const only: Lesson = { ...lesson, exerciseIds: ['e2', 'e5', 'e8'] };
    const s = createLessonSession(only, exercises).skipModality('listening');
    expect(s.isComplete()).toBe(true);
    expect(s.progress()).toEqual({ done: 0, total: 0 });
  });

  it('skips an audio-dependent exercise whose replacement is withdrawn', () => {
    const s = createLessonSession(lesson, exercises, { withdrawnItemIds: ['r3.a'] });
    const state = s.skipModality('listening').serialize();
    expect(state.queue).not.toContain('r3');
    expect(state.queue).not.toContain('e3');
    expect(state.skipped.filter((x) => x.exerciseId === 'e3' || x.exerciseId === 'r3')).toEqual([
      { exerciseId: 'e3', reason: 'replaced' },
      { exerciseId: 'r3', reason: 'withdrawn' },
    ]);
  });

  it('skips an audio-dependent exercise whose replacement is missing or itself needs audio', () => {
    const bad: Exercise[] = [
      ex('a1', 'listenRepeat', 'missing'),
      ex('a2', 'dialogueRespond', 'a3'),
      ex('a3', 'typeWhatYouHear'),
      ex('a4', 'typeTranslation'),
    ];
    const l: Lesson = { ...lesson, exerciseIds: ['a1', 'a2', 'a4'] };
    const s = createLessonSession(l, bad).skipModality('listening');
    expect(s.serialize().queue).toEqual(['a4']);
    expect(s.serialize().skipped).toEqual([
      { exerciseId: 'a1', reason: 'modality' },
      { exerciseId: 'a2', reason: 'modality' },
    ]);
  });

  it('does not present a replacement twice when it is also one of the lesson exercises', () => {
    const l: Lesson = { ...lesson, exerciseIds: ['e3', 'r3', 'e1'] };
    const { ids } = presented(createLessonSession(l, exercises).skipModality('listening'));
    expect(ids).toEqual(['r3', 'e1']);
  });
});

describe('listening turned off in settings (FR-028)', () => {
  it('presents no listening exercise, and the replacements of audio-dependent speaking ones', () => {
    const s = createLessonSession(lesson, exercises, { listeningEnabled: false });
    expect(s.next()?.exerciseId).toBe('e1');
    const { ids, end } = presented(s);
    expect(ids).toEqual(AFTER_LISTENING_SKIPPED);
    expect(end.isComplete()).toBe(true);
  });

  it('records no answers and no position, and remembers the modality', () => {
    const state = createLessonSession(lesson, exercises, { listeningEnabled: false }).serialize();
    expect(state.answered).toEqual([]);
    expect(state.position).toBe(0);
    expect(state.skippedModalities).toEqual(['listening']);
  });

  it('changes nothing when listening is on (the default)', () => {
    const on = createLessonSession(lesson, exercises, { listeningEnabled: true });
    expect(on.serialize()).toEqual(createLessonSession(lesson, exercises).serialize());
    expect(on.serialize().queue).toEqual(lesson.exerciseIds);
  });

  it('applies on restore, so an attempt saved with listening on resumes without it', () => {
    const saved = createLessonSession(lesson, exercises).submit('e1', 'correct').serialize();
    const r = restoreLessonSession(lesson, exercises, JSON.parse(JSON.stringify(saved)), {
      listeningEnabled: false,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.value.next()?.exerciseId).toBe('r3');
    expect(r.value.serialize().answered).toEqual(['e1']);
  });
});

describe('serialize and restore after a listening skip', () => {
  it('round-trips through JSON with the replacements queued', () => {
    const s = createLessonSession(lesson, exercises)
      .submit('e1', 'correct')
      .skipModality('listening');
    const r = restoreLessonSession(lesson, exercises, JSON.parse(JSON.stringify(s.serialize())));
    if (!r.ok) throw new Error(r.error);
    expect(r.value.serialize()).toEqual(s.serialize());
    expect(r.value.next()?.exerciseId).toBe('r3');
  });

  it('keeps the skip on resume even with listening on: the saved modality is re-applied', () => {
    const s = createLessonSession(lesson, exercises).skipModality('listening').serialize();
    // A saved state whose queue still names a listening exercise (for example written by an
    // older build) is cleaned up on restore, because the modality is recorded as skipped.
    const raw = { ...s, queue: ['e2', ...s.queue] };
    const r = restoreLessonSession(lesson, exercises, raw);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.next()?.exerciseId).toBe('e1');
  });

  it('rejects an unknown skip reason', () => {
    const s = createLessonSession(lesson, exercises).serialize();
    const raw = { ...s, skipped: [{ exerciseId: 'e2', reason: 'bored' }] };
    expect(restoreLessonSession(lesson, exercises, raw)).toEqual({
      ok: false,
      error: 'invalidState',
    });
  });
});
