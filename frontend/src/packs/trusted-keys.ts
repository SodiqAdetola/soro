// The public keys the app trusts for lesson packs (R-16; docs/dev/content-signing.md): the release
// keys (release-keys.ts). Dev builds additionally trust the local dev key from the dev seed
// (T065); in production builds `./dev-seed.ts` is an empty module, so no dev key is trusted.
import type { TrustedKey } from '@soro/content-schema';
import * as devSeed from './dev-seed.ts';
import { TRUSTED_KEYS } from './release-keys.ts';

export { TRUSTED_KEYS };

/** Release keys, plus the dev key in dev builds only. */
export function appTrustedKeys(): readonly TrustedKey[] {
  const dev = (devSeed as Partial<typeof devSeed>).devTrustedKeys?.() ?? [];
  return [...TRUSTED_KEYS, ...dev];
}
