// The unit's guidebook (T275; FR-094; docs/design/README.md "GuidebookSheet"): its key phrases
// (form, meaning and clip) and its Tips, read from any installed pack of the unit, since every
// lesson of a unit carries both (contracts/lesson-pack.md). Withdrawn phrases and Tips are left
// out (FR-013). The sheet is the Tip sheet with `guidebook` set.
import type { ContentItem, LearningItem, OutlineUnit, PackLesson } from '@soro/content-schema';
import { mediaUriIn, type InstalledCourse } from '../packs/installed.ts';
import { visibleTips, type GuidePhrase } from './Tips.tsx';

/** The unit's key phrases that can be shown, in the guidebook's order. */
export function keyPhrases(
  keyPhraseIds: readonly string[],
  lesson: Pick<PackLesson, 'learningItems'>,
  items: ReadonlyMap<string, ContentItem>,
  withdrawn: ReadonlySet<string>,
  mediaUri?: (item: ContentItem) => string | undefined,
): GuidePhrase[] {
  const byId = new Map<string, LearningItem>(
    lesson.learningItems.map((l) => [l.learningItemId, l]),
  );
  return keyPhraseIds.flatMap((id) => {
    const li = byId.get(id);
    const form = li?.formItemIds[0] ? items.get(li.formItemIds[0]) : undefined;
    const meaning = li ? items.get(li.meaningItemId) : undefined;
    if (!li || !form?.text || !meaning?.text) return [];
    if ([form.itemId, meaning.itemId].some((x) => withdrawn.has(x))) return [];
    const clip = form.audioItemId ? items.get(form.audioItemId) : undefined;
    const clipUri =
      clip?.kind === 'audio' && !withdrawn.has(clip.itemId) ? mediaUri?.(clip) : undefined;
    return [{ learningItemId: id, form: form.text, meaning: meaning.text, clipUri }];
  });
}

/** A unit's Tips and key phrases from its first installed pack, or undefined with none. */
export function unitGuide(course: InstalledCourse, unit: OutlineUnit) {
  for (const id of unit.lessons) {
    const lesson = course.lessons.get(id);
    if (!lesson) continue;
    const { tips, items } = lesson.pack.lesson;
    const byId = new Map(items.map((i) => [i.itemId, i]));
    const mediaUri = mediaUriIn(lesson.dir);
    return {
      tips: visibleTips(tips, byId, course.withdrawn),
      items: byId,
      mediaUri,
      phrases: keyPhrases(
        unit.keyPhraseIds ?? [],
        lesson.pack.lesson,
        byId,
        course.withdrawn,
        mediaUri,
      ),
    };
  }
  return undefined;
}
