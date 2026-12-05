// T190: the standalone signed course outline (contracts/lesson-pack.md "Course outline file").
// It is verified with the same release keys as packs; a tampered or unknown-key outline is
// refused, and every can-do item it carries must be listed at its version.
import { describe, expect, it } from 'vitest';
import { verifyOutlineFile } from '../src/index.ts';
import { validOutline } from './fixtures.ts';
import { keyPair, sign, trusted } from './pack-helpers.ts';

const key = keyPair('rel-test');
const file = () => ({
  outlineFormat: 1,
  courseId: 'c1',
  releaseKeyId: 'rel-test',
  builtAt: '2026-11-29T12:00:00Z',
  outline: validOutline(),
  items: [{ itemId: 'en.cando.u1', version: 1, status: 'approved' }],
});

describe('verifyOutlineFile', () => {
  it('accepts a signed outline from a trusted key', () => {
    const f = file();
    const r = verifyOutlineFile(f, sign(f, key.secretKey), [trusted(key)]);
    expect(r).toEqual({ ok: true, value: f });
  });

  it('refuses a tampered outline', () => {
    const f = file();
    const sig = sign(f, key.secretKey);
    f.outline.sections[0]!.units[0]!.canDo.text = 'changed after signing';
    expect(verifyOutlineFile(f, sig, [trusted(key)])).toEqual({
      ok: false,
      error: 'SIGNATURE_INVALID',
    });
  });

  it('refuses an unknown key', () => {
    const f = file();
    const other = keyPair('other');
    expect(verifyOutlineFile(f, sign(f, other.secretKey), [trusted(other)])).toEqual({
      ok: false,
      error: 'UNKNOWN_KEY',
    });
  });

  it('refuses a can-do item that is not listed at its version, and a malformed file', () => {
    const f = { ...file(), items: [{ itemId: 'en.cando.u1', version: 2, status: 'approved' }] };
    expect(verifyOutlineFile(f, sign(f, key.secretKey), [trusted(key)])).toEqual({
      ok: false,
      error: 'OUTLINE_INVALID',
    });
    const g = { ...file(), extra: true };
    expect(verifyOutlineFile(g, sign(g, key.secretKey), [trusted(key)])).toEqual({
      ok: false,
      error: 'OUTLINE_INVALID',
    });
  });
});
