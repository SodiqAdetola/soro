// T055 (TDD): the lesson session against the synthetic fixture course (content/fixtures/
// zz-synthetic-dev). The session never looks at the language; this proves it runs a real
// fixture lesson end to end, including the re-queue rule.
import { describe, expect, it } from 'vitest';
import { exerciseSchema, isAudioDependent, lessonSchema } from '@soro/content-schema';
import { createLessonSession, restoreLessonSession } from '../../src/index.ts';
import lessonsJson from '../../../content/fixtures/zz-synthetic-dev/lessons.json';
import exercisesJson from '../../../content/fixtures/zz-synthetic-dev/exercises.json';

const lessons = (lessonsJson as unknown[]).map((l) => lessonSchema.parse(l));
const exercises = (exercisesJson as unknown[]).map((e) => exerciseSchema.parse(e));

describe('lesson session (zz-synthetic fixture course)', () => {
  // A jump-ahead test never re-queues (FR-102); session-kinds.test.ts covers it.
  it.each(lessons.filter((l) => l.kind !== 'jumpAhead').map((l) => [l.lessonId, l] as const))(
    'runs lesson %s to completion',
    (_id, lesson) => {
      let s = createLessonSession(lesson, exercises);
      const first = s.next()!;
      s = s.submit(first.exerciseId, 'incorrect');
      while (!s.isComplete()) {
        const json: unknown = JSON.parse(JSON.stringify(s.serialize()));
        const r = restoreLessonSession(lesson, exercises, json);
        if (!r.ok) throw new Error(r.error);
        s = r.value;
        s = s.submit(s.next()!.exerciseId, 'acceptedWithDifferences');
      }
      expect(s.serialize().answered).toHaveLength(lesson.exerciseIds.length);
      expect(s.serialize().answered.at(-1)).toBe(first.exerciseId);
    },
  );

  it('runs the jump-ahead test j1b once through, a wrong answer leaving the queue', () => {
    const lesson = lessons.find((l) => l.kind === 'jumpAhead')!;
    let s = createLessonSession(lesson, exercises);
    s = s.submit(s.next()!.exerciseId, 'incorrect');
    while (!s.isComplete()) s = s.submit(s.next()!.exerciseId, 'correct');
    expect(s.serialize().answered).toHaveLength(lesson.exerciseIds.length - 1);
    expect(s.serialize().missed).toHaveLength(1);
  });
});

describe('newItems over the zz-synthetic fixture course (T201)', () => {
  it.each(lessons.map((l) => [l.lessonId, l] as const))(
    'lesson %s: every practised item is new exactly once, where it is first met',
    (_id, lesson) => {
      // Items from earlier lessons have been seen on this device.
      const earlier = lessons.slice(0, lessons.indexOf(lesson)).flatMap((l) => l.exerciseIds);
      const seen = exercises
        .filter((e) => earlier.includes(e.exerciseId))
        .flatMap((e) => e.practises);
      let s = createLessonSession(lesson, exercises, { seenLearningItemIds: seen });
      const firstMet = new Map<string, string>();
      const reported: [string, string][] = [];
      for (const id of lesson.exerciseIds) {
        const e = exercises.find((x) => x.exerciseId === id)!;
        for (const li of e.practises)
          if (!firstMet.has(li) && !seen.includes(li)) firstMet.set(li, id);
        for (const li of s.newItems(id)) if (!e.introduces.includes(li)) reported.push([li, id]);
        s = s.submit(id, 'correct');
      }
      // Introductions come first in the fixture, so no fallback "new" marker is needed.
      expect(reported).toEqual([]);
      // Every item met for the first time is met at its introduction.
      for (const [li, id] of firstMet) {
        expect(exercises.find((x) => x.exerciseId === id)!.introduces).toContain(li);
      }
    },
  );

  it('with every item seen on this device, only introductions are marked', () => {
    const lesson = lessons[0]!;
    const all = [...new Set(exercises.flatMap((e) => e.practises))];
    let s = createLessonSession(lesson, exercises, { seenLearningItemIds: all });
    for (const id of lesson.exerciseIds) {
      const e = exercises.find((x) => x.exerciseId === id)!;
      expect(s.newItems(id)).toEqual(e.introduces);
      s = s.submit(id, 'correct');
    }
  });
});

describe('listening skips over the zz-synthetic fixture course (T103, T106)', () => {
  const withListening = lessons.filter((l) =>
    l.exerciseIds.some(
      (id) => exercises.find((e) => e.exerciseId === id)!.modality === 'listening',
    ),
  );

  it('has a lesson with listening exercises', () => {
    expect(withListening.map((l) => l.lessonId)).toEqual(['l3']);
  });

  it.each(withListening.map((l) => [l.lessonId, l] as const))(
    "lesson %s: can't listen now, or listening off, leaves only the other exercises and completes",
    (_id, lesson) => {
      // Listening exercises leave; an audio-dependent speaking exercise (l3.e11 listen and
      // repeat) is presented as its replacement (l3.e12 read aloud; FR-032).
      const others = lesson.exerciseIds.flatMap((id) => {
        const e = exercises.find((x) => x.exerciseId === id)!;
        if (e.modality === 'listening') return [];
        return isAudioDependent(e.type) ? [e.replacementExerciseId!] : [id];
      });
      for (let s of [
        createLessonSession(lesson, exercises).skipModality('listening'),
        createLessonSession(lesson, exercises, { listeningEnabled: false }),
      ]) {
        const presented: string[] = [];
        while (!s.isComplete()) {
          const id = s.next()!.exerciseId;
          presented.push(id);
          s = s.submit(id, 'correct');
        }
        expect(presented).toEqual(others);
        expect(s.serialize().position).toBe(others.length);
      }
    },
  );

  it('lesson l3 with no speech source: no speaking exercise is presented, and it completes (T116)', () => {
    const l3 = withListening[0]!;
    let s = createLessonSession(l3, exercises, { speechSource: 'none' });
    const presented: string[] = [];
    while (!s.isComplete()) {
      const id = s.next()!.exerciseId;
      presented.push(id);
      s = s.submit(id, 'correct');
    }
    const modalityOf = (id: string) => exercises.find((e) => e.exerciseId === id)!.modality;
    expect(presented).toEqual(l3.exerciseIds.filter((id) => modalityOf(id) !== 'speaking'));
  });
});
