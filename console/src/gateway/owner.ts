// The OwnerGateway (spec 002 T033; research D3): the maintainer's operations, owner-only and local
// only. Left out of a hosted build (T035; FR-005a, FR-005b): only modules under app/owner/ and
// src/owner/ may import it (eslint.config.js "console gateways").
import type { BridgeClient, Result } from './bridge.ts';
import type {
  DesignView,
  Estimate,
  EstimateRequest,
  Job,
  PullResult,
  ReleasePlan,
  SavedRun,
} from './types.ts';

export interface OwnerGateway {
  /** What a draft or synthesis run would cost, with no provider call (POST /estimates). */
  estimate(request: EstimateRequest): Promise<Result<Estimate>>;
  /** Starts the run for that estimate: needs the maintainer's confirmation, every time. */
  /** `replaceUnreviewed`: the caller confirmed that this run supersedes the unit's undecided
   * draft (the estimate's `unreviewedDraft`). */
  /** `replaceApproved`: the caller confirmed drafting again a step whose draft is approved (the
   * estimate's `approvedDraft`). */
  startJob(
    estimateId: string,
    confirmed: boolean,
    replaceUnreviewed?: boolean,
    replaceApproved?: boolean,
  ): Promise<Result<Job>>;
  /** Brings approved records into the course files (`soro content pull`; POST /content/pull):
   * drafting sentences and voicing read them from there. */
  pullContent(courseId: string): Promise<Result<PullResult>>;
  /** The run's progress and outcome (GET /jobs/:jobId). */
  job(jobId: string): Promise<Result<Job>>;
  /** The caller's runs for a unit since the console started, newest first (GET /jobs). */
  jobs(courseId: string, unitId: string): Promise<Result<{ jobs: Job[] }>>;
  /** Saved runs of the unit that are not all in review yet. */
  savedRuns(courseId: string, unitId: string): Promise<Result<{ runs: SavedRun[] }>>;
  /** Puts them in the caller's review queue: no provider call, no cost. */
  queueSavedRuns(courseId: string, unitId: string): Promise<Result<{ assigned: number }>>;
  /** The spine's sections and settings, each approved as it stands or not (US7). */
  designSpine(): Promise<Result<DesignView[]>>;
  /** A course plan's sections and names list. */
  designPlan(courseId: string): Promise<Result<DesignView[]>>;
  /** Approves one part as it stands (`spine approve` / `plan approve`, as the caller). */
  approveDesign(part: {
    kind: DesignView['kind'];
    courseId?: string;
    id?: string;
  }): Promise<Result<unknown>>;
  /** Builds the course for release and checks it (no publishing). */
  buildRelease(courseId: string): Promise<Result<ReleasePlan>>;
  /** Publishes that build: needs the maintainer's confirmation, every time. */
  publishRelease(buildId: string, confirmed: boolean): Promise<Result<unknown>>;
}

export function localOwnerGateway(bridge: BridgeClient): OwnerGateway {
  const enc = encodeURIComponent;
  const saved = (courseId: string, unitId: string) =>
    `/courses/${enc(courseId)}/units/${enc(unitId)}/saved-runs`;
  return {
    estimate: (request) => bridge.post('/estimates', request),
    startJob: (estimateId, confirmed, replaceUnreviewed, replaceApproved) =>
      bridge.post('/jobs', {
        estimateId,
        confirmed,
        ...(replaceUnreviewed ? { replaceUnreviewed: true } : {}),
        ...(replaceApproved ? { replaceApproved: true } : {}),
      }),
    pullContent: (courseId) => bridge.post('/content/pull', { courseId }),
    job: (jobId) => bridge.get(`/jobs/${encodeURIComponent(jobId)}`),
    jobs: (courseId, unitId) => bridge.get(`/jobs?courseId=${enc(courseId)}&unitId=${enc(unitId)}`),
    savedRuns: (courseId, unitId) => bridge.get(saved(courseId, unitId)),
    queueSavedRuns: (courseId, unitId) => bridge.post(saved(courseId, unitId), {}),
    designSpine: () => bridge.get('/design/spine'),
    designPlan: (courseId) => bridge.get(`/design/plans/${encodeURIComponent(courseId)}`),
    approveDesign: (part) => bridge.post('/design/approve', part),
    buildRelease: (courseId) => bridge.post('/releases/build', { courseId }),
    publishRelease: (buildId, confirmed) =>
      bridge.post('/releases/publish', { buildId, confirmed }),
  };
}
