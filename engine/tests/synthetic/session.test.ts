// T055 (TDD): the lesson session against the synthetic fixture course (content/fixtures/
// zz-synthetic-dev). The session never looks at the language; this proves it runs a real
// fixture lesson end to end, including the re-queue rule.
import { describe, expect, it } from 'vitest';
import { exerciseSchema, lessonSchema } from '@soro/content-schema';
import { createLessonSession, restoreLessonSession } from '../../src/index.ts';
import lessonsJson from '../../../content/fixtures/zz-synthetic-dev/lessons.json';
import exercisesJson from '../../../content/fixtures/zz-synthetic-dev/exercises.json';

const lessons = (lessonsJson as unknown[]).map((l) => lessonSchema.parse(l));
const exercises = (exercisesJson as unknown[]).map((e) => exerciseSchema.parse(e));

describe('lesson session (zz-synthetic fixture course)', () => {
  it.each(lessons.map((l) => [l.lessonId, l] as const))(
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
});
