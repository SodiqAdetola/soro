// ContentItem schema, its ApprovalRecord and the approval state machine (data-model.md
// "ContentItem" and "ApprovalRecord"; Principle IV v2.0.0).
import { z } from 'zod';
import {
  idSchema,
  isoDateTimeSchema,
  languageCodeSchema,
  nfcStringSchema,
  sha256HexSchema,
} from './common.ts';
import {
  approvalPolicyRefSchema,
  approverSchema,
  validationResultSchema,
  type Approver,
} from './approval-policy.ts';
import { contentTypeOf, contentTypeSchema } from './bundle.ts';

export const approvalStatusSchema = z.enum([
  'drafted',
  'auto_checked',
  'in_review',
  'changes_requested',
  'approved',
  'withdrawn',
]);
export type ApprovalStatus = z.infer<typeof approvalStatusSchema>;

/**
 * Allowed transitions (data-model.md "Approval state machine"):
 *
 *   drafted ─validate▶ auto_checked ─assign▶ in_review ─approve (human)▶ approved
 *   auto_checked ─auto-approve (automated, only under auto_with_audit)▶ approved
 *   in_review ─request changes▶ changes_requested ─edit▶ drafted
 *   approved ─correct (new version)▶ drafted        approved ─withdraw▶ withdrawn
 *
 * Who may approve depends on the edge: only a reviewer from `in_review`, only automation from
 * `auto_checked`. Whether automation is allowed at all is the policy's decision
 * (`isApprovalValid`, `content_auto_approve`).
 */
export const APPROVAL_TRANSITIONS: Readonly<Record<ApprovalStatus, readonly ApprovalStatus[]>> = {
  drafted: ['auto_checked'],
  auto_checked: ['in_review', 'approved'],
  in_review: ['approved', 'changes_requested'],
  changes_requested: ['drafted'],
  approved: ['drafted', 'withdrawn'],
  withdrawn: [],
};

export const canTransition = (
  from: ApprovalStatus,
  to: ApprovalStatus,
  by: Approver['kind'],
): boolean => {
  if (!APPROVAL_TRANSITIONS[from].includes(to)) return false;
  if (to !== 'approved') return true;
  return from === 'auto_checked' ? by === 'automated' : by === 'human';
};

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

/** Recorded on every human decision where a validation result exists (FR-062). */
export const agreementSchema = z.strictObject({
  automatedVerdict: z.enum(['approve', 'review']),
  humanDecision: z.enum(['approve', 'requestChanges']),
  agreed: z.boolean(),
});

/** A sampled automated approval's human audit (FR-063). A rejection is a disagreement. */
export const auditSchema = z.strictObject({
  auditorId: z.string().min(1),
  at: isoDateTimeSchema,
  decision: z.enum(['confirm', 'reject']),
  agreed: z.boolean(),
});

const VALIDATED: ReadonlySet<ApprovalStatus> = new Set([
  'auto_checked',
  'in_review',
  'changes_requested',
  'approved',
]);

/** The ApprovalRecord (data-model.md; FR-064; constitution Principle IV v2.0.0): who or what
 * approved the item, under which policy version, with what evidence. */
export const approvalSchema = z
  .strictObject({
    status: approvalStatusSchema,
    /** The standard variety reviewed and validated against, from the profile's `reviewBaseline`. */
    baseline: z.string().min(1),
    validation: validationResultSchema.optional(),
    approver: approverSchema.optional(),
    policy: approvalPolicyRefSchema.optional(),
    approvedAt: isoDateTimeSchema.optional(),
    agreement: agreementSchema.optional(),
    audit: auditSchema.optional(),
  })
  .superRefine((a, ctx) => {
    const issue = (message: string, path: string) =>
      ctx.addIssue({ code: 'custom', message, path: [path] });
    if (VALIDATED.has(a.status) && !a.validation) issue('validationRequired', 'validation');
    if (a.status === 'approved' && (!a.approver || !a.policy || !a.approvedAt || !a.validation)) {
      issue('approvalIncomplete', 'approver');
    }
    if (
      a.approver?.kind === 'automated' &&
      a.policy &&
      (a.approver.policyId !== a.policy.policyId ||
        a.approver.policyVersion !== a.policy.policyVersion)
    ) {
      issue('approverPolicyMismatch', 'approver');
    }
    if (a.agreement) {
      const agreed =
        (a.agreement.automatedVerdict === 'approve') === (a.agreement.humanDecision === 'approve');
      if (a.agreement.agreed !== agreed) issue('agreementInconsistent', 'agreement');
    }
    if (a.audit) {
      if (a.approver?.kind !== 'automated') issue('auditNeedsAutomatedApproval', 'audit');
      if (a.audit.agreed !== (a.audit.decision === 'confirm'))
        issue('agreementInconsistent', 'audit');
    }
  });
export type Approval = z.infer<typeof approvalSchema>;

export const contentItemSchema = z
  .strictObject({
    itemId: idSchema,
    version: z.int().min(1),
    languageCode: languageCodeSchema,
    kind: z.enum(['text', 'audio', 'image']),
    /** Optional; defaults to `kind`. A finer dotted type is data (`text.word`). It is part of the
     * item version: a new content type means a new version, validated and approved again. */
    contentType: contentTypeSchema.optional(),
    /** Required for text items; a transcript or caption for media. Always NFC. */
    text: nfcStringSchema.min(1).optional(),
    mediaPath: z.string().min(1).optional(),
    /** Target-language text items only (FR-082): the approved `audio` item that speaks this
     * text, one per learning-item form, reused everywhere it appears. Its `text` equals this
     * item's text (checked by `checkAudioCoverage`). */
    audioItemId: idSchema.optional(),
    sha256: sha256HexSchema.optional(),
    bytes: z.int().min(1).optional(),
    provenance: provenanceSchema,
    approval: approvalSchema,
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
    if (item.audioItemId !== undefined && item.kind !== 'text') {
      ctx.addIssue({ code: 'custom', message: 'audioOnTextOnly', path: ['audioItemId'] });
    }
    if (item.approval.status === 'withdrawn' && !item.withdrawn) {
      ctx.addIssue({ code: 'custom', message: 'withdrawnFlagRequired', path: ['withdrawn'] });
    }
    const type = contentTypeOf(item);
    if (type.split('.')[0] !== item.kind) {
      ctx.addIssue({ code: 'custom', message: 'contentTypeKind', path: ['contentType'] });
    }
    if (item.approval.policy && item.approval.policy.contentType !== type) {
      ctx.addIssue({
        code: 'custom',
        message: 'approvalContentTypeMismatch',
        path: ['approval', 'policy', 'contentType'],
      });
    }
  });

export type ContentItem = z.infer<typeof contentItemSchema>;

/** Items that share an `itemId` and `version` but differ in content type. The content type is
 * part of the version, so relabelling an approved version in place is refused. */
export function itemVersionConflicts(
  items: readonly Pick<ContentItem, 'itemId' | 'version' | 'kind' | 'contentType'>[],
): { itemId: string; version: number }[] {
  const seen = new Map<string, string>();
  const conflicts = new Map<string, { itemId: string; version: number }>();
  for (const i of items) {
    const key = `${i.itemId}@${i.version}`;
    const type = contentTypeOf(i);
    const before = seen.get(key);
    if (before === undefined) seen.set(key, type);
    else if (before !== type) conflicts.set(key, { itemId: i.itemId, version: i.version });
  }
  return [...conflicts.values()];
}
