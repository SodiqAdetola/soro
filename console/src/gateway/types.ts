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
};

export type PublicConfig = { backendUrl: string; publishableKey: string };

export type DecisionTarget = { sentence: string } | { learningItem: string } | { item: string };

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
