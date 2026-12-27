// Estimates awaiting confirmation (spec 002 T068; data-model.md §3; contracts/local-api.md step 6).
// Held in memory for 10 minutes, for the caller who asked, and single use: a confirmed job takes
// its estimate, so a retry needs a new estimate and a new confirmation. Each keeps a hash of what
// the run would do (operation, route, prompt, sources, calls, cost), so a job whose inputs have
// changed since is refused (ESTIMATE_STALE). The cap's spend is not part of it: that is checked
// again when the job is confirmed (OVER_CAP).
import { createHash, randomUUID } from 'node:crypto';
import type { Values } from '../lib/command.ts';

export const ESTIMATE_TTL_MS = 10 * 60_000;

export type StoredEstimate = {
  estimateId: string;
  userId: string;
  operation: string;
  command: string;
  /** The command's values for the run, without --estimate. */
  values: Values;
  hash: string;
  expiresAt: number;
};

/** Fields that change on their own, not with what the run would do. */
const VOLATILE = new Set(Object.keys({ cap: 0, fits: 0, estimateId: 0, expiresAt: 0 }));

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/** What the run would do, without what changes on its own (the cap's spend). */
export function estimateHash(data: Record<string, unknown>): string {
  const kept = Object.fromEntries(Object.entries(data).filter(([k]) => !VOLATILE.has(k)));
  return createHash('sha256').update(canonical(kept)).digest('hex');
}

export function createEstimateStore(now: () => number) {
  const held = new Map<string, StoredEstimate>();
  const sweep = () => {
    for (const [id, e] of held) if (e.expiresAt <= now()) held.delete(id);
  };
  return {
    put(
      e: Omit<StoredEstimate, 'estimateId' | 'expiresAt' | 'hash'> & {
        data: Record<string, unknown>;
      },
    ) {
      sweep();
      const { data, ...rest } = e;
      const stored: StoredEstimate = {
        ...rest,
        estimateId: randomUUID(),
        hash: estimateHash(data),
        expiresAt: now() + ESTIMATE_TTL_MS,
      };
      held.set(stored.estimateId, stored);
      return stored;
    },
    /** Takes the estimate for one run: undefined when unknown, used, expired or another user's. */
    take(estimateId: string, userId: string): StoredEstimate | undefined {
      sweep();
      const e = held.get(estimateId);
      if (!e || e.userId !== userId) return undefined;
      held.delete(estimateId);
      return e;
    },
  };
}

export type EstimateStore = ReturnType<typeof createEstimateStore>;
