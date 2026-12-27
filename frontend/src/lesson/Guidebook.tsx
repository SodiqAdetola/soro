// The unit's guidebook (T275; FR-094; docs/design/README.md "GuidebookSheet"): its key phrases
// (form, meaning and clip) and its Tips, read from any installed pack of the unit, since every
// lesson of a unit carries both (contracts/lesson-pack.md). Withdrawn phrases and Tips are left
// out (FR-013). The sheet is the Tip sheet with `guidebook` set.
import type { OutlineUnit } from '@soro/content-schema';
import { mediaUriIn, type InstalledCourse } from '../packs/installed.ts';
import { keyPhrases } from './key-phrases.ts';
import { visibleTips } from './Tips.tsx';

export { keyPhrases };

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
