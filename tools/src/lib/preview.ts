// What a lesson pack carries, for the review console's preview (spec 002 T087; FR-031): the
// lesson's exercises (and the replacements they point to), the learning items they practise and
// the unit's key phrases, the unit's Tips, and every item they use with each text item's clip:
// the same choice `soro pack build` makes, read from the course on disk. Media keep their course
// paths (the console fetches them through the bridge); no pack is signed or written.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  courseOutlineFrom,
  exerciseItemRefs,
  packLessonSchema,
  tipItemRefs,
  type ContentItem,
  type Course,
  type CourseOutline,
  type Exercise,
  type LearningItem,
  type Lesson,
  type Spine,
  type Tip,
} from '@soro/content-schema';

const readList = <T>(dir: string, f: string): T[] =>
  existsSync(path.join(dir, f)) ? (JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as T[]) : [];

export type PreviewLesson = {
  lesson: Lesson;
  exercises: Exercise[];
  items: ContentItem[];
  learningItems: LearningItem[];
  tips: Tip[];
};

/** The course outline as `pack build` writes it into course-config.json. */
export function previewOutline(courseDir: string, spine: Spine | undefined): CourseOutline {
  const course = JSON.parse(readFileSync(path.join(courseDir, 'course.json'), 'utf8')) as Course;
  const items = new Map(readList<ContentItem>(courseDir, 'items.json').map((i) => [i.itemId, i]));
  return courseOutlineFrom(
    course,
    (id) => {
      const i = items.get(id);
      return i?.text ? { version: i.version, text: i.text } : undefined;
    },
    spine,
  );
}

/** One lesson as its pack carries it, or undefined when the lesson is not in the course. */
export function previewLesson(courseDir: string, lessonId: string): PreviewLesson | undefined {
  const course = JSON.parse(readFileSync(path.join(courseDir, 'course.json'), 'utf8')) as Course;
  const lessons = readList<Lesson>(courseDir, 'lessons.json');
  const lesson = lessons.find((l) => l.lessonId === lessonId);
  if (!lesson) return undefined;
  const exercisesById = new Map(
    readList<Exercise>(courseDir, 'exercises.json').map((e) => [e.exerciseId, e]),
  );
  const exercises: Exercise[] = [];
  const queue = [...lesson.exerciseIds];
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const e = exercisesById.get(id);
    if (!e) continue;
    exercises.push(e);
    if (e.replacementExerciseId) queue.push(e.replacementExerciseId);
  }
  const unit = course.sections.flatMap((s) => s.units).find((u) => u.lessons.includes(lessonId));
  const practised = new Set([
    ...exercises.flatMap((e) => e.practises),
    ...(unit?.keyPhraseIds ?? []),
  ]);
  const learningItems = readList<LearningItem>(courseDir, 'learning-items.json').filter((l) =>
    practised.has(l.learningItemId),
  );
  const allTips = new Map(readList<Tip>(courseDir, 'tips.json').map((t) => [t.tipId, t]));
  const tips = (unit?.tipIds ?? []).flatMap((id) => (allTips.has(id) ? [allTips.get(id)!] : []));
  const items = new Map(readList<ContentItem>(courseDir, 'items.json').map((i) => [i.itemId, i]));
  const ids = new Set([
    ...exercises.flatMap((e) => [...e.dependsOnItemIds, ...exerciseItemRefs(e)]),
    ...learningItems.flatMap((l) => [l.meaningItemId, ...l.formItemIds]),
    ...tips.flatMap(tipItemRefs),
  ]);
  for (const id of [...ids]) {
    const clip = items.get(id)?.audioItemId;
    if (typeof clip === 'string') ids.add(clip);
  }
  const assembled = {
    lesson,
    exercises,
    items: [...ids].sort().flatMap((id) => (items.has(id) ? [items.get(id)!] : [])),
    learningItems,
    tips,
  };
  // As the pack carries it: through the pack's schema, which fills each part's defaults.
  const parsed = packLessonSchema.safeParse(assembled);
  return parsed.success ? parsed.data : assembled;
}
