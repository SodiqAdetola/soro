// DesignApproval and per-section approval (data-model.md "DesignApproval"; FR-086, FR-087; T261).
// Approval is per section: each spine section, the spine's settings and each plan section carry an
// append-only `approvals` list. An approval holds the SHA-256 of the part's canonical JSON without
// its `approvals`, so any edit to that part unapproves it and nothing else.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { canonicalJson } from './canonical-json.ts';
import { isoDateTimeSchema, sha256HexSchema } from './common.ts';

/** A pseudonymous ID such as `rev-yo-01` or `maintainer-01`: lowercase letters, digits and
 * hyphens, so an email address or a real name is refused. */
export const pseudonymousIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, { message: 'pseudonymousId' })
  .max(64);

export const designApprovalSchema = z.strictObject({
  contentHash: sha256HexSchema,
  /** For a plan section: the content hash of its spine section when approved. */
  spineSectionHash: sha256HexSchema.optional(),
  approvedBy: pseudonymousIdSchema,
  approvedAt: isoDateTimeSchema,
});
export type DesignApproval = z.infer<typeof designApprovalSchema>;

type Approvable = { approvals?: readonly DesignApproval[] | undefined };

/** The content hash of a spine section, the spine's settings or a plan section: SHA-256 of its
 * canonical JSON (RFC 8785) without `approvals`. */
export function designHash(part: object): string {
  const { approvals: _ignored, ...rest } = part as Record<string, unknown>;
  return bytesToHex(sha256(utf8ToBytes(canonicalJson(rest))));
}

/** True only when `approvals` holds the part's current hash (and, for a plan section, its spine
 * section's current hash). */
export function isSectionApproved(part: Approvable & object, spineSection?: object): boolean {
  const hash = designHash(part);
  const spineHash = spineSection ? designHash(spineSection) : undefined;
  return (part.approvals ?? []).some(
    (a) => a.contentHash === hash && (spineHash === undefined || a.spineSectionHash === spineHash),
  );
}

/** True when `approvals` holds `hash`: an earlier approved version, which keeps a generated section
 * buildable while it is edited. */
export function wasSectionApproved(part: Approvable, hash: string): boolean {
  return (part.approvals ?? []).some((a) => a.contentHash === hash);
}
