// Tip schema (data-model.md "Tip"; FR-072). Every item a Tip references is approved content in
// the signed pack; the 400-grapheme limit on explanations is checked by the pack builder, which
// has the item text (tools/ only, never the device).
import { z } from 'zod';
import { idSchema } from './common.ts';

export const TIP_MAX_BLOCKS = 6;
/** Grapheme clusters per explanation block, counted at build time. */
export const TIP_EXPLANATION_MAX_GRAPHEMES = 400;

export const tipBlockSchema = z
  .strictObject({
    /** `explanation`: base-language text; `example`: target-language text. */
    kind: z.enum(['explanation', 'example']),
    itemId: idSchema,
    audioItemId: idSchema.optional(),
  })
  .refine((b) => b.kind === 'example' || b.audioItemId === undefined, {
    message: 'audioOnlyOnExample',
    path: ['audioItemId'],
  });

export const tipSchema = z.strictObject({
  tipId: idSchema,
  /** The unit must list this Tip in its `tipIds`. */
  unitId: idSchema,
  /** Shown before the first exercise the first time the learner starts any lesson of the unit. */
  showAtUnitStart: z.boolean().default(false),
  titleItemId: idSchema,
  blocks: z.array(tipBlockSchema).min(1).max(TIP_MAX_BLOCKS),
  /** For authors and future features. */
  explainsLearningItemIds: z.array(idSchema).default([]),
});

export type Tip = z.infer<typeof tipSchema>;
export type TipBlock = z.infer<typeof tipBlockSchema>;

/** Every content item a Tip references. */
export const tipItemRefs = (t: Pick<Tip, 'titleItemId' | 'blocks'>): string[] => [
  ...new Set([
    t.titleItemId,
    ...t.blocks.flatMap((b) => (b.audioItemId ? [b.itemId, b.audioItemId] : [b.itemId])),
  ]),
];
