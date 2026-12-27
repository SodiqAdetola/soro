// The ReviewGateway (spec 002 T033; research D3): everything a reviewer does, review-only, so a
// future hosted adapter can stand in for the local bridge. Review-only screens import only this
// module (eslint.config.js "console gateways").
import type { BridgeClient, Result } from './bridge.ts';
import type {
  CorrectionData,
  CourseSummary,
  DecisionData,
  DecisionRequest,
  PublicConfig,
  Session,
  TextReviewEntry,
} from './types.ts';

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
}

export function localReviewGateway(bridge: BridgeClient): ReviewGateway {
  return {
    config: () => bridge.get('/config'),
    session: () => bridge.get('/session'),
    courses: () => bridge.get('/courses'),
    decide: (request) => bridge.post('/decisions', request),
    listTextReview: (courseId, unitId) =>
      bridge.get(
        `/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/review?pass=text`,
      ),
    correct: (courseId, itemId, text) => bridge.post('/corrections', { courseId, itemId, text }),
  };
}
