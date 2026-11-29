// T168 (TDD): the pure approval-policy functions (research A18; data-model.md ApprovalRecord;
// contracts/language-bundle.md; FR-061 to FR-064; constitution Principle IV v2.0.0, VII). This is
// part of the safety gate. Cases run for `yo` and `zz-synthetic`.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  automatedVerdict,
  canEnableAutoWithAudit,
  isApprovalValid,
  policyEntryFor,
  policyInForce,
  shouldRevert,
  type AuditOutcome,
  type CheckResult,
  type EnableFacts,
  type ValidationResult,
} from '../src/approval-policy.ts';
import {
  approvalPolicySchema,
  policyChangeSchema,
  policyHistoryFrom,
  type PolicyChange,
  type PolicyHistory,
} from '../src/bundle.ts';

const bar = { minAgreement: 0.98, minSample: 300, maxFalseApprove: 0.01, auditWindow: 100 };
const shadow = { mode: 'shadow' as const, threshold: 0.9, bar };
const human = { mode: 'human' as const, threshold: 0.9, bar };
const auto = { mode: 'auto_with_audit' as const, threshold: 0.9, auditRate: 0.1, bar };

const T0 = '2026-11-28T00:00:00Z'; // created
const T1 = '2026-12-01T00:00:00Z'; // v2: text → auto_with_audit
const T2 = '2026-12-10T00:00:00Z'; // v3: automatic reversion of text to shadow
const T3 = '2026-12-20T00:00:00Z'; // v4: text back to auto_with_audit, threshold 0.95

const report = (over: Record<string, unknown> = {}) => ({
  reportId: 'r1',
  window: { from: '2026-11-01T00:00:00Z', to: '2026-11-30T00:00:00Z' },
  threshold: 0.9,
  sampleSize: 400,
  agreement: 0.99,
  falseApproveRate: 0.005,
  perCheck: {},
  ...over,
});

function change(over: Partial<PolicyChange> & { changeId: string }): PolicyChange {
  return policyChangeSchema.parse({
    at: T0,
    policyVersion: 1,
    contentType: 'text',
    from: null,
    to: 'shadow',
    entry: shadow,
    reason: 'created',
    rationale: 'test',
    evidence: null,
    actor: 'maintainer',
    ...over,
  });
}

function history(lang: string, extra: PolicyChange[] = []): PolicyHistory {
  const log = [
    change({ changeId: 'c-text' }),
    change({ changeId: 'c-word', contentType: 'text.word' }),
    change({ changeId: 'c-audio', contentType: 'audio' }),
    ...extra,
  ];
  const r = policyHistoryFrom({ languageCode: lang, policyId: `${lang}.approval` }, log);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const toAuto = change({
  changeId: 'v2',
  at: T1,
  policyVersion: 2,
  from: 'shadow',
  to: 'auto_with_audit',
  entry: auto,
  reason: 'manual',
  evidence: report(),
});
const revert = change({
  changeId: 'v3',
  at: T2,
  policyVersion: 3,
  from: 'auto_with_audit',
  to: 'shadow',
  entry: shadow,
  reason: 'autoRevert',
});
const backToAuto = change({
  changeId: 'v4',
  at: T3,
  policyVersion: 4,
  from: 'shadow',
  to: 'auto_with_audit',
  entry: { ...auto, threshold: 0.95 },
  reason: 'manual',
  evidence: report({ threshold: 0.95, window: { from: '2026-12-11T00:00:00Z', to: T3 } }),
});

const check = (verdict: CheckResult['verdict'], over: Partial<CheckResult> = {}): CheckResult => ({
  checkId: `check-${verdict}`,
  adapter: 'stub',
  adapterVersion: '1',
  verdict,
  score: verdict === 'pass' ? 1 : 0.5,
  ...over,
});
const validation = (
  score: number,
  checks: CheckResult[] = [check('pass')],
  verdict: ValidationResult['verdict'] = 'approve',
): ValidationResult => ({
  runId: 'run-1',
  itemId: 'x.item',
  itemVersion: 1,
  at: T1,
  score,
  verdict,
  checks,
});

describe.each(['yo', 'zz-synthetic'])('approval policy (%s)', (lang) => {
  const policyId = `${lang}.approval`;
  const humanRecord = (
    approvedAt: string,
    version: number,
    mode: string,
    contentType = 'text',
  ) => ({
    status: 'approved',
    baseline: 'Standard Test',
    validation: validation(0.5, [check('fail')], 'review'),
    approver: { kind: 'human', reviewerId: 'reviewer-1' },
    policy: { policyId, policyVersion: version, contentType, mode },
    approvedAt,
  });
  const autoRecord = (
    approvedAt: string,
    version: number,
    mode = 'auto_with_audit',
    v = validation(0.95),
  ) => ({
    status: 'approved',
    baseline: 'Standard Test',
    validation: v,
    approver: { kind: 'automated', policyId, policyVersion: version },
    policy: { policyId, policyVersion: version, contentType: 'text', mode },
    approvedAt,
  });

  describe('policyInForce', () => {
    const h = history(lang, [toAuto, revert]);

    it('returns the version in force at a moment, for an exact content type', () => {
      expect(policyInForce(h, lang, 'text', T0)).toMatchObject({
        version: 1,
        entry: { mode: 'shadow' },
      });
      expect(policyInForce(h, lang, 'text', '2026-12-05T00:00:00Z')).toMatchObject({
        version: 2,
        policyId,
        contentType: 'text',
        entry: { mode: 'auto_with_audit' },
      });
      expect(policyInForce(h, lang, 'text', T2)).toMatchObject({
        version: 3,
        entry: { mode: 'shadow' },
      });
      // Unchanged content types carry over to later versions.
      expect(policyInForce(h, lang, 'audio', T2)).toMatchObject({
        version: 3,
        entry: { mode: 'shadow' },
      });
    });

    it('returns nothing before the first version, for another language, or an undeclared type', () => {
      expect(policyInForce(h, lang, 'text', '2026-11-27T00:00:00Z')).toBeUndefined();
      expect(policyInForce(h, 'zz-other', 'text', T1)).toBeUndefined();
      expect(policyInForce(h, lang, 'image', T1)).toBeUndefined();
      expect(policyInForce(h, lang, 'text.sentence', T1)).toBeUndefined();
    });
  });

  describe('automatedVerdict', () => {
    it('approves only with no fail or error and the score at or above the threshold', () => {
      expect(automatedVerdict(validation(0.9), auto)).toBe('approve');
      expect(automatedVerdict(validation(0.89), auto)).toBe('review');
      expect(automatedVerdict(validation(0.99, [check('pass'), check('fail')]), auto)).toBe(
        'review',
      );
      expect(automatedVerdict(validation(0.99, [check('pass'), check('error')]), auto)).toBe(
        'review',
      );
      expect(automatedVerdict(validation(0.99, [check('pass'), check('flag')]), auto)).toBe(
        'approve',
      );
      expect(automatedVerdict(validation(0.99), { ...auto, threshold: 0.995 })).toBe('review');
    });

    it('is computed the same way under every mode', () => {
      for (const entry of [shadow, human, auto]) {
        expect(automatedVerdict(validation(0.95), entry)).toBe('approve');
      }
    });

    it('informational checks never change the verdict', () => {
      const info = (v: CheckResult['verdict']) =>
        check(v, { checkId: `info-${v}`, informational: true });
      for (const v of ['fail', 'error', 'flag', 'pass'] as const) {
        expect(automatedVerdict(validation(0.95, [check('pass'), info(v)]), auto)).toBe('approve');
        expect(automatedVerdict(validation(0.5, [check('pass'), info(v)]), auto)).toBe('review');
      }
    });
  });

  describe('policyEntryFor', () => {
    const policy = approvalPolicySchema.parse({
      languageCode: lang,
      policyId,
      version: 1,
      contentTypes: { text: shadow, 'text.word': human },
    });

    it('matches the exact content type, with no inheritance from text to text.word', () => {
      expect(policyEntryFor({ kind: 'text', contentType: 'text.word' }, policy)).toEqual({
        ok: true,
        contentType: 'text.word',
        entry: expect.objectContaining({ mode: 'human' }),
      });
      const strict = approvalPolicySchema.parse({ ...policy, contentTypes: { text: shadow } });
      expect(policyEntryFor({ kind: 'text', contentType: 'text.word' }, strict)).toEqual({
        ok: false,
        code: 'UNDECLARED_CONTENT_TYPE',
        contentType: 'text.word',
      });
    });

    it('reports a mistyped type, and uses the kind when none is declared', () => {
      expect(policyEntryFor({ kind: 'text', contentType: 'text.wrod' }, policy)).toMatchObject({
        ok: false,
        code: 'UNDECLARED_CONTENT_TYPE',
      });
      expect(policyEntryFor({ kind: 'text' }, policy)).toMatchObject({
        ok: true,
        contentType: 'text',
      });
      expect(policyEntryFor({ kind: 'audio' }, policy)).toMatchObject({
        ok: false,
        contentType: 'audio',
      });
    });
  });

  describe('isApprovalValid', () => {
    const h = history(lang, [toAuto, revert, backToAuto]);
    const valid = (r: unknown) => isApprovalValid(r, h).valid;

    it('a human approval is valid under every mode', () => {
      expect(valid(humanRecord('2026-11-29T00:00:00Z', 1, 'shadow'))).toBe(true);
      expect(valid(humanRecord('2026-12-05T00:00:00Z', 2, 'auto_with_audit'))).toBe(true);
      expect(valid(humanRecord('2026-12-15T00:00:00Z', 3, 'shadow'))).toBe(true);
      const humanOnly = history(lang, [
        change({
          changeId: 'h2',
          at: T1,
          policyVersion: 2,
          from: 'shadow',
          to: 'human',
          entry: human,
          reason: 'manual',
        }),
      ]);
      expect(
        isApprovalValid(humanRecord('2026-12-05T00:00:00Z', 2, 'human'), humanOnly).valid,
      ).toBe(true);
    });

    it('an automated approval is valid only under auto_with_audit in force at approvedAt', () => {
      expect(valid(autoRecord('2026-12-05T00:00:00Z', 2))).toBe(true);
      // Under shadow nothing automated can approve, whatever the record claims.
      expect(valid(autoRecord('2026-11-29T00:00:00Z', 1, 'shadow'))).toBe(false);
      expect(valid(autoRecord('2026-11-29T00:00:00Z', 1))).toBe(false);
      expect(valid(autoRecord('2026-12-15T00:00:00Z', 3))).toBe(false);
      // A record claiming a version that was not in force then.
      expect(valid(autoRecord('2026-12-15T00:00:00Z', 2))).toBe(false);
    });

    it('an automated approval needs an approve verdict under that version’s threshold', () => {
      expect(
        valid(autoRecord('2026-12-05T00:00:00Z', 2, 'auto_with_audit', validation(0.85))),
      ).toBe(false);
      expect(
        valid(
          autoRecord(
            '2026-12-05T00:00:00Z',
            2,
            'auto_with_audit',
            validation(0.95, [check('pass'), check('error')]),
          ),
        ),
      ).toBe(false);
      // v4 raised the threshold to 0.95: 0.93 approved under v2 but not under v4.
      expect(
        valid(autoRecord('2026-12-05T00:00:00Z', 2, 'auto_with_audit', validation(0.93))),
      ).toBe(true);
      expect(
        valid(autoRecord('2026-12-25T00:00:00Z', 4, 'auto_with_audit', validation(0.93))),
      ).toBe(false);
      // A recorded `approve` that the scores do not support is refused.
      expect(
        valid(
          autoRecord(
            '2026-12-05T00:00:00Z',
            2,
            'auto_with_audit',
            validation(0.5, [check('pass')], 'approve'),
          ),
        ),
      ).toBe(false);
    });

    it('an approval made before a policy change stays valid after it (FR-064)', () => {
      // The v2 automated approval is still valid with v3 (reversion) and v4 in the history.
      const later = history(lang, [toAuto, revert, backToAuto]);
      expect(isApprovalValid(autoRecord('2026-12-05T00:00:00Z', 2), later).valid).toBe(true);
      expect(isApprovalValid(humanRecord('2026-11-29T00:00:00Z', 1, 'shadow'), later).valid).toBe(
        true,
      );
    });

    it('a record without approver, policy or validation is invalid', () => {
      for (const key of ['approver', 'policy', 'validation', 'approvedAt']) {
        const r: Record<string, unknown> = humanRecord('2026-11-29T00:00:00Z', 1, 'shadow');
        delete r[key];
        expect(valid(r)).toBe(false);
      }
      expect(
        valid({ ...humanRecord('2026-11-29T00:00:00Z', 1, 'shadow'), status: 'in_review' }),
      ).toBe(false);
      expect(valid(undefined)).toBe(false);
    });

    it('is invalid for another policy, mode or content type than the one in force', () => {
      expect(
        valid({
          ...humanRecord('2026-11-29T00:00:00Z', 1, 'shadow'),
          policy: { policyId: 'other', policyVersion: 1, contentType: 'text', mode: 'shadow' },
        }),
      ).toBe(false);
      expect(valid(humanRecord('2026-11-29T00:00:00Z', 1, 'human'))).toBe(false);
      expect(valid(humanRecord('2026-11-29T00:00:00Z', 1, 'shadow', 'image'))).toBe(false);
      const wrongApprover = {
        ...autoRecord('2026-12-05T00:00:00Z', 2),
        approver: { kind: 'automated', policyId, policyVersion: 4 },
      };
      expect(valid(wrongApprover)).toBe(false);
    });
  });

  describe('canEnableAutoWithAudit', () => {
    const cleared = {
      id: 'res-1',
      kind: 'tool',
      name: 'r',
      source: 's',
      licence: { id: 'MIT', commercialUse: 'yes', shareAlike: 'no', attribution: 'yes' },
      audit: { status: 'cleared', auditedAt: T0, auditor: 'a', notes: '' },
      allowedUses: ['validation'],
    } as const;
    const pending = {
      ...cleared,
      id: 'res-2',
      licence: { ...cleared.licence, commercialUse: 'unknown' },
      audit: { status: 'pending', auditedAt: null, auditor: null, notes: '' },
      allowedUses: [],
    } as const;
    const v = (over: Record<string, unknown> = {}) => ({
      id: 'v1',
      adapter: 'real',
      contentTypes: ['text'],
      weight: 1,
      options: {},
      informational: false,
      resources: ['res-1'],
      ...over,
    });
    const facts = (over: Record<string, unknown> = {}): EnableFacts =>
      ({
        validators: [v()],
        resources: [cleared, pending],
        history: history(lang),
        testOnlyAdapters: new Set(['stub']),
        ...over,
      }) as unknown as EnableFacts;
    const target = { contentType: 'text', threshold: 0.9, bar };
    const reasons = (r: ReturnType<typeof canEnableAutoWithAudit>) => (r.ok ? [] : r.reasons);

    it('allows a move backed by evidence that meets the bar', () => {
      expect(reasons(canEnableAutoWithAudit(report(), target, facts()))).toEqual([]);
      // At exactly the bar.
      const edge = report({ sampleSize: 300, agreement: 0.98, falseApproveRate: 0.01 });
      expect(reasons(canEnableAutoWithAudit(edge, target, facts()))).toEqual([]);
    });

    it.each([
      [{ sampleSize: 299 }, 'SAMPLE_BELOW_BAR'],
      [{ agreement: 0.979 }, 'AGREEMENT_BELOW_BAR'],
      [{ falseApproveRate: 0.011 }, 'FALSE_APPROVE_ABOVE_BAR'],
      [{ threshold: 0.85 }, 'THRESHOLD_MISMATCH'],
    ])('refuses evidence %j (%s)', (over, reason) => {
      expect(reasons(canEnableAutoWithAudit(report(over), target, facts()))).toEqual([reason]);
    });

    it('refuses evidence from before the latest reversion of that content type', () => {
      const h = history(lang, [toAuto, revert]);
      const before = report({
        window: { from: '2026-12-01T00:00:00Z', to: '2026-12-12T00:00:00Z' },
      });
      expect(reasons(canEnableAutoWithAudit(before, target, facts({ history: h })))).toEqual([
        'EVIDENCE_BEFORE_REVERSION',
      ]);
      const after = report({
        window: { from: '2026-12-11T00:00:00Z', to: '2026-12-19T00:00:00Z' },
      });
      expect(reasons(canEnableAutoWithAudit(after, target, facts({ history: h })))).toEqual([]);
      // A reversion of another content type does not count.
      expect(
        reasons(
          canEnableAutoWithAudit(
            before,
            { ...target, contentType: 'audio' },
            facts({ history: h, validators: [v({ contentTypes: ['audio'] })] }),
          ),
        ),
      ).toEqual([]);
    });

    it('refuses a content type with no scoring validators', () => {
      for (const validators of [
        [],
        [v({ informational: true, weight: 0 })],
        [v({ contentTypes: ['audio'] })],
        [v({ contentTypes: ['text.word'] })],
      ]) {
        expect(reasons(canEnableAutoWithAudit(report(), target, facts({ validators })))).toEqual([
          'NO_VALIDATORS',
        ]);
      }
      // A validator for `text` applies to `text.word` (prefix matching adds checks).
      expect(
        reasons(canEnableAutoWithAudit(report(), { ...target, contentType: 'text.word' }, facts())),
      ).toEqual([]);
    });

    it('refuses a testOnly validator', () => {
      const validators = [v(), v({ id: 'v2', adapter: 'stub', resources: [] })];
      expect(reasons(canEnableAutoWithAudit(report(), target, facts({ validators })))).toEqual([
        'TEST_ONLY_VALIDATOR',
      ]);
    });

    it('refuses a referenced resource that is not cleared for validation', () => {
      expect(
        reasons(
          canEnableAutoWithAudit(
            report(),
            target,
            facts({ validators: [v({ resources: ['res-2'] })] }),
          ),
        ),
      ).toEqual(['RESOURCE_NOT_CLEARED']);
      const lookupOnly = { ...cleared, allowedUses: ['lookup'] };
      expect(
        reasons(canEnableAutoWithAudit(report(), target, facts({ resources: [lookupOnly] }))),
      ).toEqual(['RESOURCE_NOT_CLEARED']);
      // Informational validators applying to the type count too: their evidence must be clean.
      const validators = [
        v(),
        v({ id: 'v2', informational: true, weight: 0, resources: ['res-2'] }),
      ];
      expect(reasons(canEnableAutoWithAudit(report(), target, facts({ validators })))).toEqual([
        'RESOURCE_NOT_CLEARED',
      ]);
    });

    it('reports every reason at once', () => {
      const r = canEnableAutoWithAudit(
        report({ sampleSize: 1, agreement: 0.5 }),
        target,
        facts({ validators: [] }),
      );
      expect(reasons(r)).toEqual(['SAMPLE_BELOW_BAR', 'AGREEMENT_BELOW_BAR', 'NO_VALIDATORS']);
    });
  });

  describe('shouldRevert', () => {
    const smallBar = { ...bar, minAgreement: 0.9, maxFalseApprove: 0.05, auditWindow: 20 };
    const confirm: AuditOutcome = { decision: 'confirm', agreed: true };
    const reject: AuditOutcome = { decision: 'reject', agreed: false };
    const many = (n: number, a: AuditOutcome) => Array.from({ length: n }, () => a);

    it('does not revert with no audits, or with audits that meet the bar', () => {
      expect(shouldRevert([], smallBar)).toBe(false);
      expect(shouldRevert(many(20, confirm), smallBar)).toBe(false);
    });

    it('reverts when agreement falls below the bar, or false approvals rise above it', () => {
      expect(
        shouldRevert([...many(18, confirm), ...many(2, reject)], {
          ...smallBar,
          maxFalseApprove: 1,
        }),
      ).toBe(false);
      expect(
        shouldRevert([...many(17, confirm), ...many(3, reject)], {
          ...smallBar,
          maxFalseApprove: 1,
        }),
      ).toBe(true);
      expect(shouldRevert([...many(19, confirm), reject], { ...smallBar, minAgreement: 0 })).toBe(
        false,
      );
      expect(
        shouldRevert([...many(18, confirm), ...many(2, reject)], { ...smallBar, minAgreement: 0 }),
      ).toBe(true);
    });

    it('looks only at the last auditWindow audits', () => {
      const old = many(10, reject);
      expect(shouldRevert([...old, ...many(20, confirm)], smallBar)).toBe(false);
      expect(shouldRevert([...many(20, confirm), ...old], smallBar)).toBe(true);
    });

    it('is monotonic in disagreements (property)', () => {
      const outcome = fc.boolean().map((ok): AuditOutcome => (ok ? confirm : reject));
      const barArb = fc.record({
        minAgreement: fc.double({ min: 0, max: 1, noNaN: true }),
        minSample: fc.constant(1),
        maxFalseApprove: fc.double({ min: 0, max: 1, noNaN: true }),
        auditWindow: fc.integer({ min: 1, max: 30 }),
      });
      fc.assert(
        fc.property(fc.array(outcome, { maxLength: 60 }), fc.nat(), barArb, (audits, i, b) => {
          if (audits.length === 0) return;
          const worse = audits.map((a, k) => (k === i % audits.length ? reject : a));
          if (shouldRevert(audits, b)) expect(shouldRevert(worse, b)).toBe(true);
        }),
      );
    });
  });
});
