// T154 (TDD): the engine start-up self-check (research R-04). If the platform's
// String.prototype.normalize is broken (e.g. Hermes Unicode-Lite returns its input unchanged),
// validation must fail closed with ENGINE_UNAVAILABLE and never grade.
// Runs under Vitest in Node and inside Hermes (`pnpm test:hermes`).
import { describe, expect, it } from 'vitest';
import * as engine from '../../src/index.ts';
import {
  checkPlatform,
  engineStatus,
  gateValidation,
  initEngine,
} from '../../src/normalize/self-check.ts';

type Normalize = typeof String.prototype.normalize;
const original: Normalize = String.prototype.normalize;

/** Replaces String.prototype.normalize for the duration of `fn`, then restores it and re-runs
 * the check, so no test leaks a broken platform into another. */
function withNormalize(stub: Normalize | undefined, fn: () => void): void {
  const proto = String.prototype as unknown as { normalize: Normalize | undefined };
  proto.normalize = stub;
  try {
    fn();
  } finally {
    proto.normalize = original;
    initEngine();
  }
}

const identity: Normalize = function (this: string) {
  return String(this);
};
const throwing: Normalize = function () {
  throw new RangeError('normalize unsupported');
};

describe('checkPlatform', () => {
  it('passes on a correct platform', () => {
    expect(checkPlatform()).toEqual({ ok: true });
  });

  it('fails with compositionFailed when normalize returns its input unchanged (Unicode-Lite)', () => {
    withNormalize(identity, () => {
      expect(checkPlatform()).toEqual({ ok: false, reason: 'compositionFailed' });
    });
  });

  it('fails with normalizeThrew when normalize throws', () => {
    withNormalize(throwing, () => {
      expect(checkPlatform()).toEqual({ ok: false, reason: 'normalizeThrew' });
    });
  });

  it('fails with normalizeMissing when normalize does not exist', () => {
    withNormalize(undefined, () => {
      expect(checkPlatform()).toEqual({ ok: false, reason: 'normalizeMissing' });
    });
  });

  it('fails with reorderingFailed when marks are composed but not canonically reordered', () => {
    // Composes ọ, ṣ and ọ́ correctly but leaves marks typed out of order alone.
    const noReorder = (s: string, form?: string) =>
      /\u0301\u0323/.test(s) ? s : original.call(s, form);
    expect(checkPlatform(noReorder)).toEqual({ ok: false, reason: 'reorderingFailed' });
  });

  it('fails with decompositionFailed when NFD does not decompose', () => {
    const noNfd = (s: string, form?: string) => (form === 'NFD' ? s : original.call(s, form));
    expect(checkPlatform(noNfd)).toEqual({ ok: false, reason: 'decompositionFailed' });
  });
});

describe('validation gate', () => {
  let calls = 0;
  const grade = gateValidation((answer: string) => {
    calls++;
    return { outcome: answer === 'yes' ? 'correct' : 'incorrect' };
  });

  it('passes through when the check passes', () => {
    initEngine();
    expect(engineStatus()).toEqual({ ok: true });
    expect(grade('yes')).toEqual({ outcome: 'correct' });
  });

  it('returns ENGINE_UNAVAILABLE and never grades after a failed check', () => {
    withNormalize(identity, () => {
      expect(initEngine()).toEqual({ ok: false, reason: 'compositionFailed' });
      const before = calls;
      expect(grade('yes')).toEqual({
        ok: false,
        error: 'ENGINE_UNAVAILABLE',
        reason: 'compositionFailed',
      });
      expect(calls).toBe(before);
    });
  });

  it('recovers once the check passes again', () => {
    initEngine();
    expect(grade('no')).toEqual({ outcome: 'incorrect' });
  });

  it('every exported validation entry point (validate*, score*, classify*) is gated', () => {
    withNormalize(identity, () => {
      initEngine();
      for (const [name, fn] of Object.entries(engine)) {
        if (!/^(validate|score|classify)/.test(name) || typeof fn !== 'function') continue;
        const result = (fn as (...a: unknown[]) => unknown)({}, {}, {});
        expect([name, result]).toEqual([
          name,
          { ok: false, error: 'ENGINE_UNAVAILABLE', reason: 'compositionFailed' },
        ]);
      }
    });
  });
});
