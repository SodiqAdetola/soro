// T261: DesignApproval and per-section approval (data-model.md "DesignApproval"; FR-086, FR-087).
import { describe, expect, it } from 'vitest';
import {
  designApprovalSchema,
  designHash,
  isSectionApproved,
  wasSectionApproved,
} from '../src/design-approval.ts';
import { spineFixture } from './spine-fixtures.ts';

const approval = (contentHash: string, spineSectionHash?: string) => ({
  contentHash,
  ...(spineSectionHash ? { spineSectionHash } : {}),
  approvedBy: 'rev-yo-01',
  approvedAt: '2026-12-04T10:00:00Z',
});

describe('designHash', () => {
  it('is the SHA-256 of the canonical JSON without approvals', () => {
    const s = spineFixture('zz').sections[0]!;
    const h = designHash(s);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(designHash({ ...s, approvals: [approval(h)] })).toBe(h);
    // Key order does not matter.
    const reordered = Object.fromEntries(Object.entries(s).reverse());
    expect(designHash(reordered)).toBe(h);
  });

  it('changes with any edit', () => {
    const s = spineFixture('zz').sections[0]!;
    const edited = { ...s, units: s.units.map((u, i) => (i ? u : { ...u, points: u.points + 1 })) };
    expect(designHash(edited)).not.toBe(designHash(s));
  });
});

describe('designApprovalSchema', () => {
  it('accepts a pseudonymous approver', () => {
    expect(designApprovalSchema.safeParse(approval('a'.repeat(64))).success).toBe(true);
  });

  it.each(['someone@example.com', 'Real Name', ''])('refuses the approver %j', (approvedBy) => {
    expect(
      designApprovalSchema.safeParse({ ...approval('a'.repeat(64)), approvedBy }).success,
    ).toBe(false);
  });

  it('refuses a malformed hash', () => {
    expect(designApprovalSchema.safeParse(approval('xyz')).success).toBe(false);
  });
});

describe('isSectionApproved and wasSectionApproved', () => {
  const spine = spineFixture('zz');
  const [s1, s2] = spine.sections as [
    (typeof spine.sections)[number],
    (typeof spine.sections)[number],
  ];
  const approve = <T extends { approvals: unknown[] }>(part: T): T => ({
    ...part,
    approvals: [...part.approvals, approval(designHash(part))],
  });

  it('is false before approval and true after', () => {
    expect(isSectionApproved(s1)).toBe(false);
    expect(isSectionApproved(approve(s1))).toBe(true);
  });

  it('is false after any edit to that section, and unchanged by an edit to another', () => {
    const a1 = approve(s1);
    const a2 = approve(s2);
    const edited1 = { ...a1, units: a1.units.map((u) => ({ ...u, canDo: `${u.canDo}.` })) };
    expect(isSectionApproved(edited1)).toBe(false);
    // Section 2 is untouched by section 1's edit.
    expect(isSectionApproved(a2)).toBe(true);
  });

  it('wasSectionApproved is true for an earlier approved hash', () => {
    const a1 = approve(s1);
    const earlier = designHash(s1);
    const edited = { ...a1, cefrLevel: 'A2' as const };
    expect(isSectionApproved(edited)).toBe(false);
    expect(wasSectionApproved(edited, earlier)).toBe(true);
    expect(wasSectionApproved(edited, 'b'.repeat(64))).toBe(false);
  });

  it('a plan section approval is also bound to its spine section hash', () => {
    const planSection = { sectionId: 'p1', spineSectionId: s1.spineSectionId, approvals: [] };
    const approved = {
      ...planSection,
      approvals: [approval(designHash(planSection), designHash(s1))],
    };
    expect(isSectionApproved(approved, s1)).toBe(true);
    const spineEdited = { ...s1, units: s1.units.slice(0, -1) };
    expect(isSectionApproved(approved, spineEdited)).toBe(false);
  });
});
