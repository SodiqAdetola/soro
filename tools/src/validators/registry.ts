// The validator adapter registry (contracts/language-bundle.md "Validator interface"; research
// A19; T177). Bundles name adapters; an unknown name is a load error, and a `testOnly` adapter is
// refused by `pack build --env prod` and by `soro policy set --mode auto_with_audit`.
import type { Resource } from '@soro/content-schema';
import type { Validator } from './interface.ts';
import { stubValidator } from './stub.ts';

export type AdapterInfo = {
  readonly testOnly: boolean;
  /** Makes the adapter. Absent only in registries built for bundle-loading tests. */
  readonly create?: () => Validator;
};

export type AdapterRegistry = { lookup(name: string): AdapterInfo | undefined };

const ADAPTERS: Readonly<Record<string, AdapterInfo>> = {
  /** Deterministic and driven by `options`; used by the synthetic bundle and tests. */
  stub: { testOnly: true, create: () => stubValidator() },
};

export const defaultRegistry: AdapterRegistry = {
  lookup: (name) => (Object.hasOwn(ADAPTERS, name) ? ADAPTERS[name] : undefined),
};

/** A registry for tests: exactly the adapters given. */
export const registryOf = (adapters: Record<string, AdapterInfo>): AdapterRegistry => ({
  lookup: (name) => (Object.hasOwn(adapters, name) ? adapters[name] : undefined),
});

export type Created =
  { ok: true; value: Validator } | { ok: false; code: 'ADAPTER_UNKNOWN'; message: string };

/** The adapter a bundle names. An unknown name (or one with no implementation) is an error. */
export function createValidator(registry: AdapterRegistry, name: string): Created {
  const info = registry.lookup(name);
  if (!info?.create) return { ok: false, code: 'ADAPTER_UNKNOWN', message: name };
  return { ok: true, value: info.create() };
}

/** The resources a validator may see: those its config names that the licence audit cleared for
 * `validation` (FR-068). Anything else, including an unknown ID, is left out. */
export function resolveResources(ids: readonly string[], all: readonly Resource[]): Resource[] {
  const byId = new Map(all.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    return r && r.audit.status === 'cleared' && r.allowedUses.includes('validation') ? [r] : [];
  });
}
