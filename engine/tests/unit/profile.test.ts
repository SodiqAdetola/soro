// T023 (TDD): loadProfile accepts valid profiles and rejects invalid ones with typed errors.
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { cloneJson, yoProfileJson } from '../helpers/profiles.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const yo = () => cloneJson(yoProfileJson) as Json;

describe('loadProfile', () => {
  it('accepts yo.json', () => {
    const r = loadProfile(yo());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.languageCode).toBe('yo');
      expect(r.value.dimensions.map((d) => d.id)).toEqual(['tone', 'underdot']);
    }
  });

  it.each([null, undefined, 'yo', 42, [], {}])('rejects %s with ProfileError[]', (input) => {
    const r = loadProfile(input);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.length).toBeGreaterThan(0);
      for (const e of r.error) {
        expect(typeof e.code).toBe('string');
        expect(Array.isArray(e.path)).toBe(true);
      }
    }
  });

  it('reports the path and code of each problem', () => {
    const p = yo();
    p.dimensions[0].marks.combining = ['x'];
    delete p.dimensions[0].marks.valueLabelKeys; // they would name marks no longer declared
    p.inputEquivalences[0].dimension = 'nasal';
    delete p.properNames; // their spoken forms use the tone marks removed above
    const r = loadProfile(p);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const found = r.error.map((e) => `${e.path.join('.')}:${e.code}`).sort();
      expect(found).toEqual([
        'dimensions.0.marks.combining.0:combiningMark',
        'inputEquivalences.0.dimension:unknownDimension',
      ]);
    }
  });

  it('rejects text in a non-NFC form', () => {
    const p = yo();
    p.inputEquivalences[0].canonical = 'o\u0323';
    const r = loadProfile(p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.some((e) => e.code === 'notNfc')).toBe(true);
  });

  it('makes no language-code checks: the same data under another code loads identically', () => {
    const a = loadProfile(yo());
    const b = loadProfile({ ...yo(), languageCode: 'qq-renamed', screenReaderLang: 'qq' });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect({ ...b.value, languageCode: 'yo', screenReaderLang: 'yo' }).toEqual(a.value);
    }
  });

  it('returns a profile that cannot be mutated by callers', () => {
    const r = loadProfile(yo());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Object.isFrozen(r.value)).toBe(true);
      expect(Object.isFrozen(r.value.dimensions[0]!.marks.combining)).toBe(true);
    }
  });
});
