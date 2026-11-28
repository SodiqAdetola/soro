// T042: the design-token contrast check (WCAG 2.2 AA).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkContrast, contrastRatio, type Tokens } from '../src/commands/a11y-contrast.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFF', '#FFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });
  it('is symmetric', () => {
    expect(contrastRatio('#1D5AA6', '#FFFFFF')).toBe(contrastRatio('#FFFFFF', '#1D5AA6'));
  });
  it('rejects non-hex colours', () => {
    expect(() => contrastRatio('red', '#FFF')).toThrow();
  });
});

describe('checkContrast', () => {
  const tokens = (fg: string, use: 'text' | 'largeText' | 'ui'): Tokens => ({
    color: { fg, bg: '#FFFFFF' },
    contrastPairs: [{ fg: 'fg', bg: 'bg', use }],
  });

  it('fails text below 4.5:1 and passes it at or above', () => {
    expect(checkContrast(tokens('#777777', 'text')).errors.map((e) => e.code)).toEqual([
      'CONTRAST_TOO_LOW',
    ]);
    expect(checkContrast(tokens('#767676', 'text')).ok).toBe(true);
  });

  it('uses 3:1 for large text and UI components', () => {
    expect(checkContrast(tokens('#949494', 'ui')).ok).toBe(true); // 3.03:1
    expect(checkContrast(tokens('#959595', 'largeText')).ok).toBe(false); // 2.99:1
  });

  it('reports a pair that names a missing token', () => {
    const t: Tokens = { color: {}, contrastPairs: [{ fg: 'x', bg: 'y', use: 'text' }] };
    expect(checkContrast(t).errors.map((e) => e.code)).toEqual(['TOKEN_MISSING']);
  });

  it('every pair in frontend/src/ui/tokens.ts passes AA', async () => {
    const tokens = (await import(path.join(repoRoot, 'frontend/src/ui/tokens.ts'))) as Tokens;
    expect(tokens.contrastPairs.length).toBeGreaterThan(10);
    expect(checkContrast(tokens).errors).toEqual([]);
  });
});
