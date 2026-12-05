// T055 (TDD): the lesson session (data-model.md "Lesson attempt state machine"; FR-021, FR-029;
// contracts/engine-api.md "Lesson runner").
import { describe, expect, it } from 'vitest';
import {
  createLessonSession,
  restoreLessonSession,
  type AttemptState,
  type Session,
} from '../../src/index.ts';
import { makeLesson } from '../helpers/lesson.ts';

const { lesson, exercises } = makeLesson(12);
const ids = lesson.exerciseIds;

/** Answers every exercise in order with `outcome` until the session completes. */
function answerAll(s: Session, outcome: 'correct' | 'acceptedWithDifferences' = 'correct') {
  let guard = 0;
  while (!s.isComplete()) {
    const e = s.next();
    if (!e) throw new Error('no next exercise');
    s = s.submit(e.exerciseId, outcome);
    if (++guard > 1000) throw new Error('did not complete');
  }
  return s;
}

describe('createLessonSession', () => {
  it('presents the exercises in lesson order', () => {
    const s = createLessonSession(lesson, exercises);
    expect(s.next()?.exerciseId).toBe(ids[0]);
    expect(s.isComplete()).toBe(false);
    expect(s.progress()).toEqual({ done: 0, total: 12 });
  });

  it('completes after every exercise is answered correctly once', () => {
    const s = answerAll(createLessonSession(lesson, exercises));
    expect(s.isComplete()).toBe(true);
    expect(s.next()).toBeNull();
    expect(s.progress()).toEqual({ done: 12, total: 12 });
  });

  it('is immutable: submit returns a new session and leaves the old one unchanged', () => {
    const s0 = createLessonSession(lesson, exercises);
    const s1 = s0.submit(ids[0]!, 'correct');
    expect(s0.next()?.exerciseId).toBe(ids[0]);
    expect(s1.next()?.exerciseId).toBe(ids[1]);
  });

  it('throws when the lesson names an exercise that was not supplied', () => {
    expect(() => createLessonSession(lesson, exercises.slice(1))).toThrow(/l1\.e01/);
  });
});

describe('session.submit (FR-021)', () => {
  it('re-queues an incorrect answer at the end of the queue', () => {
    let s = createLessonSession(lesson, exercises).submit(ids[0]!, 'incorrect');
    expect(s.next()?.exerciseId).toBe(ids[1]);
    for (const id of ids.slice(1)) s = s.submit(id, 'correct');
    expect(s.isComplete()).toBe(false);
    expect(s.next()?.exerciseId).toBe(ids[0]);
    s = s.submit(ids[0]!, 'correct');
    expect(s.isComplete()).toBe(true);
  });

  it('keeps re-presenting an exercise that is answered wrong repeatedly, and still completes', () => {
    const one = makeLesson(1);
    let s = createLessonSession(one.lesson, one.exercises);
    for (let i = 0; i < 5; i++) {
      s = s.submit(one.lesson.exerciseIds[0]!, 'incorrect');
      expect(s.next()?.exerciseId).toBe(one.lesson.exerciseIds[0]);
    }
    expect(s.submit(one.lesson.exerciseIds[0]!, 'correct').isComplete()).toBe(true);
  });

  it('counts acceptedWithDifferences as answered correctly', () => {
    const s = answerAll(createLessonSession(lesson, exercises), 'acceptedWithDifferences');
    expect(s.isComplete()).toBe(true);
    expect(s.serialize().answered).toEqual(ids);
  });

  it('only accepts a submission for the current exercise', () => {
    const s = createLessonSession(lesson, exercises);
    expect(() => s.submit(ids[3]!, 'correct')).toThrow(/current/);
  });

  it('counts every submission in position, and only first-time-correct ones in progress', () => {
    const s = createLessonSession(lesson, exercises)
      .submit(ids[0]!, 'incorrect')
      .submit(ids[1]!, 'correct');
    expect(s.serialize().position).toBe(2);
    expect(s.progress()).toEqual({ done: 1, total: 12 });
  });
});

describe('session.skipExercise', () => {
  it('removes an exercise that failed to load, without penalty (Assumptions)', () => {
    const s = createLessonSession(lesson, exercises).skipExercise(ids[0]!, 'mediaFailure');
    expect(s.next()?.exerciseId).toBe(ids[1]);
    expect(s.serialize().skipped).toEqual([{ exerciseId: ids[0], reason: 'mediaFailure' }]);
    expect(s.progress()).toEqual({ done: 0, total: 11 });
  });

  it('removes every queued copy of the exercise, even after it was answered wrong', () => {
    let s = createLessonSession(lesson, exercises).submit(ids[0]!, 'incorrect');
    s = s.skipExercise(ids[0]!, 'withdrawn');
    for (const id of ids.slice(1)) s = s.submit(id, 'correct');
    expect(s.isComplete()).toBe(true);
  });

  it('ignores an exercise that is not queued', () => {
    const s = createLessonSession(lesson, exercises).submit(ids[0]!, 'correct');
    expect(s.skipExercise(ids[0]!, 'mediaFailure').serialize()).toEqual(s.serialize());
  });
});

describe('fewer exercises than the minimum (FR-029)', () => {
  it('still completes with the exercises that remain', () => {
    let s = createLessonSession(lesson, exercises);
    for (const id of ids.slice(0, 9)) s = s.skipExercise(id, 'withdrawn');
    expect(s.progress().total).toBe(3);
    s = answerAll(s);
    expect(s.isComplete()).toBe(true);
  });

  it('completes immediately when every exercise is skipped', () => {
    let s = createLessonSession(lesson, exercises);
    for (const id of ids) s = s.skipExercise(id, 'mediaFailure');
    expect(s.isComplete()).toBe(true);
    expect(s.next()).toBeNull();
  });
});

describe('serialize and restore', () => {
  it('serialize gives plain JSON', () => {
    const state = createLessonSession(lesson, exercises).submit(ids[0]!, 'incorrect').serialize();
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    expect(state).toMatchObject({ v: 1, lessonId: 'l1' });
  });

  it('restoring a serialised state gives the same state and behaviour', () => {
    const s = createLessonSession(lesson, exercises)
      .submit(ids[0]!, 'incorrect')
      .skipExercise(ids[2]!, 'mediaFailure')
      .submit(ids[1]!, 'correct');
    const json: unknown = JSON.parse(JSON.stringify(s.serialize()));
    const restored = restoreLessonSession(lesson, exercises, json);
    if (!restored.ok) throw new Error(restored.error);
    expect(restored.value.serialize()).toEqual(s.serialize());
    expect(restored.value.next()?.exerciseId).toBe(s.next()?.exerciseId);
    expect(restored.value.progress()).toEqual(s.progress());
  });

  it('rejects a state for a different lesson', () => {
    const other = makeLesson(12, 'l2');
    const state = createLessonSession(other.lesson, other.exercises).serialize();
    expect(restoreLessonSession(lesson, exercises, state)).toEqual({
      ok: false,
      error: 'lessonMismatch',
    });
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['a string', 'x'],
    ['an unknown version', { v: 2 }],
    [
      'a queue that is not a list of strings',
      {
        v: 1,
        lessonId: 'l1',
        queue: [1],
        answered: [],
        skipped: [],
        skippedModalities: [],
        position: 0,
      },
    ],
    [
      'an unknown skip reason',
      {
        v: 1,
        lessonId: 'l1',
        queue: [],
        answered: [],
        skipped: [{ exerciseId: 'l1.e01', reason: 'bored' }],
        skippedModalities: [],
        position: 0,
      },
    ],
  ])('rejects %s', (_name, state) => {
    expect(restoreLessonSession(lesson, exercises, state)).toEqual({
      ok: false,
      error: 'invalidState',
    });
  });

  it('rejects a state that names exercises the lesson no longer has', () => {
    const state: AttemptState = {
      ...createLessonSession(lesson, exercises).serialize(),
      queue: ['gone'],
    };
    expect(restoreLessonSession(lesson, exercises, state)).toEqual({
      ok: false,
      error: 'lessonMismatch',
    });
  });
});

describe('newItems and seenLearningItemIds (T201; FR-071)', () => {
  // e0 introduces A; e1 practises A and B; e2 introduces B; e3 practises B.
  const base = makeLesson(10);
  const withItems = base.exercises.map((e, i) => ({
    ...e,
    practises: i === 0 ? ['A'] : i === 1 ? ['A', 'B'] : i === 2 ? ['B'] : i === 3 ? ['B'] : ['A'],
    introduces: i === 0 ? ['A'] : i === 2 ? ['B'] : [],
  }));
  const [e0, e1, e2, e3] = base.lesson.exerciseIds as [string, string, string, string];
  const create = (seen: string[] = []) =>
    createLessonSession(base.lesson, withItems, { seenLearningItemIds: seen });

  it('an introducing exercise reports its introduces', () => {
    expect(create().newItems(e0)).toEqual(['A']);
    expect(create(['A', 'B']).newItems(e2)).toEqual(['B']);
  });

  it('an item practised before its introduction, and never seen, is reported where it is first met', () => {
    // e1 practises B, which only e2 introduces: the learner meets B first at e1.
    const s = create().submit(e0, 'correct');
    expect(s.newItems(e1)).toEqual(['B']);
  });

  it('items already seen on this device report nothing', () => {
    const s = create(['A', 'B']).submit(e0, 'correct');
    expect(s.newItems(e1)).toEqual([]);
    expect(s.newItems(e3)).toEqual([]);
  });

  it('items introduced or practised earlier in this session report nothing', () => {
    let s = create().submit(e0, 'correct').submit(e1, 'correct').submit(e2, 'correct');
    expect(s.newItems(e3)).toEqual([]);
    s = create().submit(e0, 'incorrect'); // an incorrect answer still showed the item
    expect(s.newItems(e1)).toEqual(['B']);
  });

  it('a skipped introduction makes the next exercise that practises the item report it', () => {
    const media = create().skipExercise(e0, 'mediaFailure');
    expect(media.newItems(e1)).toEqual(['A', 'B']);
    const withdrawn = create().skipExercise(e0, 'withdrawn');
    expect(withdrawn.newItems(e1)).toEqual(['A', 'B']);
  });

  it('serialize and restore keep what this session has shown', () => {
    const s = create().submit(e0, 'correct');
    const json: unknown = JSON.parse(JSON.stringify(s.serialize()));
    const r = restoreLessonSession(base.lesson, withItems, json, { seenLearningItemIds: [] });
    expect(r.ok && r.value.newItems(e1)).toEqual(['B']);
    expect(r.ok && r.value.newItems(e3)).toEqual(['B']);
  });

  it('restores a saved state from before this field existed', () => {
    const { seenItems: _s, ...old } = create().submit(e0, 'correct').serialize();
    const r = restoreLessonSession(base.lesson, withItems, old);
    expect(r.ok && r.value.newItems(e1)).toEqual(['A', 'B']);
  });

  it('newItems of an unknown exercise is empty, and exercises without items report nothing', () => {
    expect(create().newItems('nope')).toEqual([]);
    expect(createLessonSession(base.lesson, base.exercises).newItems(e0)).toEqual([]);
  });
});

describe('missedEarlier (T235; FR-021)', () => {
  it('is false on a first showing, and true when an exercise comes back after an incorrect answer', () => {
    let s = createLessonSession(lesson, exercises);
    expect(s.missedEarlier(ids[0]!)).toBe(false);
    s = s.submit(ids[0]!, 'incorrect');
    for (const id of ids.slice(1)) {
      expect(s.missedEarlier(id)).toBe(false);
      s = s.submit(id, 'correct');
    }
    expect(s.next()?.exerciseId).toBe(ids[0]);
    expect(s.missedEarlier(ids[0]!)).toBe(true);
  });

  it('stays true on later retries, and an unknown exercise is false', () => {
    const s = createLessonSession(lesson, exercises)
      .submit(ids[0]!, 'incorrect')
      .submit(ids[1]!, 'acceptedWithDifferences');
    expect(s.missedEarlier(ids[0]!)).toBe(true);
    expect(s.missedEarlier(ids[1]!)).toBe(false);
    expect(s.missedEarlier('nope')).toBe(false);
  });

  it('survives serialize and restore, and an older saved state reads as nothing missed', () => {
    const s = createLessonSession(lesson, exercises).submit(ids[0]!, 'incorrect');
    const restored = restoreLessonSession(lesson, exercises, s.serialize());
    expect(restored.ok && restored.value.missedEarlier(ids[0]!)).toBe(true);
    const { missed: _m, ...old } = s.serialize();
    const fromOld = restoreLessonSession(lesson, exercises, old);
    expect(fromOld.ok && fromOld.value.missedEarlier(ids[0]!)).toBe(false);
  });

  it('a malformed missed list is invalidState', () => {
    const bad = { ...createLessonSession(lesson, exercises).serialize(), missed: [1] };
    expect(restoreLessonSession(lesson, exercises, bad)).toEqual({
      ok: false,
      error: 'invalidState',
    });
  });
});
