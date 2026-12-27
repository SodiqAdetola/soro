// RFC 8785 (JCS) canonical JSON, used for the manifest signature.
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/canonical-json.ts';

describe('canonicalJson', () => {
  it('sorts object keys by UTF-16 code units, recursively, with no whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
    // "€" (€) sorts after "\r" and before "\ud83d" (an astral character's high surrogate).
    expect(canonicalJson({ '\u{1F600}': 1, '\u20AC': 2, '\r': 3, '1': 4 })).toBe(
      '{"\\r":3,"1":4,"\u20AC":2,"\u{1F600}":1}',
    );
  });

  it('serialises numbers and strings the ECMAScript way (RFC 8785 \u00A73.2.2)', () => {
    expect(canonicalJson([1e21, 0.1, -0, 1.5e-7, 'a\u0000\u001f"\\/'])).toBe(
      '[1e+21,0.1,0,1.5e-7,"a\\u0000\\u001f\\"\\\\/"]',
    );
  });

  it('keeps NFC and NFD text distinct (no normalisation is applied)', () => {
    expect(canonicalJson('\u1ECD')).not.toBe(canonicalJson('o\u0323'));
  });

  it('rejects values JSON cannot represent', () => {
    expect(() => canonicalJson(Number.NaN)).toThrow();
    expect(() => canonicalJson(Infinity)).toThrow();
    expect(() => canonicalJson({ a: () => 1 })).toThrow();
    expect(() => canonicalJson(10n)).toThrow();
  });

  it('omits undefined object members, as JSON.stringify does', () => {
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
  });
});
