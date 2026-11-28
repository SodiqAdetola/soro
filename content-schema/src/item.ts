// ContentItem schema and review state machine (data-model.md "ContentItem"; Principle IV).
import { z } from 'zod';
import {
  idSchema,
  isoDateTimeSchema,
  languageCodeSchema,
  nfcStringSchema,
  sha256HexSchema,
} from './common.ts';

export const reviewStatusSchema = z.enum([
  'drafted',
  'auto_checked',
  'in_review',
  'changes_requested',
  'approved',
  'withdrawn',
]);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

/**
 * Allowed transitions (data-model.md "Review state machine"):
 *
 *   drafted ─auto-checks▶ auto_checked ─assign▶ in_review ─approve▶ approved
 *   in_review ─request changes▶ changes_requested ─edit▶ drafted
 *   approved ─correct▶ in_review (new version)      approved ─withdraw▶ withdrawn
 *
 * Automated checks only ever move an item to `auto_checked`; only a reviewer moves it to
 * `approved`.
 */
export const REVIEW_TRANSITIONS: Readonly<Record<ReviewStatus, readonly ReviewStatus[]>> = {
  drafted: ['auto_checked'],
  auto_checked: ['in_review'],
  in_review: ['approved', 'changes_requested'],
  changes_requested: ['drafted'],
  approved: ['in_review', 'withdrawn'],
  withdrawn: [],
};

export const canTransition = (from: ReviewStatus, to: ReviewStatus): boolean =>
  REVIEW_TRANSITIONS[from].includes(to);

export const provenanceSchema = z.discriminatedUnion('origin', [
  z.strictObject({
    origin: z.literal('aiDrafted'),
    provider: z.string().min(1),
    model: z.string().min(1),
    promptId: z.string().min(1),
    promptVersion: z.string().min(1),
    author: z.string().min(1).optional(),
    createdAt: isoDateTimeSchema,
  }),
  z.strictObject({
    origin: z.literal('humanAuthored'),
    author: z.string().min(1),
    createdAt: isoDateTimeSchema,
  }),
]);
export type Provenance = z.infer<typeof provenanceSchema>;

export const reviewSchema = z
  .strictObject({
    status: reviewStatusSchema,
    reviewerId: z.string().min(1).optional(),
    reviewedAt: isoDateTimeSchema.optional(),
    /** The standard variety reviewed against, from the profile's `reviewBaseline`. */
    baseline: z.string().min(1),
  })
  .refine((r) => r.status !== 'approved' || (r.reviewerId && r.reviewedAt), {
    message: 'approvalNeedsReviewer',
    path: ['reviewerId'],
  });

export const contentItemSchema = z
  .strictObject({
    itemId: idSchema,
    version: z.int().min(1),
    languageCode: languageCodeSchema,
    kind: z.enum(['text', 'audio', 'image']),
    /** Required for text items; a transcript or caption for media. Always NFC. */
    text: nfcStringSchema.min(1).optional(),
    mediaPath: z.string().min(1).optional(),
    sha256: sha256HexSchema.optional(),
    bytes: z.int().min(1).optional(),
    provenance: provenanceSchema,
    review: reviewSchema,
    withdrawn: z.boolean(),
  })
  .superRefine((item, ctx) => {
    if (item.kind === 'text' && item.text === undefined) {
      ctx.addIssue({ code: 'custom', message: 'textRequired', path: ['text'] });
    }
    if (item.kind !== 'text') {
      for (const key of ['mediaPath', 'sha256', 'bytes'] as const) {
        if (item[key] === undefined) {
          ctx.addIssue({ code: 'custom', message: 'mediaFieldRequired', path: [key] });
        }
      }
    }
    if (item.review.status === 'withdrawn' && !item.withdrawn) {
      ctx.addIssue({ code: 'custom', message: 'withdrawnFlagRequired', path: ['withdrawn'] });
    }
  });

export type ContentItem = z.infer<typeof contentItemSchema>;
