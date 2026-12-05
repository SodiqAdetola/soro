// The public keys the app trusts for lesson packs (R-16; docs/dev/content-signing.md). The list
// comes from content/keys/release-keys.json, the same file `soro content verify` uses. Revoked
// keys are never trusted. Dev builds additionally trust the local dev key from the dev seed
// (T065); in production builds `./dev-seed.ts` is an empty module, so no dev key is trusted.
import { releaseKeysSchema, trustedKeysFrom, type TrustedKey } from '@soro/content-schema';
import releaseKeys from '../../../content/keys/release-keys.json';
import * as devSeed from './dev-seed.ts';

export const TRUSTED_KEYS: readonly TrustedKey[] = trustedKeysFrom(
  releaseKeysSchema.parse(releaseKeys),
);

/** Release keys, plus the dev key in dev builds only. */
export function appTrustedKeys(): readonly TrustedKey[] {
  const dev = (devSeed as Partial<typeof devSeed>).devTrustedKeys?.() ?? [];
  return [...TRUSTED_KEYS, ...dev];
}
