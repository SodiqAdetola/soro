// The ReviewGateway (spec 002 T033; research D3): everything a reviewer does, review-only, so a
// future hosted adapter can stand in for the local bridge. Review-only screens import only this
// module (eslint.config.js "console gateways").
import type { BridgeClient, Result } from './bridge.ts';
import type {
  CorrectionData,
  CourseSummary,
  DecisionData,
  DecisionRequest,
  AudioReviewEntry,
  BudgetStatus,
  CourseStatus,
  AcceptedAnswer,
  PreviewOutline,
  PublicConfig,
  ReportGroup,
  SavedState,
  Session,
  SpotCheck,
  SpotCheckStatus,
  SystemReport,
  TextReviewEntry,
} from './types.ts';
import { API_BASE } from './bridge.ts';

export interface ReviewGateway {
  /** The backend's public values for sign-in (local bridge: GET /config). */
  config(): Promise<Result<PublicConfig>>;
  session(): Promise<Result<Session>>;
  courses(): Promise<Result<CourseSummary[]>>;
  /** Records a decision through `soro review decide` (POST /decisions). */
  decide(request: DecisionRequest): Promise<Result<DecisionData>>;
  /** A unit's pass-1 entries, in unit order (GET …/review?pass=text). */
  listTextReview(courseId: string, unitId: string): Promise<Result<TextReviewEntry[]>>;
  /** A correction in review (`soro review correct`). Locally this is an owner operation
   * (POST /corrections), so the console offers it to the maintainer only (research D3 gap 4). */
  correct(courseId: string, itemId: string, text: string): Promise<Result<CorrectionData>>;
  /** A unit's clips in review with their takes (GET …/review?pass=audio). */
  listAudioReview(courseId: string, unitId: string): Promise<Result<AudioReviewEntry[]>>;
  /** Approves one take and requests changes on the others (POST /takes/choose). */
  chooseTake(courseId: string, itemId: string, version: number): Promise<Result<unknown>>;
  /** Asks for a new take: every take still in review is sent back (POST /takes/request). */
  requestTake(courseId: string, itemId: string, note: string): Promise<Result<unknown>>;
  /** A clip's or master's bytes from a bridge media path (`Take.clipUrl`, `Take.masterUrl`). */
  media(url: string): Promise<Blob | undefined>;
  /** True where the owner screens are in this build (the local console), so the maintainer is
   * offered links to them; a hosted adapter leaves it out (research D3). */
  ownerScreens?: boolean;
  /** Per-unit review state for the dashboard (`soro status`). */
  status(courseId: string): Promise<Result<CourseStatus>>;
  /** This month's spend against each cap (`soro budget status`). Locally an owner operation
   * (GET /budget), shown to the maintainer only; a hosted adapter leaves it out (research D3). */
  budget?(): Promise<Result<BudgetStatus>>;
  /** The system check (`soro doctor`), whether the content is saved, and making a unit's lessons:
   * the maintainer's, left out of a hosted adapter like the budget. */
  system?(): Promise<Result<SystemReport>>;
  saved?(): Promise<Result<SavedState>>;
  makeLessons?(
    courseId: string,
    unitId: string,
  ): Promise<Result<{ made: boolean; textsToReview: number }>>;
  /** What a unit's spot check covers now (`soro review spot-check status`, as the caller). */
  spotCheckStatus(courseId: string, unitId: string): Promise<Result<SpotCheckStatus>>;
  /** Records the caller's spot check (`soro review spot-check record`). */
  recordSpotCheck(
    courseId: string,
    unitId: string,
    result: 'passed' | 'problemsFixed',
    note?: string,
  ): Promise<Result<SpotCheck>>;
  /** Open problem reports in the caller's languages, grouped by exercise. */
  reports(): Promise<Result<ReportGroup[]>>;
  /** Dismisses reports with a note (`review reports resolve --resolution noAction`). */
  dismissReports(exerciseId: string, reportIds: string[], note: string): Promise<Result<unknown>>;
  /** The course outline and language profiles, for the preview (read-only). */
  previewOutline(courseId: string): Promise<Result<PreviewOutline>>;
  /** One lesson as its pack carries it, for the preview (read-only). */
  previewLesson(courseId: string, lessonId: string): Promise<Result<unknown>>;
  /** Owner operations offered on the reports screen to the maintainer only; locally they are the
   * owner-only bridge operations, and a hosted adapter leaves them out (research D3). */
  acceptAnswer?(
    courseId: string,
    exerciseId: string,
    reportIds: string[],
    answer: string,
  ): Promise<Result<AcceptedAnswer>>;
  correctContent?(
    itemId: string,
    text: string,
    reason: string,
    exerciseId: string,
    reportIds: string[],
  ): Promise<Result<unknown>>;
  withdrawContent?(
    itemId: string,
    reason: string,
    exerciseId: string,
    reportIds: string[],
  ): Promise<Result<unknown>>;
}

export function localReviewGateway(bridge: BridgeClient): ReviewGateway {
  return {
    ownerScreens: true,
    config: () => bridge.get('/config'),
    session: () => bridge.get('/session'),
    courses: () => bridge.get('/courses'),
    decide: (request) => bridge.post('/decisions', request),
    listTextReview: (courseId, unitId) =>
      bridge.get(
        `/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/review?pass=text`,
      ),
    correct: (courseId, itemId, text) => bridge.post('/corrections', { courseId, itemId, text }),
    listAudioReview: (courseId, unitId) =>
      bridge.get(
        `/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/review?pass=audio`,
      ),
    chooseTake: (courseId, itemId, version) =>
      bridge.post('/takes/choose', { courseId, itemId, version }),
    requestTake: (courseId, itemId, note) =>
      bridge.post('/takes/request', { courseId, itemId, note }),
    status: (courseId) => bridge.get(`/courses/${encodeURIComponent(courseId)}/status`),
    budget: () => bridge.get('/budget'),
    system: () => bridge.get('/doctor'),
    saved: () => bridge.get('/content/saved'),
    makeLessons: (courseId, unitId) =>
      bridge.post(
        `/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/lessons`,
        {},
      ),
    reports: () => bridge.get('/reports?status=open'),
    previewOutline: (courseId) =>
      bridge.get(`/courses/${encodeURIComponent(courseId)}/preview/outline`),
    previewLesson: (courseId, lessonId) =>
      bridge.get(
        `/courses/${encodeURIComponent(courseId)}/preview/lessons/${encodeURIComponent(lessonId)}`,
      ),
    dismissReports: (exerciseId, reportIds, note) =>
      bridge.post('/reports/resolve', { exerciseId, reportIds, resolution: 'noAction', note }),
    acceptAnswer: (courseId, exerciseId, reportIds, answer) =>
      bridge.post('/reports/accept-answer', { courseId, exerciseId, reportIds, answer }),
    correctContent: (itemId, text, reason, exerciseId, reportIds) =>
      bridge.post('/content/correct', { itemId, text, reason, exerciseId, reportIds }),
    withdrawContent: (itemId, reason, exerciseId, reportIds) =>
      bridge.post('/content/withdraw', { itemId, reason, exerciseId, reportIds }),
    spotCheckStatus: (courseId, unitId) =>
      bridge.get(
        `/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/spot-check`,
      ),
    recordSpotCheck: (courseId, unitId, result, note) =>
      bridge.post(
        `/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/spot-check`,
        { result, ...(note ? { note } : {}) },
      ),
    media: async (url) => {
      if (!url.startsWith(`${API_BASE}/media/`)) return undefined;
      const r = await bridge.blob(url.slice(API_BASE.length));
      return r.blob;
    },
  };
}
