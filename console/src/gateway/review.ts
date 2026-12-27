// The ReviewGateway (spec 002 T033; research D3): everything a reviewer does, review-only, so a
// future hosted adapter can stand in for the local bridge. Review-only screens import only this
// module (eslint.config.js "console gateways").
import type { BridgeClient, Result } from './bridge.ts';
import type { CourseSummary, DecisionRequest, PublicConfig, Session } from './types.ts';

export interface ReviewGateway {
  /** The backend's public values for sign-in (local bridge: GET /config). */
  config(): Promise<Result<PublicConfig>>;
  session(): Promise<Result<Session>>;
  courses(): Promise<Result<CourseSummary[]>>;
  /** Records a decision through `soro review decide` (POST /decisions). */
  decide(request: DecisionRequest): Promise<Result<unknown>>;
}

export function localReviewGateway(bridge: BridgeClient): ReviewGateway {
  return {
    config: () => bridge.get('/config'),
    session: () => bridge.get('/session'),
    courses: () => bridge.get('/courses'),
    decide: (request) => bridge.post('/decisions', request),
  };
}
