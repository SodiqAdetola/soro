// Pure approval-policy logic (research A18; data-model.md "ApprovalRecord"; contracts/
// language-bundle.md; FR-061 to FR-064; constitution Principle IV v2.0.0). Part of the safety
// gate, so it is test-first (Principle VII) and has no I/O: pack build, `content verify`, the
// review tools and the device all call the same functions.
import { z } from 'zod';
import { idSchema, isoDateTimeSchema } from './common.ts';
import {
  approvalModeSchema,
  contentTypeOf,
  contentTypeSchema,
  validatorApplies,
  type ApprovalPolicy,
  type PolicyBar,
  type PolicyEntry,
  type PolicyEvidence,
  type PolicyHistory,
  type Resource,
  type ValidatorConfig,
} from './bundle.ts';

/** The two kinds of check (decided 2026-12-29). An `integrity` check asks whether the record and its
 * file are sound: a failure is a fault of the system, so the item is held back and reported, is
 * never put to a reviewer and never counts as agreement. A `quality` check judges the content:
 * what a reviewer agrees or disagrees with, and all that agreement figures are based on. */
export const CHECK_KINDS = ['integrity', 'quality'] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

/** The checks that are integrity checks whatever a result says of itself. Kept in step with
 * `content_check_kind` in the backend (tools/tests/check-kinds.test.ts). */
export const INTEGRITY_CHECKS: ReadonlySet<string> = new Set([
  'nfc',
  'schema',
  'media',
  'sentence-tiles',
]);

/** A result's kind. Results recorded before 2026-12-29 name none, so the check's ID decides. */
export const checkKindOf = (c: { checkId: string; kind?: string | undefined }): CheckKind =>
  INTEGRITY_CHECKS.has(c.checkId) || c.kind === 'integrity' ? 'integrity' : 'quality';

/** The integrity checks that did not pass: a system fault when there are any. */
export const integrityFaults = <
  C extends { checkId: string; verdict: string; kind?: string | undefined },
>(
  checks: readonly C[],
): C[] => checks.filter((c) => checkKindOf(c) === 'integrity' && c.verdict !== 'pass');

/** One check's result (contracts/language-bundle.md "Validator interface"). Informational checks
 * are evidence only: they never change the score or the verdict. */
export const checkResultSchema = z.strictObject({
  checkId: z.string().min(1),
  adapter: z.string().min(1),
  adapterVersion: z.string().min(1),
  verdict: z.enum(['pass', 'flag', 'fail', 'error']),
  score: z.number().min(0).max(1),
  informational: z.boolean().optional(),
  kind: z.enum(CHECK_KINDS).optional(),
  details: z
    .array(
      z.strictObject({
        wordIndex: z.int().min(0).optional(),
        message: z.string(),
        expected: z.string().optional(),
        actual: z.string().optional(),
      }),
    )
    .optional(),
});
export type CheckResult = z.infer<typeof checkResultSchema>;

/** One validation run over an item: the core checks plus the bundle's validators. */
export const validationResultSchema = z.strictObject({
  runId: z.string().min(1),
  itemId: idSchema,
  itemVersion: z.int().min(1),
  at: isoDateTimeSchema,
  /** The weighted mean of the non-informational quality checks. */
  score: z.number().min(0).max(1),
  verdict: z.enum(['approve', 'review']),
  checks: z.array(checkResultSchema).min(1),
});
export type ValidationResult = z.infer<typeof validationResultSchema>;

export const approverSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('human'), reviewerId: z.string().min(1) }),
  z.strictObject({
    kind: z.literal('automated'),
    policyId: z.string().min(1),
    policyVersion: z.int().min(1),
  }),
]);
export type Approver = z.infer<typeof approverSchema>;

/** The policy version and content-type entry in force when the item was decided. */
export const approvalPolicyRefSchema = z.strictObject({
  policyId: z.string().min(1),
  policyVersion: z.int().min(1),
  contentType: contentTypeSchema,
  mode: approvalModeSchema,
});
export type ApprovalPolicyRef = z.infer<typeof approvalPolicyRefSchema>;

export type PolicyInForce = {
  policyId: string;
  version: number;
  contentType: string;
  entry: PolicyEntry;
};

/** The declared policy version in force for `language` and the exact `contentType` at `at`, or
 * undefined if none was (before the first version, another language, or an undeclared type). */
export function policyInForce(
  history: PolicyHistory,
  language: string,
  contentType: string,
  at: string,
): PolicyInForce | undefined {
  if (history.languageCode !== language) return undefined;
  const t = Date.parse(at);
  if (Number.isNaN(t)) return undefined;
  const version = [...history.versions].reverse().find((v) => Date.parse(v.from) <= t);
  if (!version || !Object.hasOwn(version.contentTypes, contentType)) return undefined;
  return {
    policyId: history.policyId,
    version: version.version,
    contentType,
    entry: version.contentTypes[contentType]!,
  };
}

/** The automated verdict under a policy entry's threshold. It is computed the same way under
 * every mode; only `auto_with_audit` acts on it. `approve` needs no non-informational check to
 * `fail` or `error`, and the score at or above the threshold. */
export function automatedVerdict(
  validation: Pick<ValidationResult, 'score' | 'checks'>,
  entry: Pick<PolicyEntry, 'threshold'>,
): 'approve' | 'review' {
  const blocked = validation.checks.some(
    (c) => !c.informational && (c.verdict === 'fail' || c.verdict === 'error'),
  );
  return !blocked && validation.score >= entry.threshold ? 'approve' : 'review';
}

export type PolicyEntryResult =
  | { ok: true; contentType: string; entry: PolicyEntry }
  | { ok: false; code: 'UNDECLARED_CONTENT_TYPE'; contentType: string };

/** The policy entry that governs an item: an exact match on its content type (its `kind` when it
 * declares none). There is no inheritance, so a typo fails closed. */
export function policyEntryFor(
  item: { kind: string; contentType?: string | undefined },
  policy: Pick<ApprovalPolicy, 'contentTypes'>,
): PolicyEntryResult {
  const contentType = contentTypeOf(item);
  return Object.hasOwn(policy.contentTypes, contentType)
    ? { ok: true, contentType, entry: policy.contentTypes[contentType]! }
    : { ok: false, code: 'UNDECLARED_CONTENT_TYPE', contentType };
}

export type ApprovalValidity = { valid: true } | { valid: false; reason: string };

const approvedRecordSchema = z.object({
  status: z.literal('approved'),
  approver: approverSchema,
  policy: approvalPolicyRefSchema,
  approvedAt: isoDateTimeSchema,
  validation: validationResultSchema,
});

/**
 * Whether an approval record is valid under the policy history (data-model.md "Validity rule").
 *
 * - The record names the policy version, content type and mode that were in force at
 *   `approvedAt`, so an approval made before a policy change stays valid after it (FR-064).
 * - A human approval is valid under every mode.
 * - An automated approval is valid only if that version set `auto_with_audit` for the exact
 *   content type, the approver names that version, and the validation earns `approve` under that
 *   version's threshold with no failed or errored check.
 */
export function isApprovalValid(record: unknown, history: PolicyHistory): ApprovalValidity {
  const invalid = (reason: string): ApprovalValidity => ({ valid: false, reason });
  const parsed = approvedRecordSchema.safeParse(record);
  if (!parsed.success) return invalid('APPROVAL_RECORD_INCOMPLETE');
  const { approver, policy, approvedAt, validation } = parsed.data;
  if (policy.policyId !== history.policyId) return invalid('POLICY_MISMATCH');
  const inForce = policyInForce(history, history.languageCode, policy.contentType, approvedAt);
  if (!inForce) return invalid('NO_POLICY_IN_FORCE');
  if (inForce.version !== policy.policyVersion || inForce.entry.mode !== policy.mode) {
    return invalid('POLICY_NOT_IN_FORCE');
  }
  if (approver.kind === 'human') return { valid: true };
  if (approver.policyId !== policy.policyId || approver.policyVersion !== policy.policyVersion) {
    return invalid('APPROVER_POLICY_MISMATCH');
  }
  if (inForce.entry.mode !== 'auto_with_audit') return invalid('AUTOMATION_NOT_ALLOWED');
  if (
    validation.verdict !== 'approve' ||
    automatedVerdict(validation, inForce.entry) !== 'approve'
  ) {
    return invalid('VERDICT_NOT_APPROVE');
  }
  return { valid: true };
}

export type EnableRefusal =
  | 'SAMPLE_BELOW_BAR'
  | 'AGREEMENT_BELOW_BAR'
  | 'FALSE_APPROVE_ABOVE_BAR'
  | 'THRESHOLD_MISMATCH'
  | 'EVIDENCE_BEFORE_REVERSION'
  | 'NO_VALIDATORS'
  | 'TEST_ONLY_VALIDATOR'
  | 'RESOURCE_NOT_CLEARED';

/** What the bundle contributes to the decision. `testOnlyAdapters` comes from the validator
 * registry in `tools/`. */
export type EnableFacts = {
  validators: readonly ValidatorConfig[];
  resources: readonly Resource[];
  history: PolicyHistory;
  testOnlyAdapters: ReadonlySet<string>;
};

/** Whether `contentType` may move to `auto_with_audit` with `threshold` and `bar`, on the strength
 * of `report` (FR-063). Every reason that applies is returned. */
export function canEnableAutoWithAudit(
  report: PolicyEvidence,
  target: { contentType: string; threshold: number; bar: PolicyBar },
  facts: EnableFacts,
): { ok: true } | { ok: false; reasons: EnableRefusal[] } {
  const reasons: EnableRefusal[] = [];
  const { bar } = target;
  if (report.sampleSize < bar.minSample) reasons.push('SAMPLE_BELOW_BAR');
  if (report.agreement < bar.minAgreement) reasons.push('AGREEMENT_BELOW_BAR');
  if (report.falseApproveRate > bar.maxFalseApprove) reasons.push('FALSE_APPROVE_ABOVE_BAR');
  if (report.threshold !== target.threshold) reasons.push('THRESHOLD_MISMATCH');
  const lastRevert = lastAutoRevert(facts.history, target.contentType);
  if (lastRevert !== undefined && Date.parse(report.window.from) < Date.parse(lastRevert)) {
    reasons.push('EVIDENCE_BEFORE_REVERSION');
  }

  const applying = facts.validators.filter((v) =>
    v.contentTypes.some((t) => validatorApplies(t, target.contentType)),
  );
  if (!applying.some((v) => !v.informational)) reasons.push('NO_VALIDATORS');
  if (applying.some((v) => facts.testOnlyAdapters.has(v.adapter))) {
    reasons.push('TEST_ONLY_VALIDATOR');
  }
  const byId = new Map(facts.resources.map((r) => [r.id, r]));
  const clearedForValidation = (id: string) => {
    const r = byId.get(id);
    return r?.audit.status === 'cleared' && r.allowedUses.includes('validation');
  };
  if (applying.some((v) => !v.resources.every(clearedForValidation))) {
    reasons.push('RESOURCE_NOT_CLEARED');
  }
  return reasons.length ? { ok: false, reasons } : { ok: true };
}

/** When `contentType` was last automatically reverted, if ever. */
export function lastAutoRevert(history: PolicyHistory, contentType: string): string | undefined {
  return history.changes
    .filter((c) => c.reason === 'autoRevert' && c.contentType === contentType)
    .at(-1)?.at;
}

/** One human audit of an automated approval. A rejection is a false approval. */
export type AuditOutcome = { decision: 'confirm' | 'reject'; agreed: boolean };

/** Whether the policy must revert to `shadow` (FR-063): over the last `auditWindow` audits,
 * agreement below `minAgreement`, or the false-approve rate above `maxFalseApprove`. */
export function shouldRevert(
  audits: readonly AuditOutcome[],
  bar: Pick<PolicyBar, 'minAgreement' | 'maxFalseApprove' | 'auditWindow'>,
): boolean {
  const window = audits.slice(-bar.auditWindow);
  if (window.length === 0) return false;
  const agreement =
    window.filter((a) => a.agreed && a.decision === 'confirm').length / window.length;
  const falseApproves = window.filter((a) => a.decision === 'reject').length / window.length;
  return agreement < bar.minAgreement || falseApproves > bar.maxFalseApprove;
}
