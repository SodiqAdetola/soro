// T079 (TDD): exercises that depend on withdrawn items are skipped without penalty (FR-013;
// data-model.md `Exercise.dependsOnItemIds`; contracts/engine-api.md "Lesson runner").
import { describe, expect, it } from 'vitest';
import {
  createLessonSession,
  restoreLessonSession,
  withdrawnExerciseIds,
  type Session,
} from '../../src/index.ts';
import { makeExercise, makeLesson } from '../helpers/lesson.ts';

const { lesson, exercises } = makeLesson(12);
const ids = lesson.exerciseIds;
const itemOf = (i: number) => `${ids[i]}.a`;

function finish(s: Session): Session {
  let guard = 0;
  while (!s.isComplete()) {
    s = s.submit(s.next()!.exerciseId, 'correct');
    if (++guard > 100) throw new Error('did not complete');
  }
  return s;
}

describe('withdrawnExerciseIds', () => {
  it('lists the exercises whose dependsOnItemIds meet a withdrawn item', () => {
    expect(withdrawnExerciseIds(exercises, new Set([itemOf(2), itemOf(5), 'unrelated']))).toEqual(
      new Set([ids[2], ids[5]]),
    );
    expect(withdrawnExerciseIds(exercises, new Set())).toEqual(new Set());
  });
});

describe('createLessonSession with withdrawnItemIds', () => {
  it('skips affected exercises as withdrawn and never presents them', () => {
    let s = createLessonSession(lesson, exercises, { withdrawnItemIds: [itemOf(0), itemOf(3)] });
    expect(s.next()?.exerciseId).toBe(ids[1]);
    expect(s.progress()).toEqual({ done: 0, total: 10 });
    expect(s.serialize().skipped).toEqual([
      { exerciseId: ids[0], reason: 'withdrawn' },
      { exerciseId: ids[3], reason: 'withdrawn' },
    ]);
    const seen: string[] = [];
    while (!s.isComplete()) {
      const id = s.next()!.exerciseId;
      seen.push(id);
      s = s.submit(id, 'correct');
    }
    expect(seen).not.toContain(ids[0]);
    expect(seen).not.toContain(ids[3]);
  });

  it('still completes when every exercise is withdrawn (no penalty, FR-029)', () => {
    const s = createLessonSession(lesson, exercises, {
      withdrawnItemIds: ids.map((_, i) => itemOf(i)),
    });
    expect(s.isComplete()).toBe(true);
    expect(s.progress()).toEqual({ done: 0, total: 0 });
  });

  it('a withdrawn introduction makes the next practising exercise report the item as new', () => {
    const intro = { ...makeExercise('x.e1'), practises: ['A'], introduces: ['A'] };
    const later = { ...makeExercise('x.e2'), practises: ['A'] };
    const l = {
      lessonId: 'x',
      kind: 'core' as const,
      unitId: 'u1',
      order: 1,
      exerciseIds: ['x.e1', 'x.e2'],
    };
    const s = createLessonSession(l, [intro, later], { withdrawnItemIds: ['x.e1.a'] });
    expect(s.next()?.exerciseId).toBe('x.e2');
    expect(s.newItems('x.e2')).toEqual(['A']);
  });
});

describe('restoreLessonSession with withdrawnItemIds', () => {
  it('skips exercises withdrawn after the attempt was saved, including re-queued ones', () => {
    let s = createLessonSession(lesson, exercises);
    s = s.submit(ids[0]!, 'incorrect'); // re-queued at the end
    s = s.submit(ids[1]!, 'correct');
    const saved = JSON.parse(JSON.stringify(s.serialize()));
    const r = restoreLessonSession(lesson, exercises, saved, {
      withdrawnItemIds: [itemOf(0), itemOf(4)],
    });
    if (!r.ok) throw new Error(r.error);
    const restored = r.value;
    expect(restored.serialize().queue).not.toContain(ids[0]);
    expect(restored.serialize().queue).not.toContain(ids[4]);
    expect(restored.serialize().answered).toEqual([ids[1]]);
    expect(finish(restored).isComplete()).toBe(true);
  });

  it('does not record the same withdrawal twice', () => {
    const s = createLessonSession(lesson, exercises, { withdrawnItemIds: [itemOf(2)] });
    const r = restoreLessonSession(lesson, exercises, s.serialize(), {
      withdrawnItemIds: [itemOf(2)],
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.value.serialize().skipped).toEqual([{ exerciseId: ids[2], reason: 'withdrawn' }]);
  });

  it('leaves an exercise already answered alone', () => {
    let s = createLessonSession(lesson, exercises);
    s = s.submit(ids[0]!, 'correct');
    const r = restoreLessonSession(lesson, exercises, s.serialize(), {
      withdrawnItemIds: [itemOf(0)],
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.value.serialize().answered).toEqual([ids[0]]);
    expect(r.value.serialize().skipped).toEqual([]);
  });
});
