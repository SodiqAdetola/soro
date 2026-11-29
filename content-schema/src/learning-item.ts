// LearningItem schema (data-model.md "LearningItem"; FR-070). Learning items are course data:
// they hold only references, so they need no approval of their own. Everything they cause to be
// shown (forms, meanings) is an approved ContentItem.
import { z } from 'zod';
import { idSchema } from './common.ts';

const unique = (ids: readonly string[]) => new Set(ids).size === ids.length;

export const learningItemSchema = z
  .strictObject({
    /** Unique within the course and never reused: it keys per-item history (FR-073). */
    learningItemId: idSchema,
    /** Informational; no rule branches on it. */
    kind: z.enum(['word', 'phrase', 'grammar']),
    /** The unit that introduces the item. */
    unitId: idSchema,
    /** Target-language items that realise the item; may be empty for a grammar point. */
    formItemIds: z.array(idSchema).default([]),
    /** An approved base-language item shown when the item is introduced. */
    meaningItemId: idSchema,
    /** Learning items introduced in the same unit or an earlier one. */
    prerequisites: z.array(idSchema).default([]),
  })
  .superRefine((li, ctx) => {
    if (li.prerequisites.includes(li.learningItemId)) {
      ctx.addIssue({ code: 'custom', message: 'selfPrerequisite', path: ['prerequisites'] });
    }
    if (!unique(li.prerequisites)) {
      ctx.addIssue({ code: 'custom', message: 'duplicatePrerequisite', path: ['prerequisites'] });
    }
    if (!unique(li.formItemIds)) {
      ctx.addIssue({ code: 'custom', message: 'duplicateForm', path: ['formItemIds'] });
    }
  });

export type LearningItem = z.infer<typeof learningItemSchema>;
