// `soro a11y contrast` (T042, T223; spec SC-026; constitution Principle X). Checks every semantic
// colour pair the design system uses against WCAG 2.2 AA (1.4.3 text, 1.4.11 non-text
// contrast), in every theme docs/design/tokens.json declares. A theme added there is checked with
// no code change. The pairs follow docs/design/README.md "Colour" (research A21).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { generateTheme, tokenKey, type DesignTokens } from './theme-generate.ts';

export type ContrastUse = 'text' | 'largeText' | 'ui';
export const AA_MINIMUM: Record<ContrastUse, number> = { text: 4.5, largeText: 3, ui: 3 };

export type ContrastPair = { fg: string; bg: string; use: ContrastUse };

const SURFACES = ['bg', 'surface', 'surface-sunken'];
const on = (fgs: string[], bgs: string[], use: ContrastUse): ContrastPair[] =>
  fgs.flatMap((fg) => bgs.map((bg) => ({ fg, bg, use })));

/** Every pair the design system uses, by semantic token name. */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  // Text and muted text on every surface.
  ...on(['text', 'text-muted'], SURFACES, 'text'),
  // Text on each fill.
  { fg: 'on-primary', bg: 'primary', use: 'text' },
  { fg: 'on-primary', bg: 'primary-pressed', use: 'text' },
  { fg: 'on-primary-subtle', bg: 'primary-subtle', use: 'text' },
  { fg: 'on-accent', bg: 'accent', use: 'text' },
  { fg: 'on-celebrate', bg: 'celebrate', use: 'text' },
  { fg: 'on-correct', bg: 'correct', use: 'text' },
  { fg: 'on-incorrect', bg: 'incorrect', use: 'text' },
  { fg: 'on-brand', bg: 'brand-field', use: 'text' },
  { fg: 'on-brand-muted', bg: 'brand-field', use: 'text' },
  // Accent and link text.
  ...on(['accent-text', 'link'], ['bg', 'surface'], 'text'),
  // Feedback: each status colour, and body text, on its subtle ground.
  { fg: 'correct', bg: 'correct-subtle', use: 'text' },
  { fg: 'accepted', bg: 'accepted-subtle', use: 'text' },
  { fg: 'incorrect', bg: 'incorrect-subtle', use: 'text' },
  // Destructive text buttons and field errors, on the page and on cards.
  ...on(['incorrect'], ['bg', 'surface'], 'text'),
  ...on(['text'], ['correct-subtle', 'accepted-subtle', 'incorrect-subtle'], 'text'),
  // Control outlines and the focus ring.
  ...on(['border-strong'], SURFACES, 'ui'),
  ...on(['focus'], SURFACES, 'ui'),
  // The current lesson node and the progress fill against what surrounds them.
  { fg: 'primary', bg: 'bg', use: 'ui' },
  { fg: 'accent', bg: 'surface-sunken', use: 'ui' },
];

/** WCAG relative luminance of a #RGB or #RRGGBB colour. */
export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new TypeError(`not a hex colour: ${hex}`);
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrastRatio(fg: string, bg: string): number {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (a! + 0.05) / (b! + 0.05);
}

export function checkContrast(src: DesignTokens, pairs: readonly ContrastPair[] = CONTRAST_PAIRS) {
  // Colour resolution only: fonts are not this check's concern.
  const { theme, errors: resolveErrors } = generateTheme(src, { isBundled: () => true });
  const errors: Issue[] = [...resolveErrors];
  const results: (ContrastPair & { theme: string; ratio: number })[] = [];
  if (!theme) return { ok: false, errors, results };
  for (const id of theme.themeIds) {
    const colors = theme.colors[id]!;
    for (const p of pairs) {
      const fgHex = colors[tokenKey(p.fg)];
      const bgHex = colors[tokenKey(p.bg)];
      if (!fgHex || !bgHex) {
        errors.push({ code: 'TOKEN_MISSING', message: `${id}: ${p.fg} on ${p.bg}` });
        continue;
      }
      const exact = contrastRatio(fgHex, bgHex);
      // Compare the exact ratio; round only for display, so 2.995:1 never passes as 3:1.
      const ratio = Math.floor(exact * 100) / 100;
      if (exact < AA_MINIMUM[p.use]) {
        errors.push({
          code: 'CONTRAST_TOO_LOW',
          message: `${id}: ${p.fg} on ${p.bg} (${p.use}): ${ratio}:1 < ${AA_MINIMUM[p.use]}:1`,
        });
      }
      results.push({ ...p, theme: id, ratio });
    }
  }
  return { ok: errors.length === 0, errors, results };
}

export const a11yContrastCommand: Command = {
  name: 'a11y contrast',
  summary: 'Check the design system’s colour pairs against WCAG 2.2 AA, in every theme.',
  usage: 'soro a11y contrast [--tokens <tokens.json>]',
  options: { tokens: { type: 'string' } },
  async run(values, ctx) {
    const file =
      typeof values.tokens === 'string'
        ? path.resolve(values.tokens)
        : path.join(ctx.repoRoot, 'docs/design/tokens.json');
    const src = JSON.parse(readFileSync(file, 'utf8')) as DesignTokens;
    const { ok, errors, results } = checkContrast(src);
    return { ok, data: { pairs: results }, errors, warnings: [] };
  },
};
