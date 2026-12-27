// T016, T170: ContentItem schema, its ApprovalRecord and the approval state machine.
import { describe, expect, it } from 'vitest';
import { contentTypeOf } from '../src/bundle.ts';
import {
  APPROVAL_TRANSITIONS,
  approvalStatusSchema,
  canTransition,
  contentItemSchema,
  itemVersionConflicts,
} from '../src/item.ts';
import { automatedApproval, humanApproval, messages, sha, validItem } from './fixtures.ts';

const parse = (i: unknown) => contentItemSchema.safeParse(i);

describe('contentItemSchema', () => {
  it('accepts a valid approved text item', () => {
    expect(parse(validItem()).success).toBe(true);
  });

  it.each(['text', 'audio', 'image'])('accepts kind %s', (kind) => {
    const media = kind === 'text' ? {} : { mediaPath: 'media/a', sha256: sha('c'), bytes: 10 };
    const approval = humanApproval('xx.word.one', 'xx-test', kind);
    // Audio is always AI-synthesised (T233; content-schema/tests/provenance.test.ts).
    const provenance =
      kind === 'audio'
        ? {
            origin: 'aiSynthesized',
            provider: 'p',
            model: 'm',
            voiceId: 'v',
            voiceName: 'V',
            voiceLocale: 'und',
            settings: {},
            sourceItemId: 'xx.word.one',
            sourceItemVersion: 1,
            fingerprint: sha('d'),
            createdAt: '2026-11-28T12:00:00Z',
          }
        : undefined;
    expect(
      parse(validItem({ kind, ...media, approval, ...(provenance ? { provenance } : {}) })).success,
    ).toBe(true);
  });

  it('rejects text that is not NFC', () => {
    expect(messages(parse(validItem({ text: 'bo\u0323\u0301' })))).toContain('notNfc');
  });

  it('requires text for text items and media fields for media items', () => {
    expect(messages(parse(validItem({ text: undefined })))).toContain('textRequired');
    expect(messages(parse(validItem({ kind: 'audio' })))).toContain('mediaFieldRequired');
  });

  it('requires a version of at least 1', () => {
    expect(parse(validItem({ version: 0 })).success).toBe(false);
    expect(parse(validItem({ version: 1.5 })).success).toBe(false);
  });

  describe('provenance (Principle IV)', () => {
    it('is required', () => {
      expect(parse(validItem({ provenance: undefined })).success).toBe(false);
    });
    it('aiDrafted needs provider, model and prompt', () => {
      const ai = {
        origin: 'aiDrafted',
        provider: 'p',
        model: 'm',
        promptId: 'draft.sentence',
        promptVersion: '1',
        createdAt: '2026-11-28T12:00:00Z',
      };
      expect(parse(validItem({ provenance: ai })).success).toBe(true);
      expect(parse(validItem({ provenance: { ...ai, model: undefined } })).success).toBe(false);
    });
    it('humanAuthored needs an author', () => {
      expect(
        parse(
          validItem({ provenance: { origin: 'humanAuthored', createdAt: '2026-11-28T12:00:00Z' } }),
        ).success,
      ).toBe(false);
    });
    it('rejects unknown origins', () => {
      expect(
        parse(validItem({ provenance: { origin: 'scraped', createdAt: '2026-11-28T12:00:00Z' } }))
          .success,
      ).toBe(false);
    });
  });

  describe('approval (ApprovalRecord; data-model.md; T170)', () => {
    const approval = (over: Record<string, unknown> = {}) => ({ ...humanApproval(), ...over });
    const withApproval = (a: unknown, over: Record<string, unknown> = {}) =>
      parse(validItem({ approval: a, ...over }));

    it('accepts human and automated approvals', () => {
      expect(withApproval(humanApproval()).error?.issues ?? []).toEqual([]);
      expect(withApproval(automatedApproval()).error?.issues ?? []).toEqual([]);
    });

    it('the old `review` field is gone', () => {
      const { approval: _a, ...rest } = validItem();
      const old = {
        status: 'approved',
        reviewerId: 'r',
        reviewedAt: '2026-11-28T12:00:00Z',
        baseline: 'b',
      };
      expect(parse({ ...rest, review: old }).success).toBe(false);
    });

    it.each(['approver', 'policy', 'approvedAt', 'validation'])('approved requires %s', (key) => {
      const a: Record<string, unknown> = approval();
      delete a[key];
      expect(messages(withApproval(a))).toContain('approvalIncomplete');
    });

    it('a human approver requires reviewerId; an automated one policyId and policyVersion', () => {
      expect(withApproval(approval({ approver: { kind: 'human' } })).success).toBe(false);
      const auto = automatedApproval();
      expect(
        withApproval({ ...auto, approver: { kind: 'automated', policyId: auto.policy.policyId } })
          .success,
      ).toBe(false);
      expect(
        withApproval({ ...auto, approver: { kind: 'automated', policyVersion: 2 } }).success,
      ).toBe(false);
      expect(withApproval(approval({ approver: { kind: 'robot', reviewerId: 'x' } })).success).toBe(
        false,
      );
    });

    it('an automated approver must name the policy version recorded', () => {
      const auto = automatedApproval();
      const a = { ...auto, approver: { ...auto.approver, policyVersion: 3 } };
      expect(messages(withApproval(a))).toContain('approverPolicyMismatch');
    });

    it('validation.checks[] holds per-check results', () => {
      const a = approval();
      expect(withApproval({ ...a, validation: { ...a.validation, checks: [] } }).success).toBe(
        false,
      );
      const bad = { ...a.validation, checks: [{ checkId: 'x', verdict: 'maybe', score: 1 }] };
      expect(withApproval({ ...a, validation: bad }).success).toBe(false);
      const scored = { ...a.validation, checks: [{ ...a.validation.checks[0], score: 2 }] };
      expect(withApproval({ ...a, validation: scored }).success).toBe(false);
    });

    it('validation is required from auto_checked onward, but not when drafted', () => {
      for (const status of ['auto_checked', 'in_review', 'changes_requested']) {
        expect(messages(withApproval({ status, baseline: 'Standard Test' }))).toContain(
          'validationRequired',
        );
      }
      expect(withApproval({ status: 'drafted', baseline: 'Standard Test' }).success).toBe(true);
    });

    it('a withdrawn status needs withdrawn: true', () => {
      const a = { status: 'withdrawn', baseline: 'Standard Test' };
      expect(messages(withApproval(a))).toContain('withdrawnFlagRequired');
      expect(withApproval(a, { withdrawn: true }).success).toBe(true);
    });

    it('rejects unknown statuses', () => {
      expect(withApproval({ status: 'published', baseline: 'x' }).success).toBe(false);
    });

    it('agreement has the documented shape and must be consistent', () => {
      const agreement = { automatedVerdict: 'approve', humanDecision: 'approve', agreed: true };
      expect(withApproval(approval({ agreement })).success).toBe(true);
      expect(
        withApproval(approval({ agreement: { ...agreement, humanDecision: 'reject' } })).success,
      ).toBe(false);
      expect(
        messages(withApproval(approval({ agreement: { ...agreement, agreed: false } }))),
      ).toContain('agreementInconsistent');
      const disagree = { automatedVerdict: 'review', humanDecision: 'approve', agreed: false };
      expect(withApproval(approval({ agreement: disagree })).success).toBe(true);
    });

    it('audit has the documented shape, and only for automated approvals', () => {
      const audit = {
        auditorId: 'auditor-1',
        at: '2026-12-06T12:00:00Z',
        decision: 'confirm',
        agreed: true,
      };
      expect(withApproval({ ...automatedApproval(), audit }).error?.issues ?? []).toEqual([]);
      expect(
        withApproval({ ...automatedApproval(), audit: { ...audit, decision: 'maybe' } }).success,
      ).toBe(false);
      expect(
        messages(withApproval({ ...automatedApproval(), audit: { ...audit, agreed: false } })),
      ).toContain('agreementInconsistent');
      expect(messages(withApproval(approval({ audit })))).toContain('auditNeedsAutomatedApproval');
    });
  });

  describe('contentType (data-model.md ContentItem.contentType)', () => {
    it('is optional, and defaults to the kind', () => {
      expect(parse(validItem()).data?.contentType).toBeUndefined();
      expect(contentTypeOf(validItem() as { kind: string })).toBe('text');
    });

    it('accepts a finer type whose first segment is the kind', () => {
      const r = parse(
        validItem({
          contentType: 'text.word',
          approval: humanApproval('xx.word.one', 'xx-test', 'text.word'),
        }),
      );
      expect(r.error?.issues ?? []).toEqual([]);
    });

    it('rejects a first segment other than the kind, and invalid types', () => {
      expect(messages(parse(validItem({ contentType: 'audio.word' })))).toContain(
        'contentTypeKind',
      );
      expect(parse(validItem({ contentType: 'text.Word' })).success).toBe(false);
    });

    it('the approval names the item’s own content type', () => {
      expect(messages(parse(validItem({ contentType: 'text.word' })))).toContain(
        'approvalContentTypeMismatch',
      );
    });

    it('is part of the item version: the same version with a different contentType is refused', () => {
      const a = contentItemSchema.parse(validItem());
      const b = contentItemSchema.parse(
        validItem({
          contentType: 'text.word',
          approval: humanApproval('xx.word.one', 'xx-test', 'text.word'),
        }),
      );
      expect(itemVersionConflicts([a, b])).toEqual([{ itemId: 'xx.word.one', version: 1 }]);
      expect(itemVersionConflicts([a, { ...b, version: 2 }])).toEqual([]);
      expect(itemVersionConflicts([a, a])).toEqual([]);
    });
  });
});

describe('approval state machine (data-model.md)', () => {
  it('covers every status', () => {
    expect(Object.keys(APPROVAL_TRANSITIONS).sort()).toEqual(
      [...approvalStatusSchema.options].sort(),
    );
  });
  it.each([
    ['drafted', 'auto_checked', 'human'],
    ['auto_checked', 'in_review', 'human'],
    ['in_review', 'approved', 'human'],
    ['in_review', 'changes_requested', 'human'],
    ['changes_requested', 'drafted', 'human'],
    ['auto_checked', 'approved', 'automated'],
    ['approved', 'drafted', 'human'],
    ['approved', 'withdrawn', 'human'],
  ] as const)('allows %s \u2192 %s (%s)', (from, to, by) => {
    expect(canTransition(from, to, by)).toBe(true);
  });
  it.each([
    ['drafted', 'approved', 'human'],
    ['drafted', 'approved', 'automated'],
    ['auto_checked', 'approved', 'human'],
    ['in_review', 'approved', 'automated'],
    ['drafted', 'in_review', 'human'],
    ['changes_requested', 'approved', 'human'],
    ['withdrawn', 'approved', 'human'],
    ['approved', 'in_review', 'human'],
  ] as const)('forbids %s \u2192 %s (%s)', (from, to, by) => {
    expect(canTransition(from, to, by)).toBe(false);
  });
  it('only a reviewer approves from in_review, and only automation from auto_checked', () => {
    const into = (by: 'human' | 'automated') =>
      approvalStatusSchema.options.filter((s) => canTransition(s, 'approved', by));
    expect(into('human')).toEqual(['in_review']);
    expect(into('automated')).toEqual(['auto_checked']);
  });
  it('content correct returns the item to drafted (a new version)', () => {
    expect(APPROVAL_TRANSITIONS.approved).toContain('drafted');
  });
});
