// Pack manifest signing, used only by `tools/` (pack build) and tests. The app never signs.
// The private key comes from the environment in CI (docs/dev/content-signing.md); it is never
// committed or shipped.
import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { canonicalJson } from './canonical-json.ts';

ed.hashes.sha512 = sha512;

const SEED = /^[0-9a-f]{64}$/;

function seed(secretKeyHex: string): Uint8Array {
  if (!SEED.test(secretKeyHex))
    throw new TypeError('signing key must be 64 lowercase hex characters');
  return hexToBytes(secretKeyHex);
}

/** Returns the hex Ed25519 signature over the canonical JSON (RFC 8785) of `manifest`. */
export function signManifest(manifest: unknown, secretKeyHex: string): string {
  return bytesToHex(ed.sign(utf8ToBytes(canonicalJson(manifest)), seed(secretKeyHex)));
}

/** Returns the hex public key for a hex secret seed. */
export function publicKeyFor(secretKeyHex: string): string {
  return bytesToHex(ed.getPublicKey(seed(secretKeyHex)));
}

/** Generates a new random secret seed (hex). For tests and local dev keys only. */
export function generateSecretKey(): string {
  return bytesToHex(ed.utils.randomSecretKey());
}
