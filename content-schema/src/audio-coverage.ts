// Audio coverage (FR-082; data-model.md `ContentItem.audioItemId`; T236). Every learning-item
// form, and every target-language sentence shown as a prompt, option, tile or Tip example, has
// exactly one clip: an `audio` item whose text equals the text item's. The pack builder applies
// this to each lesson it packs, and `verifyPack` applies it again on the device and in
// `content verify`. Approval of the clip is checked like any other packed item.
//
// A prompt with a blank ("___") is not spoken: its audio would give the answer away.
//
// Pure, with no language-specific code: the target language is a parameter.
import type { ContentItem } from './item.ts';

/** The authored marker for a missing word in a prompt sentence. */
export const BLANK_MARKER = '___';

export type AudioCoverageItem = Pick<ContentItem, 'itemId' | 'kind' | 'languageCode'> & {
  text?: string | undefined;
  audioItemId?: string | undefined;
};

export type AudioCoverageIssue = {
  code: 'AUDIO_MISSING' | 'AUDIO_INVALID' | 'AUDIO_DUPLICATE';
  itemId: string;
  audioItemId?: string;
  message?: 'notAudio' | 'textMismatch';
};

type LessonRefs = {
  exercises: readonly {
    promptItemIds: readonly string[];
    optionItemIds?: readonly string[] | undefined;
  }[];
  learningItems: readonly { formItemIds?: readonly string[] | undefined; meaningItemId: string }[];
  tips: readonly { blocks: readonly { kind: string; itemId: string }[] }[];
};

const nfc = (s: string | undefined) => (s ?? '').normalize('NFC');

/** The text items in a lesson that must have a clip: target-language forms, prompts, options
 * (tiles are options) and Tip examples, except sentences with a blank. */
export function audioRequiredItemIds(
  lesson: LessonRefs,
  items: ReadonlyMap<string, AudioCoverageItem>,
  targetLanguage: string,
): Set<string> {
  const candidates = [
    ...lesson.learningItems.flatMap((l) => l.formItemIds ?? []),
    ...lesson.exercises.flatMap((e) => [...e.promptItemIds, ...(e.optionItemIds ?? [])]),
    ...lesson.tips.flatMap((t) =>
      t.blocks.filter((b) => b.kind === 'example').map((b) => b.itemId),
    ),
  ];
  const out = new Set<string>();
  for (const id of candidates) {
    const item = items.get(id);
    if (
      item?.kind === 'text' &&
      item.languageCode === targetLanguage &&
      !nfc(item.text).includes(BLANK_MARKER)
    ) {
      out.add(id);
    }
  }
  return out;
}

/** The clip that speaks `item`: its own `audioItemId`, or for a Tip example, the block's. */
export const clipIdFor = (
  item: Pick<AudioCoverageItem, 'kind' | 'itemId' | 'audioItemId'>,
  blockClips?: ReadonlyMap<string, string>,
): string | undefined =>
  item.kind === 'audio' ? item.itemId : (item.audioItemId ?? blockClips?.get(item.itemId));

/**
 * Checks the clips of `required` items within `items` (the lesson's items, or the course's).
 * `blockClips` maps a Tip example's item to its block `audioItemId`. Duplicates are found across
 * every text item in `items` that has a clip: one form (equal NFC text, same language) must not
 * have two different clips.
 */
export function checkAudioCoverage(
  items: ReadonlyMap<string, AudioCoverageItem>,
  required: Iterable<string>,
  blockClips?: ReadonlyMap<string, string>,
): AudioCoverageIssue[] {
  const issues: AudioCoverageIssue[] = [];
  for (const itemId of required) {
    const item = items.get(itemId);
    if (!item) continue; // a missing item is reported by the caller's own checks
    const audioItemId = clipIdFor(item, blockClips);
    const clip = audioItemId === undefined ? undefined : items.get(audioItemId);
    if (!clip) {
      issues.push({ code: 'AUDIO_MISSING', itemId, ...(audioItemId ? { audioItemId } : {}) });
    } else if (clip.kind !== 'audio') {
      issues.push({
        code: 'AUDIO_INVALID',
        itemId,
        audioItemId: audioItemId!,
        message: 'notAudio',
      });
    } else if (nfc(clip.text) !== nfc(item.text)) {
      issues.push({
        code: 'AUDIO_INVALID',
        itemId,
        audioItemId: audioItemId!,
        message: 'textMismatch',
      });
    }
  }
  const byForm = new Map<string, AudioCoverageItem[]>();
  for (const item of items.values()) {
    if (item.kind !== 'text' || !item.audioItemId) continue;
    const key = `${item.languageCode}\u0000${nfc(item.text)}`;
    byForm.set(key, [...(byForm.get(key) ?? []), item]);
  }
  for (const group of byForm.values()) {
    if (new Set(group.map((i) => i.audioItemId)).size < 2) continue;
    for (const i of group) {
      issues.push({ code: 'AUDIO_DUPLICATE', itemId: i.itemId, audioItemId: i.audioItemId! });
    }
  }
  return issues;
}
