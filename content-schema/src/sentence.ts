// Sentence schema (data-model.md "Sentence"; FR-090, FR-091). Sentences are course data that hold
// references only, like learning items: every text they cause to be shown is an approved
// ContentItem. Generated exercise IDs use `sentenceId`, so it is stable.
import { z } from 'zod';
import { idSchema } from './common.ts';
import type { LanguageProfile } from './profile.ts';

const unique = (ids: readonly string[]) => new Set(ids).size === ids.length;

export const sentenceSchema = z
  .strictObject({
    sentenceId: idSchema,
    /** The earliest unit that may use the sentence. */
    unitId: idSchema,
    /** The approved target-language text, with its `audioItemId` (FR-082). */
    targetItemId: idSchema,
    /** The approved base-language translation. */
    meaningItemId: idSchema,
    /** Other approved answers in each direction (FR-019). */
    acceptedTargetItemIds: z.array(idSchema).default([]),
    acceptedMeaningItemIds: z.array(idSchema).default([]),
    /** Every learning item the sentence uses, in order of appearance. */
    learningItemIds: z.array(idSchema).min(1),
    /** The target sentence's tiles, in order: learning-item form items, each with its own clip. */
    targetTileItemIds: z.array(idSchema).min(1),
    /** The translation's tiles, in order: base-language text items, one per distinct token. */
    baseTileItemIds: z.array(idSchema).min(1),
  })
  .superRefine((s, ctx) => {
    if (!unique(s.learningItemIds)) {
      ctx.addIssue({ code: 'custom', message: 'duplicateLearningItem', path: ['learningItemIds'] });
    }
    const sides = [
      ['acceptedTargetItemIds', s.targetItemId, s.acceptedTargetItemIds],
      ['acceptedMeaningItemIds', s.meaningItemId, s.acceptedMeaningItemIds],
    ] as const;
    for (const [field, main, accepted] of sides) {
      if (accepted.includes(main) || !unique(accepted)) {
        ctx.addIssue({ code: 'custom', message: 'mainAnswerRepeated', path: [field] });
      }
    }
  });
export type Sentence = z.infer<typeof sentenceSchema>;

/** `sentences.json`: a course's sentences, each ID once. */
export const sentencesFileSchema = z.array(sentenceSchema).superRefine((list, ctx) => {
  const seen = new Set<string>();
  list.forEach((s, i) => {
    if (seen.has(s.sentenceId)) {
      ctx.addIssue({ code: 'custom', message: 'duplicateSentence', path: [i, 'sentenceId'] });
    }
    seen.add(s.sentenceId);
  });
});

export type SentenceTileIssue =
  | { code: 'TILES_MISMATCH'; sentenceId: string; side: 'target' | 'base' }
  | { code: 'ITEM_MISSING'; sentenceId: string; itemId: string };

/** Text as tiles are compared with it: NFC, lower case, punctuation removed, spaces collapsed. */
const comparable = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/\p{P}/gu, '').replace(/\s+/gu, ' ').trim();

/**
 * The tile rule (data-model.md "Sentence"): each side's tiles, joined with that side's profile's
 * `joinWords`, equal that side's text apart from case and punctuation. The caller passes the
 * engine's `joinWords`, so this package does not depend on the engine.
 */
export function checkSentenceTiles(
  sentence: Sentence,
  ctx: {
    text: (itemId: string) => string | undefined;
    target: LanguageProfile;
    base: LanguageProfile;
    joinWords: (words: readonly string[], profile: LanguageProfile) => string;
  },
): SentenceTileIssue[] {
  const issues: SentenceTileIssue[] = [];
  const sides = [
    ['target', sentence.targetItemId, sentence.targetTileItemIds, ctx.target],
    ['base', sentence.meaningItemId, sentence.baseTileItemIds, ctx.base],
  ] as const;
  for (const [side, textId, tileIds, profile] of sides) {
    const missing = [textId, ...tileIds].filter((id) => ctx.text(id) === undefined);
    for (const itemId of new Set(missing)) {
      issues.push({ code: 'ITEM_MISSING', sentenceId: sentence.sentenceId, itemId });
    }
    if (missing.length) continue;
    const joined = ctx.joinWords(
      tileIds.map((id) => ctx.text(id)!),
      profile,
    );
    if (comparable(joined) !== comparable(ctx.text(textId)!)) {
      issues.push({ code: 'TILES_MISMATCH', sentenceId: sentence.sentenceId, side });
    }
  }
  return issues;
}
