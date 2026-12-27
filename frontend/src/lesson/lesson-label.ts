// A lesson's friendly name for the learner (the report sheet, T280): "Unit 2 · Lesson 3", "Unit 2 ·
// Unit review", "Section review" or "Jump-ahead test". Unit numbers run across the course and
// lesson numbers count core lessons only, as on the course screen. Never the lesson ID.
import type { CourseOutline } from '@soro/content-schema';
import { unitsInOrder } from '@soro/content-schema';
import type { useT } from '../i18n/index.ts';

export function lessonLabel(
  outline: CourseOutline,
  lessonId: string,
  t: ReturnType<typeof useT>,
): string {
  if (outline.sections.some((s) => s.reviewLessonId === lessonId)) return t('course.sectionReview');
  if (outline.sections.some((s) => s.jumpAheadLessonId === lessonId)) {
    return t('lesson.jump.header');
  }
  const units = unitsInOrder(outline.sections);
  const at = units.findIndex((u) => u.lessons.includes(lessonId));
  const unit = units[at];
  if (!unit) return t('lesson.report.lessonUnknown');
  if (unit.reviewLessonId === lessonId) {
    return t('lesson.report.unitReviewLabel', { unit: at + 1 });
  }
  const order = unit.lessons.filter((l) => l !== unit.reviewLessonId).indexOf(lessonId) + 1;
  return t('lesson.report.lessonLabel', { unit: at + 1, order });
}
