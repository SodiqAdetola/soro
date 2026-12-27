// Engine start-up self-check (research R-04; tasks T154–T156).
//
// Hermes picks its Unicode backend at build time, and a Unicode-Lite build silently returns the
// input of normalize() unchanged. Grading on such a platform would mis-classify answers without
// anyone noticing (Principles II and III). So before the engine grades anything it checks that
// the platform composes, reorders and decomposes known canonical sequences. If it does not,
// every validation entry point returns ENGINE_UNAVAILABLE instead of a grade.
//
// The vectors are canonical-equivalence facts from the Unicode Character Database (Latin letters
// with combining dot below, acute and grave); they are not language rules.
// Uses only the ECMAScript standard library (research A2).

export type SelfCheckFailure =
  | 'normalizeMissing'
  | 'normalizeThrew'
  | 'compositionFailed'
  | 'reorderingFailed'
  | 'decompositionFailed';

export type SelfCheckResult = { ok: true } | { ok: false; reason: SelfCheckFailure };

export type EngineUnavailable = {
  ok: false;
  error: 'ENGINE_UNAVAILABLE';
  reason: SelfCheckFailure;
};

type NormalizeImpl = (s: string, form?: string) => string;

// [input, expected NFC]: composition, including a mark with no precomposed form after it.
const COMPOSE: readonly (readonly [string, string])[] = [
  ['e\u0301', '\u00E9'],
  ['o\u0323', '\u1ECD'],
  ['s\u0323', '\u1E63'],
  ['o\u0323\u0301', '\u1ECD\u0301'],
  ['e\u0323\u0300', '\u1EB9\u0300'],
];
// Canonical reordering: dot below (ccc 220) sorts before acute (ccc 230).
const REORDER: readonly (readonly [string, string])[] = [
  ['o\u0301\u0323', '\u1ECD\u0301'],
  ['\u00F3\u0323', '\u1ECD\u0301'],
];
// [input, expected NFD].
const DECOMPOSE: readonly (readonly [string, string])[] = [
  ['\u1ECD\u0301', 'o\u0323\u0301'],
  ['\u1E63', 's\u0323'],
];

const platformNormalize: NormalizeImpl = (s, form) => s.normalize(form);

/** Checks the platform's normalisation. `impl` is for tests; by default it calls
 * String.prototype.normalize as it is at the time of the call. */
export function checkPlatform(impl: NormalizeImpl = platformNormalize): SelfCheckResult {
  if (impl === platformNormalize && typeof String.prototype.normalize !== 'function') {
    return { ok: false, reason: 'normalizeMissing' };
  }
  try {
    for (const [input, nfc] of COMPOSE) {
      if (impl(input, 'NFC') !== nfc) return { ok: false, reason: 'compositionFailed' };
    }
    for (const [input, nfc] of REORDER) {
      if (impl(input, 'NFC') !== nfc) return { ok: false, reason: 'reorderingFailed' };
    }
    for (const [input, nfd] of DECOMPOSE) {
      if (impl(input, 'NFD') !== nfd) return { ok: false, reason: 'decompositionFailed' };
    }
  } catch {
    return { ok: false, reason: 'normalizeThrew' };
  }
  return { ok: true };
}

let status: SelfCheckResult | undefined;

/** Runs the self-check and records the result. Call once at app start-up (T156). */
export function initEngine(): SelfCheckResult {
  status = checkPlatform();
  return status;
}

/** The recorded self-check result. If `initEngine` has not run yet, it runs now, so the engine
 * never grades on an unchecked platform. */
export function engineStatus(): SelfCheckResult {
  return status ?? initEngine();
}

/** Wraps a validation entry point so that it returns ENGINE_UNAVAILABLE, without being called,
 * while the self-check is failing. Every exported `validate*`, `score*` and `classify*` function
 * must be wrapped (enforced by tests/unit/self-check.test.ts). */
export function gateValidation<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => R | EngineUnavailable {
  return (...args: A) => {
    const s = engineStatus();
    if (!s.ok) return { ok: false, error: 'ENGINE_UNAVAILABLE', reason: s.reason };
    return fn(...args);
  };
}
