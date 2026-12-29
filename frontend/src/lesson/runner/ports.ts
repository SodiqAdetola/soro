// The lesson runner's ports (spec 002 T002; research D2). The runner plays a lesson against these
// and nothing else, so it runs on the device (app-adapters.ts, over SQLite and installed packs)
// and in the review console's preview (in-memory, recording nothing). Types only.
//
// Files in this folder must not import the app's storage, packs, sync or network modules
// (eslint.config.js, spec 002 T007; app-adapters.ts is the exception).
import type { SpeechSource } from '@soro/ai/interfaces';
import type { CourseOutline, PackLesson, SpeechRoute } from '@soro/content-schema';
import type { AttemptState, ItemOutcome, LanguageProfile } from '@soro/engine';
import type { Microphone } from '../../speech/microphone.ts';
import type { SpeechAdapters } from '../../speech/routing.ts';
import type { JumpAheadOutcome } from '../jump-ahead-rules.ts';
import type { OutcomeRecord } from '../review.ts';
import type { ReportPayload } from '../report-payload.ts';

export type { SpeechSource };

/** Resolves a media item (a clip or a picture) to a URI the player or image can load. */
export type MediaUri = (item: {
  itemId?: string;
  mediaPath?: string | undefined;
}) => string | undefined;

/** One lesson, ready to play: the lesson's pack content and the course it belongs to. */
export type LessonContent = {
  courseId: string;
  outline: CourseOutline;
  /** The target language's profile. */
  profile: LanguageProfile;
  /** The base language's profile, for typed base-language answers. */
  baseProfile: LanguageProfile;
  speech: SpeechRoute;
  /** False when the language has no text-to-speech provider: listening starts skipped. */
  audio: boolean;
  /** The pack version, sent with problem reports. */
  packVersion: number;
  /** The lesson, its exercises, items, learning items and Tips. */
  lesson: PackLesson;
  /** Items withdrawn in this lesson's pack (FR-013). */
  withdrawnItemIds: readonly string[];
  /** Every item withdrawn for this course (the device's list), for earlier material. */
  courseWithdrawn: ReadonlySet<string>;
  /** Media of this lesson's own items. */
  mediaUri: MediaUri;
};

/** Earlier units' material for a review node (T276): exercises, items and learning items, and
 * where each of those items' media is. */
export type EarlierMaterial = Pick<PackLesson, 'exercises' | 'items' | 'learningItems'> & {
  mediaUri: MediaUri;
};

export type LessonContentSource = {
  /** The lesson's content, or null when it cannot be read (not installed, or refused). */
  loadLesson(lessonId: string): Promise<LessonContent | null>;
  /** Whether the lesson is installed (a null `loadLesson` then means it was refused). */
  isInstalled(lessonId: string): Promise<boolean>;
  /** The material of the given earlier lessons that is available, for a review node's queue. */
  earlierMaterial(content: LessonContent, lessonIds: readonly string[]): Promise<EarlierMaterial>;
};

/** The saved state of an attempt: the engine session and the answers given so far. */
export type AttemptRecord = { session: unknown; answers: unknown[] };

export type InputKind = 'typed' | 'tiles' | 'selected' | 'spoken';

/** The item outcomes of one answer attempt (FR-071). */
export type AttemptOutcomes = {
  attemptId: string;
  courseId: string;
  lessonId: string;
  exerciseId: string;
  inputKind: InputKind;
  items: readonly ItemOutcome[];
};

/** The learner's record: attempts, item history and seen Tips. */
export type AttemptStore = {
  loadAttempt(lessonId: string): Promise<AttemptRecord | null>;
  /** Saves the attempt; with `outcomes`, appends them together with it (FR-036). */
  saveAttempt(lessonId: string, record: AttemptRecord, outcomes?: AttemptOutcomes): Promise<void>;
  /** Learning items the learner has met in this course (FR-071). */
  seenLearningItemIds(courseId: string): Promise<Set<string>>;
  seenTipIds(): Promise<Set<string>>;
  markTipSeen(tipId: string): Promise<void>;
  /** The per-item outcome history of the course, for a review node's queue. */
  itemHistory(courseId: string): Promise<OutcomeRecord[]>;
  /** How many attempts of this lesson have recorded outcomes (varies a review's exercises). */
  attemptCount(lessonId: string): Promise<number>;
  /** Completed lesson IDs, for a jump-ahead test's queue. */
  completedLessons(): Promise<ReadonlySet<string>>;
  /** Decides a finished jump-ahead test and, on a pass, records it (FR-102). */
  finishJumpAhead(
    outline: CourseOutline,
    lessonId: string,
    state: Pick<AttemptState, 'answered' | 'missed'>,
  ): Promise<JumpAheadOutcome>;
};

export type SettingValue = boolean | string | number;

export type SettingsStore = {
  getSetting<T extends SettingValue>(key: string, fallback: T): Promise<T>;
  setSetting(key: string, value: SettingValue): Promise<void>;
};

/** Where "Report a problem" sends a report (001 FR-098). */
export type ReportSink = {
  /** Reports the device may still send today. */
  leftToday(): Promise<number>;
  /** Queues the report, or says the daily limit is reached and queues nothing. */
  queue(payload: ReportPayload): Promise<'queued' | 'limit'>;
};

/** The current connection, to word "needs download" for offline. */
export type NetworkPort = () => Promise<{ connected: boolean }>;

/** The microphone and the built speech source adapters. */
export type SpeechPort = {
  adapters: SpeechAdapters;
  microphone: Microphone;
};

export type LessonPorts = {
  content: LessonContentSource;
  attempts: AttemptStore;
  settings: SettingsStore;
  reports: ReportSink;
  network: NetworkPort;
  speech: SpeechPort;
};

/** How a lesson ended, for the host to show what comes next. */
export type LessonFinish =
  | { kind: 'complete'; lessonId: string; answered: number }
  | { kind: 'jumpAhead'; lessonId: string; outcome: JumpAheadOutcome };

/** Where the runner leads: the host decides what each means. */
export type LessonNavigation = {
  onFinish(finish: LessonFinish): void;
  onClose(): void;
  /** "Go to Downloads" on a lesson that is not installed. */
  onToDownloads(): void;
};
