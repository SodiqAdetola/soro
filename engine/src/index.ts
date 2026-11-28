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
export { tokenize, type Token } from './tokenize/index.ts';
