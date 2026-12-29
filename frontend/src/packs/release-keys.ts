// The release keys the app trusts for lesson packs (R-16; docs/dev/content-signing.md), from
// content/keys/release-keys.json, the same file `soro content verify` uses. Revoked keys are never
// trusted. Kept apart from trusted-keys.ts so the pack reader does not import the dev seed (which
// imports the store, which imports the reader): the pack modules have no import cycle.
import { releaseKeysSchema, trustedKeysFrom, type TrustedKey } from '@soro/content-schema';
import releaseKeys from '../../../content/keys/release-keys.json';

export const TRUSTED_KEYS: readonly TrustedKey[] = trustedKeysFrom(
  releaseKeysSchema.parse(releaseKeys),
);
