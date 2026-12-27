// The OwnerGateway (spec 002 T033; research D3): the maintainer's operations, owner-only and local
// only. Left out of a hosted build (T035; FR-005a, FR-005b): only modules under app/owner/ and
// src/owner/ may import it (eslint.config.js "console gateways").
import type { BridgeClient, Result } from './bridge.ts';
import type { Estimate, EstimateRequest, Job } from './types.ts';

export interface OwnerGateway {
  /** What a draft or synthesis run would cost, with no provider call (POST /estimates). */
  estimate(request: EstimateRequest): Promise<Result<Estimate>>;
  /** Starts the run for that estimate: needs the maintainer's confirmation, every time. */
  startJob(estimateId: string, confirmed: boolean): Promise<Result<Job>>;
  /** The run's progress and outcome (GET /jobs/:jobId). */
  job(jobId: string): Promise<Result<Job>>;
}

export function localOwnerGateway(bridge: BridgeClient): OwnerGateway {
  return {
    estimate: (request) => bridge.post('/estimates', request),
    startJob: (estimateId, confirmed) => bridge.post('/jobs', { estimateId, confirmed }),
    job: (jobId) => bridge.get(`/jobs/${encodeURIComponent(jobId)}`),
  };
}
