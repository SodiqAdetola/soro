// The Ed25519 library verifies RFC 8032 §7.1 test vector 1 under the strict rules verifyPack uses
// (zip215: false). Only the vector's public parts (public point, message and signature) are
// stored; the vector's private seed is deliberately not kept in the repository.
import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';

ed.hashes.sha512 = sha512;

const RFC8032_TEST1 = {
  pub: 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
  message: '',
  sig: 'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
};

const verify = (sig: string, message: Uint8Array, pub: string) =>
  ed.verify(hexToBytes(sig), message, hexToBytes(pub), { zip215: false });

describe('Ed25519 against RFC 8032 test vector 1', () => {
  it('verifies the published signature', () => {
    expect(verify(RFC8032_TEST1.sig, new Uint8Array(), RFC8032_TEST1.pub)).toBe(true);
  });

  it('rejects the signature over a different message', () => {
    expect(verify(RFC8032_TEST1.sig, new Uint8Array([0]), RFC8032_TEST1.pub)).toBe(false);
  });

  it('rejects a signature with one bit flipped', () => {
    const flipped = (RFC8032_TEST1.sig[0] === 'e' ? 'f' : 'e') + RFC8032_TEST1.sig.slice(1);
    expect(verify(flipped, new Uint8Array(), RFC8032_TEST1.pub)).toBe(false);
  });
});
