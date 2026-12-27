// The lesson runner's public entry (`@soro/frontend/lesson/runner`; spec 002 T008): the runner and
// its ports, for the review console's preview. The app's own adapters are not exported.
export { LessonRunner } from './LessonRunner.tsx';
export type * from './ports.ts';
// A jump-ahead test's result, without the device's storage (for an in-memory AttemptStore).
export { jumpAheadOutcome, type JumpAheadOutcome } from '../jump-ahead-rules.ts';
