// T176 (TDD): the Validator interface (contracts/language-bundle.md "Validator interface"; research
// A19): the registry, aggregation, fail-closed running, the stub adapter, and resource clearance.
import { describe, expect, it } from 'vitest';
import type { ContentItem, LanguageProfile, Resource } from '@soro/content-schema';
import { aggregate, safeValidate } from '../../src/validators/aggregate.ts';
import type { CheckResult, Validator } from '../../src/validators/interface.ts';
import {
  createValidator,
  defaultRegistry,
  registryOf,
  resolveResources,
} from '../../src/validators/registry.ts';
import { stubValidator } from '../../src/validators/stub.ts';

const item = (text: string) =>
  ({
    itemId: 'zz.w1',
    version: 1,
    languageCode: 'zz-synthetic',
    kind: 'text',
    text,
  }) as ContentItem;
const profile = {} as LanguageProfile;
const req = (text = 'abc', options: Record<string, unknown> = {}) => ({
  item: item(text),
  profile,
  resources: [],
  options,
});
const check = (verdict: CheckResult['verdict'], score: number, checkId = 'c'): CheckResult => ({
  checkId,
  adapter: 'a',
  adapterVersion: '1',
  verdict,
  score,
});

describe('registry', () => {
  it('resolves adapters by name', () => {
    const r = createValidator(defaultRegistry, 'stub');
    expect(r.ok && r.value.adapter).toBe('stub');
  });

  it('an unknown name is an error', () => {
    expect(createValidator(defaultRegistry, 'nope')).toEqual({
      ok: false,
      code: 'ADAPTER_UNKNOWN',
      message: 'nope',
    });
  });

  it('a registry built for tests holds exactly the adapters given', () => {
    const v = stubValidator();
    const reg = registryOf({ mine: { testOnly: true, create: () => v } });
    expect(reg.lookup('stub')).toBeUndefined();
    expect(createValidator(reg, 'mine')).toEqual({ ok: true, value: v });
  });
});

describe('aggregate', () => {
  const base = { runId: 'r1', item: item('x'), at: '2026-12-04T00:00:00Z', threshold: 0.8 };

  it('gives a weighted score, with informational checks at weight 0', () => {
    const v = aggregate({
      ...base,
      checks: [
        { result: check('pass', 1, 'a'), weight: 3 },
        { result: check('flag', 0.5, 'b'), weight: 1 },
        { result: check('flag', 0, 'c'), weight: 0, informational: true },
      ],
    });
    expect(v.score).toBeCloseTo((3 * 1 + 0.5) / 4);
    expect(v.checks.map((c) => c.checkId)).toEqual(['a', 'b', 'c']);
    expect(v).toMatchObject({ runId: 'r1', itemId: 'zz.w1', itemVersion: 1 });
  });

  it('approves only with no fail or error and a score at or above the threshold', () => {
    const run = (verdicts: CheckResult['verdict'][], score = 1) =>
      aggregate({ ...base, checks: verdicts.map((v) => ({ result: check(v, score), weight: 1 })) })
        .verdict;
    expect(run(['pass', 'pass'])).toBe('approve');
    expect(run(['pass', 'flag'])).toBe('approve');
    expect(run(['pass', 'fail'])).toBe('review');
    expect(run(['pass', 'error'])).toBe('review');
    expect(run(['pass'], 0.79)).toBe('review');
    expect(run(['pass'], 0.8)).toBe('approve');
  });

  it('an informational fail still sends the item to review (fail closed)', () => {
    const v = aggregate({
      ...base,
      checks: [
        { result: check('pass', 1), weight: 1 },
        { result: check('error', 0), weight: 0, informational: true },
      ],
    });
    expect(v.verdict).toBe('review');
  });

  it('no weighted checks gives score 0 and review', () => {
    expect(aggregate({ ...base, checks: [] })).toMatchObject({ score: 0, verdict: 'review' });
  });
});

describe('safeValidate: fail closed', () => {
  const adapter = (validate: Validator['validate']): Validator => ({
    adapter: 'x',
    version: '1',
    validate,
  });

  it('an adapter that throws yields error', async () => {
    const r = await safeValidate(
      adapter(() => Promise.reject(new Error('boom'))),
      req(),
      'c1',
    );
    expect(r).toMatchObject({ checkId: 'c1', adapter: 'x', verdict: 'error', score: 0 });
  });

  it('an adapter that times out yields error', async () => {
    const r = await safeValidate(
      adapter(() => new Promise(() => {})),
      req(),
      'c1',
      {
        timeoutMs: 20,
      },
    );
    expect(r.verdict).toBe('error');
    expect(r.details?.[0]?.message).toMatch(/timeout/);
  });

  it('malformed output yields error', async () => {
    for (const bad of [null, {}, { verdict: 'maybe', score: 1 }, { verdict: 'pass', score: 2 }]) {
      const r = await safeValidate(
        adapter(() => Promise.resolve(bad as never)),
        req(),
        'c1',
      );
      expect(r.verdict).toBe('error');
    }
  });

  it('a good result keeps the config check ID and the adapter version', async () => {
    const r = await safeValidate(stubValidator(), req(), 'c1');
    expect(r).toMatchObject({
      checkId: 'c1',
      adapter: 'stub',
      adapterVersion: '1',
      verdict: 'pass',
    });
  });
});

describe('stub adapter', () => {
  it('is testOnly and deterministic, driven by options', async () => {
    expect(defaultRegistry.lookup('stub')?.testOnly).toBe(true);
    const v = stubValidator();
    const opts = { flagContains: 'q', failContains: 'zz' };
    const a = await v.validate(req('abc', opts));
    const b = await v.validate(req('abc', opts));
    expect(a).toEqual(b);
    expect(a.verdict).toBe('pass');
    expect((await v.validate(req('aqc', opts))).verdict).toBe('flag');
    expect((await v.validate(req('azzc', opts))).verdict).toBe('fail');
    expect((await v.validate(req('abc', { score: 0.4 }))).score).toBe(0.4);
  });
});

describe('resolveResources', () => {
  const res = (id: string, status: Resource['audit']['status'], uses: Resource['allowedUses']) =>
    ({
      id,
      kind: 'corpus',
      name: id,
      source: id,
      licence: { id: 'x', commercialUse: 'yes', shareAlike: 'no', attribution: 'yes' },
      audit: { status, auditedAt: null, auditor: null, notes: '' },
      allowedUses: uses,
    }) as Resource;

  it('passes validators only resources cleared for validation', () => {
    const all = [
      res('ok', 'cleared', ['validation']),
      res('lookup-only', 'cleared', ['lookup']),
      res('pending', 'pending', []),
      res('unused', 'cleared', ['validation']),
    ];
    expect(
      resolveResources(['ok', 'lookup-only', 'pending', 'missing'], all).map((r) => r.id),
    ).toEqual(['ok']);
  });
});
