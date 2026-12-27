// The OwnerGateway (spec 002 T033; research D3): the maintainer's operations, owner-only and local
// only. Left out of a hosted build (T035; FR-005a, FR-005b): only modules under app/owner/ and
// src/owner/ may import it (eslint.config.js "console gateways").
import type { BridgeClient } from './bridge.ts';

// The owner operations are added with their stories (US4, US6, US7, US9, US10).
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface OwnerGateway {}

export function localOwnerGateway(_bridge: BridgeClient): OwnerGateway {
  return {};
}
