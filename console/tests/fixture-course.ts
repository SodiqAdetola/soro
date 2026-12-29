// The zz-synthetic fixture course, as the bridge's preview reads return it (tools/src/lib/preview.ts,
// checked against a real pack build in tools/tests/console-server/preview.test.ts): for console tests.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  courseOutlineFrom,
  exerciseItemRefs,
  packLessonSchema,
  tipItemRefs,
  type ContentItem,
  type Course,
  type Exercise,
  type LearningItem,
  type Lesson,
  type Spine,
  type Tip,
} from '@soro/content-schema';

const repo = path.resolve(__dirname, '../..');
const dir = path.join(repo, 'content/fixtures/zz-synthetic-dev');
const json = <T>(f: string) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as T;

export const COURSE_ID = 'zz-synthetic-dev';
export const course = json<Course>('course.json');
export const lessons = json<Lesson[]>('lessons.json');
export const exercises = json<Exercise[]>('exercises.json');
export const items = json<ContentItem[]>('items.json');
const learningItems = json<LearningItem[]>('learning-items.json');
const tips = json<Tip[]>('tips.json');
const spine = JSON.parse(
  readFileSync(path.join(repo, 'content/fixtures/spine/spine.json'), 'utf8'),
) as Spine;
const profile = (code: string) =>
  JSON.parse(
    readFileSync(path.join(repo, 'content/languages', code, 'profile.json'), 'utf8'),
  ) as unknown;

const byId = new Map(items.map((i) => [i.itemId, i]));

export const OUTLINE = {
  outline: courseOutlineFrom(
    course,
    (id) => {
      const i = byId.get(id);
      return i?.text ? { version: i.version, text: i.text } : undefined;
    },
    spine,
  ),
  profiles: { target: profile(course.targetLanguage), base: profile(course.baseLanguage) },
  audio: true,
};

export function packLesson(lessonId: string) {
  const lesson = lessons.find((l) => l.lessonId === lessonId)!;
  const ex = new Map(exercises.map((e) => [e.exerciseId, e]));
  const list: Exercise[] = [];
  const queue = [...lesson.exerciseIds];
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id) || !ex.has(id)) continue;
    seen.add(id);
    list.push(ex.get(id)!);
    if (ex.get(id)!.replacementExerciseId) queue.push(ex.get(id)!.replacementExerciseId!);
  }
  const unit = course.sections.flatMap((s) => s.units).find((u) => u.lessons.includes(lessonId));
  const practised = new Set([...list.flatMap((e) => e.practises), ...(unit?.keyPhraseIds ?? [])]);
  const lis = learningItems.filter((l) => practised.has(l.learningItemId));
  const ts = (unit?.tipIds ?? []).flatMap((id) => tips.filter((t) => t.tipId === id));
  const ids = new Set([
    ...list.flatMap((e) => [...e.dependsOnItemIds, ...exerciseItemRefs(e)]),
    ...lis.flatMap((l) => [l.meaningItemId, ...l.formItemIds]),
    ...ts.flatMap(tipItemRefs),
  ]);
  for (const id of [...ids]) if (byId.get(id)?.audioItemId) ids.add(byId.get(id)!.audioItemId!);
  return packLessonSchema.parse({
    lesson,
    exercises: list,
    items: [...ids].sort().flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
    learningItems: lis,
    tips: ts,
  });
}

/** Bridge routes for the preview's reads: the outline, every lesson, and every media item. */
export function previewRoutes() {
  const routes: Record<
    string,
    | {
        status?: number;
        outcome: { ok: boolean; data: unknown; errors: never[]; warnings: never[] };
      }
    | { status: number; bytes: Blob }
  > = {
    [`GET /courses/${COURSE_ID}/preview/outline`]: {
      outcome: { ok: true, data: OUTLINE, errors: [], warnings: [] },
    },
  };
  for (const l of lessons) {
    routes[`GET /courses/${COURSE_ID}/preview/lessons/${l.lessonId}`] = {
      outcome: { ok: true, data: packLesson(l.lessonId), errors: [], warnings: [] },
    };
  }
  for (const i of items.filter((x) => x.mediaPath)) {
    routes[`GET /media/item/${i.itemId}/${i.version}`] = {
      status: 200,
      bytes: Object.assign(new Blob([i.itemId]), { tag: i.itemId }),
    };
  }
  return routes;
}
