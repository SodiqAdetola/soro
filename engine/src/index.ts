// @soro/engine public API (contracts/engine-api.md). Pure ECMAScript: no platform dependencies
// (research A2).
//
// Validation entry points (`validate*`, `score*`, `classify*`) MUST be wrapped with
// `gateValidation`, so they return ENGINE_UNAVAILABLE while the start-up self-check is failing.
export type { Result } from './result.ts';
export { normalize } from './normalize/index.ts';
export {
  checkPlatform,
  engineStatus,
  gateValidation,
  initEngine,
  type EngineUnavailable,
  type SelfCheckFailure,
  type SelfCheckResult,
} from './normalize/self-check.ts';
export { loadProfile, type LanguageProfile, type ProfileError } from './profile/index.ts';
export { joinWords, tokenize, type Token } from './tokenize/index.ts';
export {
  validateAnswer,
  type Outcome,
  type Strictness,
  type StrictnessLevel,
  type ValidateArgs,
  type ValidationResult,
} from './validate/index.ts';
export { resolveStrictness } from './validate/strictness.ts';
export type { Difference, DifferenceKind, DimensionId } from './classify/index.ts';
export {
  createLessonSession,
  restoreLessonSession,
  type AttemptState,
  type RestoreError,
  type Session,
  type SessionOptions,
  type SkipReason,
} from './session/index.ts';
export {
  attributeItemOutcomes,
  type AttributeArgs,
  type ItemOutcome,
  type ItemOutcomeValue,
  type WordResult,
} from './session/item-outcomes.ts';
