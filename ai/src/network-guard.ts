// The network guard (contracts/ai-interface.md "Tests"; research A16). Provider adapters reach
// the network only through `guardedFetch`, which refuses every call unless AI_LIVE=1. CI sets
// AI_LIVE=0, and the `ai/` test setup also replaces the global fetch with a refusal.
export class LiveCallRefused extends Error {
  constructor() {
    super('live AI provider calls are off (set AI_LIVE=1 to allow them)');
    this.name = 'LiveCallRefused';
  }
}

export type Env = Readonly<Record<string, string | undefined>>;
/** The part of `fetch` adapters use; `ai/src` has no DOM or Node types (it also runs in Deno). */
export type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
export type FetchResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
};
export type FetchLike = (url: string, init: FetchInit) => Promise<FetchResponse>;

export function assertLiveAllowed(env: Env): void {
  if (env.AI_LIVE !== '1') throw new LiveCallRefused();
}

export function guardedFetch(env: Env, fetchFn: FetchLike): FetchLike {
  return async (url, init) => {
    assertLiveAllowed(env);
    return fetchFn(url, init);
  };
}
