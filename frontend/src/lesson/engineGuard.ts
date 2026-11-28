// The engine start-up self-check, run once when the app starts (T156; research R-04).
//
// If the platform's Unicode normalisation is broken, the engine refuses to validate answers
// (every validation entry point returns ENGINE_UNAVAILABLE, T155) and the app fails closed: the
// root layout shows a full-screen error instead of any lesson. A failure is reported once to the
// crash reporter, once crash reporting exists (T142).
import { initEngine, type SelfCheckFailure, type SelfCheckResult } from '@soro/engine';

export type EngineFailureReporter = (failure: { reason: SelfCheckFailure }) => void;

let result: SelfCheckResult | undefined;
let reporter: EngineFailureReporter = () => {};

/** Crash reporting (T142) registers itself here. */
export function setEngineFailureReporter(fn: EngineFailureReporter): void {
  reporter = fn;
}

/** Runs the self-check the first time it is called and returns the cached result after that. */
export function checkEngineOnce(): SelfCheckResult {
  if (!result) {
    result = initEngine();
    if (!result.ok) reporter({ reason: result.reason });
  }
  return result;
}

/** Test-only: forget the cached result. */
export function resetEngineCheck(): void {
  result = undefined;
}
