// T042, T223: the design-system contrast check (WCAG 2.2 AA; spec SC-026). It reads
// docs/design/tokens.json and checks every semantic pair the design system uses, in every theme
// the file declares.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONTRAST_PAIRS,
  checkContrast,
  contrastRatio,
  type ContrastPair,
} from '../src/commands/a11y-contrast.ts';
import type { DesignTokens } from '../src/commands/theme-generate.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shipped = () =>
  JSON.parse(readFileSync(path.join(repoRoot, 'docs/design/tokens.json'), 'utf8')) as DesignTokens;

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

/** A token file with two semantic tokens over the given primitives, in the given themes. */
function tokens(
  fg: Record<string, string>,
  bg: Record<string, string>,
  themes = Object.keys(fg),
): DesignTokens {
  const s = shipped();
  return {
    ...s,
    shadow: { tokens: [] },
    color: {
      themes: themes.map((id) => ({ id, name: id })),
      tokens: [
        ...themes.flatMap((id) => [
          { name: `fg-${id}`, value: fg[id]! },
          { name: `bg-${id}`, value: bg[id]! },
        ]),
        { name: 'fg', value: Object.fromEntries(themes.map((id) => [id, `{fg-${id}}`])) },
        { name: 'bg', value: Object.fromEntries(themes.map((id) => [id, `{bg-${id}}`])) },
      ],
    },
  };
}
const pair = (use: ContrastPair['use']): ContrastPair[] => [{ fg: 'fg', bg: 'bg', use }];

describe('checkContrast', () => {
  it('fails text below 4.5:1 and passes it at or above', () => {
    const fail = checkContrast(tokens({ a: '#777777' }, { a: '#ffffff' }), pair('text'));
    expect(fail.errors.map((e) => e.code)).toEqual(['CONTRAST_TOO_LOW']);
    expect(checkContrast(tokens({ a: '#767676' }, { a: '#ffffff' }), pair('text')).ok).toBe(true);
  });

  it('uses 3:1 for large text and UI components', () => {
    expect(checkContrast(tokens({ a: '#949494' }, { a: '#ffffff' }), pair('ui')).ok).toBe(true); // 3.03:1
    expect(checkContrast(tokens({ a: '#959595' }, { a: '#ffffff' }), pair('largeText')).ok).toBe(
      false,
    ); // 2.99:1
  });

  it('reports a pair that fails only in the dark theme, naming the theme', () => {
    const r = checkContrast(
      tokens({ light: '#000000', dark: '#333333' }, { light: '#ffffff', dark: '#222222' }),
      pair('text'),
    );
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]!.message).toMatch(/^dark: fg on bg/);
  });

  it('checks a theme added to the token file with no code change', () => {
    const r = checkContrast(
      tokens(
        { light: '#000000', dark: '#ffffff', contrast: '#777777' },
        { light: '#ffffff', dark: '#000000', contrast: '#ffffff' },
      ),
      pair('text'),
    );
    expect(r.results.map((x) => x.theme)).toEqual(['light', 'dark', 'contrast']);
    expect(r.errors.map((e) => e.message)).toEqual([expect.stringMatching(/^contrast: /)]);
  });

  it('reports a pair that names a missing token', () => {
    const r = checkContrast(tokens({ a: '#000000' }, { a: '#ffffff' }), [
      { fg: 'nope', bg: 'bg', use: 'text' },
    ]);
    expect(r.errors.map((e) => e.code)).toEqual(['TOKEN_MISSING']);
  });

  it('covers the README rules: text, on-* fills, statuses, outlines and focus', () => {
    const has = (fg: string, bg: string, use: string) =>
      CONTRAST_PAIRS.some((p) => p.fg === fg && p.bg === bg && p.use === use);
    for (const bg of ['bg', 'surface', 'surface-sunken']) {
      expect(has('text', bg, 'text')).toBe(true);
      expect(has('text-muted', bg, 'text')).toBe(true);
      expect(has('focus', bg, 'ui')).toBe(true);
    }
    for (const fill of ['primary', 'accent', 'celebrate', 'correct', 'incorrect', 'primary-subtle'])
      expect(CONTRAST_PAIRS.some((p) => p.fg === `on-${fill}` && p.bg === fill)).toBe(true);
    for (const s of ['correct', 'accepted', 'incorrect'])
      expect(has(s, `${s}-subtle`, 'text')).toBe(true);
    // Control outlines meet 3:1 on every surface, including the sunken ground of text fields.
    for (const bg of ['bg', 'surface', 'surface-sunken'])
      expect(has('border-strong', bg, 'ui')).toBe(true);
    // Destructive text buttons ("Delete my data") and field errors: `incorrect` text on the page
    // and on cards (README "Navigation", bundle.css `.so-btn--destructive`).
    expect(has('incorrect', 'bg', 'text') && has('incorrect', 'surface', 'text')).toBe(true);
  });

  it('every pair passes AA in every shipped theme', () => {
    const r = checkContrast(shipped());
    expect(new Set(r.results.map((x) => x.theme))).toEqual(new Set(['light', 'dark']));
    expect(r.errors).toEqual([]);
  });
});
