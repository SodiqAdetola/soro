// Runs before every `ai/` test file: no test may reach the network (research A16). Adapters use
// `guardedFetch`; this also refuses any direct use of the global fetch.
import { LiveCallRefused } from '../src/network-guard.ts';

if (process.env.AI_LIVE !== '1') {
  globalThis.fetch = (() => {
    throw new LiveCallRefused();
  }) as typeof fetch;
}
