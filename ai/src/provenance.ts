// Provenance on every AI result (contracts/ai-interface.md `Provenance`; Principle IV).
import type { AiCallProvenance } from './interfaces.ts';

/** ISO 8601 to the second, in UTC. */
export const isoSeconds = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

export function makeProvenance(p: {
  provider: string;
  model: string;
  promptRef?: { id: string; version: string };
  requestId: string;
  at: Date;
  costUsd: number;
  latencyMs: number;
}): AiCallProvenance {
  return {
    provider: p.provider,
    model: p.model,
    ...(p.promptRef ? { promptId: p.promptRef.id, promptVersion: p.promptRef.version } : {}),
    requestId: p.requestId,
    timestamp: isoSeconds(p.at),
    costUsd: p.costUsd,
    latencyMs: Math.max(0, Math.round(p.latencyMs)),
  };
}

export function isProvenance(p: unknown): p is AiCallProvenance {
  if (typeof p !== 'object' || p === null) return false;
  const v = p as Record<string, unknown>;
  const str = (k: string) => typeof v[k] === 'string' && (v[k] as string).length > 0;
  return (
    str('provider') &&
    str('model') &&
    str('requestId') &&
    str('timestamp') &&
    !Number.isNaN(Date.parse(v.timestamp as string)) &&
    typeof v.costUsd === 'number' &&
    v.costUsd >= 0 &&
    typeof v.latencyMs === 'number' &&
    v.latencyMs >= 0
  );
}
