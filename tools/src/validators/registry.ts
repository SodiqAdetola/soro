// The validator adapter registry (contracts/language-bundle.md "Validator interface"; research
// A19). Bundles name adapters; an unknown name is a load error, and a `testOnly` adapter is
// refused by `pack build --env prod` and by `soro policy set --mode auto_with_audit`.
//
// Phase 8a registers only what bundles may name and whether each is test-only. The adapters
// themselves (`validate`) arrive with T177, which extends this file.
export type AdapterInfo = { readonly testOnly: boolean };

export type AdapterRegistry = { lookup(name: string): AdapterInfo | undefined };

const ADAPTERS: Readonly<Record<string, AdapterInfo>> = {
  /** Deterministic and driven by `options`; used by the synthetic bundle and tests. */
  stub: { testOnly: true },
};

export const defaultRegistry: AdapterRegistry = {
  lookup: (name) => (Object.hasOwn(ADAPTERS, name) ? ADAPTERS[name] : undefined),
};

/** A registry for tests: exactly the adapters given. */
export const registryOf = (adapters: Record<string, AdapterInfo>): AdapterRegistry => ({
  lookup: (name) => (Object.hasOwn(adapters, name) ? adapters[name] : undefined),
});
