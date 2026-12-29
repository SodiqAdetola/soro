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
  type Typo,
  type ValidationResult,
} from './validate/index.ts';
export { resolveStrictness } from './validate/strictness.ts';
export type { Difference, DifferenceKind, DimensionId } from './classify/index.ts';
export {
  createLessonSession,
  restoreLessonSession,
  type AttemptState,
  type ExerciseSkipReason,
  type RestoreError,
  type Session,
  type SessionOptions,
  type SkipReason,
} from './session/index.ts';
export {
  scoreSpeechCandidates,
  scoreVerifiedWords,
  type InvalidJudgement,
  type ScoreCandidatesArgs,
  type ScoreVerifiedArgs,
  type SpeechScore,
} from './speech/index.ts';
export { speakingOff, type SpeakingOptions } from './session/speaking.ts';
export { withdrawnExerciseIds } from './session/withdrawn.ts';
export { compareHlc, HLC_ZERO, hlcMax, hlcNow, isHlc, parseHlc, type Hlc } from './sync/hlc.ts';
export {
  applyOps,
  EMPTY_PROGRESS,
  merge,
  NEVER_SYNCED_SETTINGS,
  opToState,
  type AttemptEntry,
  type ItemOutcomeRecord,
  type ProgressState,
  type SettingEntry,
  type SyncOp,
  type SyncOpKind,
} from './sync/merge.ts';
export {
  attributeItemOutcomes,
  type AttributeArgs,
  type ItemOutcome,
  type ItemOutcomeValue,
  type WordResult,
} from './session/item-outcomes.ts';
export {
  CHOOSE_OPTIONS,
  comparableText,
  generateExercises,
  TEMPLATE_CODE_VERSIONS,
  WORD_BANK_EXTRA_TILES,
  WORD_BANK_MIN_TILES,
  type GenerateArgs,
  type GenerateError,
  type GenerateErrorCode,
  type GenerateSource,
} from './generate/index.ts';
export { fnv1a64 } from './generate/hash.ts';
export {
  itemsInText,
  lineRegisters,
  registersConsistent,
  respectProblem,
  sentenceCoverage,
  sentenceKey,
  sentenceLines,
  type CoverageGap,
  type CoverageItem,
  type CoverageSentence,
  type RespectProblem,
  type SentenceCoverage,
} from './generate/coverage.ts';
export {
  assembleJumpAhead,
  assembleSectionReview,
  assembleUnit,
  CORE_LESSON_MAX,
  CORE_LESSON_MIN,
  REVIEW_POOL_MAX,
  REVIEW_PRESENT,
  SECTION_POOL_MAX,
  type AssembleArgs,
  type AssembledPool,
  type AssembledUnit,
  type AssembleError,
  type PlanUnitRef,
  type SectionPoolArgs,
} from './generate/assemble.ts';
export {
  EARLIER_SHARE,
  jumpAheadResult,
  rankWeakItems,
  selectJumpAhead,
  selectReview,
  selectSectionReview,
  type OutcomeForRanking,
  type SelectJumpAheadArgs,
  type SelectReviewArgs,
  type SelectSectionReviewArgs,
} from './progress/weak.ts';
export { soroScore, type ScoreUnit } from './progress/score.ts';
