// T273 (TDD): the review, sectionReview and jumpAhead session kinds (contracts/engine-api.md
// "Lesson runner"; FR-095, FR-102, FR-103). Pool lessons play the selected queue (opts.queue),
// which may hold exercises from other packs; a jump-ahead test never re-queues, shows no new items
// and marks nothing "missed earlier".
import { describe, expect, it } from 'vitest';
import type { Exercise, Lesson } from '@soro/content-schema';
import { createLessonSession, restoreLessonSession } from '../../src/index.ts';
import { makeExercise } from '../helpers/lesson.ts';

const withItem = (e: Exercise, item: string): Exercise => ({ ...e, practises: [item] });
const pool = Array.from({ length: 30 }, (_, i) =>
  withItem(makeExercise(`p.e${String(i + 1).padStart(2, '0')}`), `li.${i % 5}`),
);
const earlier = [withItem(makeExercise('x.e01'), 'li.old')];
const lesson = (kind: Lesson['kind']): Lesson =>
  kind === 'review'
    ? {
        lessonId: 'r',
        kind,
        unitId: 'u2',
        order: 2,
        exerciseIds: pool.map((e) => e.exerciseId),
        presentCount: 10,
      }
    : {
        lessonId: 'p',
        kind,
        sectionId: 's2',
        order: 1,
        exerciseIds: pool.map((e) => e.exerciseId),
        presentCount: 20,
      };
const queue = [...pool.slice(0, 9).map((e) => e.exerciseId), 'x.e01'];

describe.each(['review', 'sectionReview', 'jumpAhead'] as const)('%s sessions', (kind) => {
  it('play the selected queue, which may hold an exercise from an earlier pack', () => {
    const s = createLessonSession(lesson(kind), [...pool, ...earlier], { queue });
    expect(s.serialize().queue).toEqual(queue);
    expect(s.progress()).toEqual({ done: 0, total: 10 });
  });

  it('refuse a queued exercise that was not supplied', () => {
    expect(() => createLessonSession(lesson(kind), pool, { queue })).toThrow(/x\.e01/);
  });

  it('keep the saved queue across a restore', () => {
    let s = createLessonSession(lesson(kind), [...pool, ...earlier], { queue });
    s = s.submit(queue[0]!, 'correct');
    const r = restoreLessonSession(lesson(kind), [...pool, ...earlier], s.serialize());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.serialize().queue).toEqual(queue.slice(1));
  });
});

describe('a review session', () => {
  it('re-queues an incorrect answer, as a core lesson does', () => {
    let s = createLessonSession(lesson('review'), [...pool, ...earlier], { queue });
    s = s.submit(queue[0]!, 'incorrect');
    expect(s.serialize().queue.at(-1)).toBe(queue[0]);
    expect(s.missedEarlier(queue[0]!)).toBe(true);
  });
});

describe('a jump-ahead session (FR-102)', () => {
  const start = () =>
    createLessonSession(lesson('jumpAhead'), [...pool, ...earlier], {
      queue,
      seenLearningItemIds: [],
    });

  it('never re-queues: an incorrect answer leaves the queue and is recorded in missed', () => {
    const s = start().submit(queue[0]!, 'incorrect');
    expect(s.serialize().queue).toEqual(queue.slice(1));
    expect(s.serialize().missed).toEqual([queue[0]]);
    expect(s.missedEarlier(queue[0]!)).toBe(false);
  });

  it('shows no new items', () => {
    expect(start().newItems(queue[0]!)).toEqual([]);
  });

  it('completes after one pass over the queue, whatever the answers', () => {
    let s = start();
    for (const id of queue) s = s.submit(id, 'incorrect');
    expect(s.isComplete()).toBe(true);
    expect(s.serialize().position).toBe(10);
  });
});

describe('a core lesson', () => {
  it('ignores opts.queue', () => {
    const core: Lesson = {
      lessonId: 'c',
      kind: 'core',
      unitId: 'u1',
      order: 1,
      exerciseIds: pool.slice(0, 10).map((e) => e.exerciseId),
    };
    const s = createLessonSession(core, pool, { queue: ['p.e20'] });
    expect(s.serialize().queue).toEqual(core.exerciseIds);
  });
});
