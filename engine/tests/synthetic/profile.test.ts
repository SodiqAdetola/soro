// T023 (TDD): loadProfile against the synthetic test language (Principle II).
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { cloneJson, zzProfileJson } from '../helpers/profiles.ts';

describe('loadProfile (zz-synthetic)', () => {
  it('accepts zz-synthetic.json', () => {
    const r = loadProfile(cloneJson(zzProfileJson));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.direction).toBe('rtl');
      expect(r.value.segmentation).toBe('none');
      expect(r.value.dimensions.map((d) => d.kind)).toEqual(['length', 'custom']);
    }
  });

  it('rejects a synthetic profile whose mark is declared twice', () => {
    const p = cloneJson(zzProfileJson) as { dimensions: { marks: { combining: string[] } }[] };
    p.dimensions[1]!.marks.combining = ['\u05B8'];
    const r = loadProfile(p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.some((e) => e.code === 'markInTwoDimensions')).toBe(true);
  });
});
