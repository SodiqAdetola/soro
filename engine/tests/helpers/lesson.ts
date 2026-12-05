// Small lesson and exercise builders for session tests. They follow the content-schema shapes
// but are built in memory, so the same tests run in Hermes.
import type { Exercise, ExerciseType, Lesson } from '@soro/content-schema';
import { modalityOf } from '@soro/content-schema';

export function makeExercise(id: string, type: ExerciseType = 'typeTranslation'): Exercise {
  return {
    exerciseId: id,
    type,
    modality: modalityOf(type),
    promptItemIds: [`${id}.p`],
    optionItemIds: [],
    accepted: [{ text: 'x', itemId: `${id}.a` }],
    dependsOnItemIds: [`${id}.p`, `${id}.a`],
    practises: [],
    introduces: [],
  };
}

export function makeLesson(
  count: number,
  lessonId = 'l1',
): { lesson: Lesson; exercises: Exercise[] } {
  const exercises = Array.from({ length: count }, (_, i) =>
    makeExercise(`${lessonId}.e${String(i + 1).padStart(2, '0')}`),
  );
  return {
    lesson: {
      lessonId,
      kind: 'core' as const,
      unitId: 'u1',
      order: 1,
      exerciseIds: exercises.map((e) => e.exerciseId),
    },
    exercises,
  };
}
