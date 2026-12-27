// A 64-bit FNV-1a hash over UTF-8, as 16 lower-case hex digits (data-model.md
// `Exercise.generated`). Written with 16-bit limbs so it needs no BigInt and no TextEncoder and
// gives the same digits in Node and Hermes. Not cryptographic: it names exercises and orders
// choices deterministically.

/** UTF-8 bytes of `s`, by code point. */
function utf8(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

// The FNV-1a 64-bit offset basis 0xcbf29ce484222325 and prime 0x100000001b3, little-endian limbs.
const OFFSET = [0x2325, 0x8422, 0x9ce4, 0xcbf2];
const PRIME = [0x01b3, 0x0000, 0x0100, 0x0000];

export function fnv1a64(s: string): string {
  let h = [...OFFSET];
  for (const byte of utf8(s)) {
    h[0] = h[0]! ^ byte;
    const r = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; i + j < 4; j++) r[i + j]! += h[i]! * PRIME[j]!;
    }
    // Carry, keeping 16 bits a limb (mod 2^64).
    for (let k = 0; k < 3; k++) {
      r[k + 1]! += Math.floor(r[k]! / 0x10000);
      r[k] = r[k]! % 0x10000;
    }
    r[3] = r[3]! % 0x10000;
    h = r;
  }
  return h
    .reverse()
    .map((x) => x.toString(16).padStart(4, '0'))
    .join('');
}
