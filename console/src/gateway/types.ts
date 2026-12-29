// The view models the bridge returns (spec 002 data-model.md §2). Never stored by the console.
export type Session = {
  reviewerId: string;
  userId: string;
  languages: string[];
  isMaintainer: boolean;
  expiresAt: string;
};

export type CourseSummary = {
  courseId: string;
  targetLanguage: string;
  baseLanguage: string;
  version: string;
  /** Whether the language has a text-to-speech voice (no audio review or synthesis without). */
  hasAudio?: boolean;
};

export type PublicConfig = { backendUrl: string; publishableKey: string };

export type DecisionTarget =
  { sentence: string } | { learningItem: string } | { unitTexts: string } | { item: string };

export type DecisionRequest = {
  /** The course: a sentence's or learning item's parts are read from it. */
  courseId: string;
  target: DecisionTarget;
  pass: 'text' | 'audio';
  decision: 'approve' | 'requestChanges';
  note?: string;
  except?: string[];
  /** With `item`, the version to decide (a take); the latest in review otherwise. */
  version?: number;
};

/** One part's result in a decision (FR-017): decided, refused or left undecided. */
export type DecisionPart = {
  itemId: string;
  version?: number;
  result: 'decided' | 'refused' | 'undecided';
  code?: string;
};

export type CheckResult = {
  checkId: string;
  verdict: 'pass' | 'flag' | 'fail' | 'error' | string;
  score: number;
  informational?: boolean;
};
export type ValidationResult = { score: number; verdict: string; checks: CheckResult[] } | null;

/** data-model.md `Part`, with its language's writing direction and screen-reader language. */
export type Part = {
  role:
    | 'form'
    | 'meaning'
    | 'sentence'
    | 'translation'
    | 'acceptedAnswer'
    | 'tile'
    | 'goal'
    | 'scenario';
  direction?: 'targetToBase' | 'baseToTarget';
  itemId: string;
  version: number;
  text: string;
  languageCode: string;
  writingDirection: 'ltr' | 'rtl';
  lang: string;
  status: string;
  validation: ValidationResult;
};

/** data-model.md `TextReviewEntry`. */
export type TextReviewEntry = {
  /** `unitTexts`: the unit's goal and scenario, from its plan. */
  kind: 'learningItem' | 'sentence' | 'unitTexts';
  id: string;
  unitId: string;
  languageCode: string;
  parts: Part[];
  validation: { score: number; verdict: string; failedChecks: string[] };
  allPartsInReview: boolean;
};

/** What `review decide` returns for a sentence or learning item. */
export type DecisionData =
  | { pass: string; decision: string; decided: string[]; undecided: string[] }
  | { decided: string[]; failed: string; undone: string[] };

/** What `review correct` returns. */
export type CorrectionData = {
  itemId: string;
  version: number;
  editedFrom: number;
  status?: string;
  validation: ValidationResult;
};

/** data-model.md `Take`: one take of a clip; its media through the bridge only. */
export type Take = {
  itemId: string;
  version: number;
  takeIndex?: number;
  of?: number;
  status: string;
  voiceName: string;
  voiceKey?: string;
  provider: string;
  model: string;
  clipUrl: string;
  masterUrl?: string;
  trim?: {
    sourceSeconds: number;
    pauseStartSec: number;
    pauseEndSec: number;
    cutSec: number;
    fadeMs: number;
  };
};

/** A check that did not pass, and what it said (review/audio/problem.ts puts it in words). */
export type ClipFlag = { checkId: string; verdict: string; details: string[] };

/** data-model.md `AudioReviewEntry`, with the text's writing direction and screen-reader lang. */
export type AudioReviewEntry = {
  ownerKind: 'learningItem' | 'sentence';
  ownerId: string;
  text: { itemId: string; text: string; writingDirection: 'ltr' | 'rtl'; lang: string };
  takes: Take[];
  flags: ClipFlag[];
};

export type StateCounts = {
  drafted: number;
  inReview: number;
  changesRequested: number;
  approved: number;
  voiced: number;
  released: number;
};

/** data-model.md `UnitStatus`. */
export type UnitStatus = {
  unitId: string;
  title: string;
  sectionId: string;
  /** The section's CEFR level (course.json, or the spine for a plan unit). */
  sectionLevel?: string;
  sectionApproved: boolean;
  counts: { items: StateCounts; sentences: StateCounts; clips: StateCounts };
  /** How many sentences the course plan wants for the unit, and how many are enough. */
  sentencePlan?: { target: number; enough: number };
  spotCheck: { at?: string; coversCurrentScope: boolean };
  released: { packVersion?: number };
  ready: boolean;
  /** Work a system fault holds back: in no other count. */
  heldBack?: { items: number; sentences: number; clips: number };
  /** Approved words and phrases with a newer draft in review. */
  redrafts?: number;
  /** The unit's goal and scenario, for a unit in the plan. */
  texts?: 'none' | 'drafted' | 'inReview' | 'changesRequested' | 'approved';
  /** Whether its lessons are made, and still what would be made from the approved content. */
  lessons?: 'none' | 'made' | 'outOfDate';
  /** False for a unit of the plan not yet in course.json (`soro course generate`): listed from
   * the plan so it can be drafted (FR-012). */
  generated: boolean;
};

export type CourseStatus = {
  courseId: string;
  languageCode: string;
  units: UnitStatus[];
  /** Why no unit's lessons can be made: no exercise template is approved. */
  lessonsBlocked?: 'templates';
};

/** What `soro doctor` found (GET /doctor). Its messages are the command's own words. */
export type SystemReport = {
  at: string;
  healthy: boolean;
  counts: { fault: number; attention: number; note: number };
  problems: {
    code: string;
    level: 'fault' | 'attention' | 'note';
    message: string;
    count: number;
    examples: string[];
    fix?: string;
  }[];
};

/** Whether the last changes are in the content repository (GET /content/saved). */
export type SavedState = {
  state: 'idle' | 'saving' | 'saved' | 'failed';
  at?: string;
  error?: { code: string; message?: string };
};

/** data-model.md `BudgetStatus`. */
export type BudgetStatus = {
  month: string;
  caps: {
    tasks: string[];
    env?: string;
    limitUsd: number;
    spentUsd: number;
    leftUsd: number;
    reached: boolean;
  }[];
};

export type PaidOperation = 'draft.item' | 'draft.sentence' | 'draft.alternatives' | 'synthesize';

export type EstimateRequest = {
  operation: PaidOperation;
  courseId: string;
  unitId?: string;
  redoRequested?: boolean;
  count?: number;
  /** Draft the unit's sentences again instead of adding to them. */
  replace?: boolean;
};

/** data-model.md `Estimate`. */
export type Estimate = {
  estimateId: string;
  operation: PaidOperation;
  courseId: string;
  unitId?: string;
  produces: { kinds: string[]; count?: number };
  calls: number;
  cachedFree?: number;
  estimateUsd: number | null;
  cap?: { tasks: string[]; limitUsd: number; spentUsd: number; leftUsd: number };
  fits: boolean;
  expiresAt: string;
  /** An earlier draft of the unit with items not decided yet: this run would supersede it. */
  unreviewedDraft?: { runId: string; createdAt: string; undecided: number };
  /** The step's newest draft already has approved items: drafting again replaces them. */
  approvedDraft?: { runId: string; createdAt: string; approved: number };
  /** The run adds to the sentences the unit has, replacing only those sent back. */
  adds?: { have: number; target: number; sentBack: number };
};

/** What `content pull` returns (only the parts the console reads). */
export type PullResult = {
  added: number;
  updated: number;
  records: { learningItems: number; sentences: number; alternatives: number } | null;
};

/** data-model.md `Job`. */
export type Job = {
  jobId: string;
  operation: PaidOperation;
  /** `synthesize` with the clips sent back in review. */
  redoRequested?: boolean;
  state: 'running' | 'succeeded' | 'failed';
  startedAt: string;
  progress?: { done: number; total: number };
  outcome?: {
    ok: boolean;
    data?: unknown;
    errors: { code: string; message?: string }[];
    /** What the run left out, and why. */
    warnings?: { code: string; message?: string }[];
  };
  actualUsd?: number;
  /** What the run did: items produced, checked and put in the review queue. */
  result?: { produced: number; checked: number; assigned: number };
};

/** A run saved, and paid for, whose items are not all in review (`draft pending`). */
export type SavedRun = { runId: string; task: string; createdAt: string; items: number };

/** A recorded spot check (001 data-model.md `SpotCheck`). */
export type SpotCheck = {
  unitId: string;
  reviewerId: string;
  at: string;
  learningItemIds: string[];
  sentenceIds: string[];
  audioItemIds: string[];
  result: 'passed' | 'problemsFixed';
  sameAsApprover: boolean;
  note?: string;
};

/** data-model.md `SpotCheckStatus`, with the content the check covers. */
export type SpotCheckStatus = {
  unitId: string;
  scope: { learningItemIds: string[]; sentenceIds: string[]; audioItemIds: string[] };
  last?: SpotCheck;
  addedSince: string[];
  correctedSince: string[];
  sameAsApprover: boolean;
  content: {
    learningItems: { learningItemId: string; forms: string[]; meaning: string }[];
    sentences: { sentenceId: string; text: string; translation: string }[];
    clips: { itemId: string; version: number; text: string }[];
  };
};

/** A group of open reports on one exercise (001 `problem_reports_list`, data-model.md
 * `ReportGroup`): reasons and typed answers only, nothing about who sent them. */
export type ReportGroup = {
  exerciseId: string;
  languageCode: string;
  courseId: string;
  lessonId: string;
  reportIds: string[];
  reasons: Record<string, number>;
  answers: { typedAnswer: string; reason: string }[];
  itemIds: string[];
  first?: string;
  last?: string;
  exercise?: { type: string; direction?: string; prompt: string[]; expected: string[] };
  pendingAnswer?: { itemId: string; version: number; status: string };
};

/** What `review reports accept-answer` returns. */
export type AcceptedAnswer = {
  itemId: string;
  version: number;
  exerciseId: string;
  reportIds: string[];
  status?: string;
  validation: ValidationResult;
};

/** data-model.md `DesignView`, with the part's content for reading. */
export type DesignView = {
  kind: 'spineSection' | 'spineSettings' | 'planSection' | 'names';
  id: string;
  hash: string;
  approvals: { contentHash: string; approvedBy: string; approvedAt: string }[];
  approvedAsItStands: boolean;
  changedSince?: { path: string; before?: unknown; after?: unknown }[];
  content: Record<string, unknown>;
};

/** The course preview's outline response (GET …/preview/outline). */
export type PreviewOutline = {
  outline: {
    sections: {
      sectionId: string;
      order: number;
      units: { unitId: string; order: number; lessons: string[] }[];
    }[];
  } & Record<string, unknown>;
  profiles: { target: unknown; base: unknown };
  audio: boolean;
};

/** data-model.md `ReleasePlan`. */
export type ReleasePlan = {
  buildId?: string;
  expiresAt?: string;
  packs: {
    packId: string;
    unitId: string;
    fromVersion?: number;
    toVersion: number;
    items: number;
    clips: number;
    exercises?: number;
  }[];
  refused: { unitId: string; issues: { code: string; message?: string }[] }[];
};
