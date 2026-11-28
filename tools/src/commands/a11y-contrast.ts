// `soro a11y contrast` (T042; constitution Principle X): checks every colour pair declared in
// frontend/src/ui/tokens.ts against WCAG 2.2 AA (1.4.3 text, 1.4.11 non-text contrast).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Command } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';

export type ContrastUse = 'text' | 'largeText' | 'ui';
export const AA_MINIMUM: Record<ContrastUse, number> = { text: 4.5, largeText: 3, ui: 3 };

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

export type Tokens = {
  color: Record<string, string>;
  contrastPairs: readonly { fg: string; bg: string; use: ContrastUse }[];
};

export function checkContrast(tokens: Tokens) {
  const errors: Issue[] = [];
  const results = tokens.contrastPairs.map(({ fg, bg, use }) => {
    const fgHex = tokens.color[fg];
    const bgHex = tokens.color[bg];
    if (!fgHex || !bgHex) {
      errors.push({ code: 'TOKEN_MISSING', message: `${fg} on ${bg}` });
      return { fg, bg, use, ratio: 0 };
    }
    const exact = contrastRatio(fgHex, bgHex);
    // Compare the exact ratio; round only for display, so 2.995:1 never passes as 3:1.
    const ratio = Math.floor(exact * 100) / 100;
    if (exact < AA_MINIMUM[use]) {
      errors.push({
        code: 'CONTRAST_TOO_LOW',
        message: `${fg} on ${bg} (${use}): ${ratio}:1 < ${AA_MINIMUM[use]}:1`,
      });
    }
    return { fg, bg, use, ratio };
  });
  return { ok: errors.length === 0, errors, results };
}

export const a11yContrastCommand: Command = {
  name: 'a11y contrast',
  summary: 'Check design-token colour pairs against WCAG 2.2 AA.',
  usage: 'soro a11y contrast [--tokens <tokens.ts>]',
  options: { tokens: { type: 'string' } },
  async run(values, ctx) {
    const file =
      typeof values.tokens === 'string'
        ? path.resolve(values.tokens)
        : path.join(ctx.repoRoot, 'frontend/src/ui/tokens.ts');
    const tokens = (await import(pathToFileURL(file).href)) as Tokens;
    const { ok, errors, results } = checkContrast(tokens);
    return { ok, data: { pairs: results }, errors, warnings: [] };
  },
};
