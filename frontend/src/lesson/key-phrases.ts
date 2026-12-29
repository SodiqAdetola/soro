// A unit's key phrases for the guidebook (T275; FR-094): form, meaning and clip, leaving out
// withdrawn ones. Pure, so the lesson runner uses it without the installed packs (Guidebook.tsx).
import type { ContentItem, LearningItem, PackLesson } from '@soro/content-schema';
import type { GuidePhrase } from './Tips.tsx';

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
