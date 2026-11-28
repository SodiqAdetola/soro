// The public keys the app trusts for lesson packs (R-16; docs/dev/content-signing.md). The list
// comes from content/keys/release-keys.json, the same file `soro content verify` uses. Revoked
// keys are never trusted. Dev builds additionally trust a local dev key (T065); production
// builds never do.
import { releaseKeysSchema, trustedKeysFrom, type TrustedKey } from '@soro/content-schema';
import releaseKeys from '../../../content/keys/release-keys.json';

export const TRUSTED_KEYS: readonly TrustedKey[] = trustedKeysFrom(
  releaseKeysSchema.parse(releaseKeys),
);
