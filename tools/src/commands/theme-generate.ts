// `soro theme generate [--check]` (T213; research A21; constitution Principle X). Reads the design
// system's source of truth, docs/design/tokens.json, and writes the typed theme module the app
// uses, frontend/src/ui/theme.generated.ts. The module holds semantic tokens only, resolved per
// theme; primitives never reach the app. `--check` fails if the committed module is stale.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';

type Token<V> = { name: string; value: V; usage?: string };
type Style = {
  name: string;
  family?: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: number;
  letterSpacing?: string;
};

/** The parts of docs/design/tokens.json the generator reads. */
export type DesignTokens = {
  name: string;
  version: number;
  color: {
    themes: { id: string; name: string }[];
    tokens: Token<string | Record<string, string>>[];
  };
  type: {
    families: Record<string, string>;
    groups: { name: string; family: string; styles: Style[] }[];
  };
  spacing: { tokens: Token<string>[] };
  radius: { tokens: Token<string>[] };
  size: { tokens: Token<string>[] };
  shadow: { tokens: Token<Record<string, string>>[] };
  motion?: { tokens: Token<string>[] };
};

export type FontRef = {
  /** The family's first name in tokens.json, e.g. "Noto Sans". */
  family: string;
  weight: number;
  /** The name the app registers the font under, e.g. "NotoSans_500Medium". */
  registeredName: string;
  /** The @expo-google-fonts package and file, e.g. "noto-sans", "500Medium/NotoSans_500Medium.ttf". */
  pkg: string;
  file: string;
};

export type TextStyle = {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
};

export type Theme = {
  themeIds: string[];
  colors: Record<string, Record<string, string>>;
  shadows: Record<string, Record<string, string | null>>;
  typography: Record<string, TextStyle>;
  fonts: string[];
  space: Record<string, number>;
  radius: Record<string, number>;
  size: Record<string, number>;
  motion: Record<string, number>;
};

const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin',
  200: 'ExtraLight',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const ALIAS = /^\{([a-z0-9-]+)\}$/i;

/** `surface-sunken` → `surfaceSunken`; `space-5` with prefix `space` → `5`. */
export function tokenKey(name: string, prefix?: string): string {
  const bare = prefix && name.startsWith(`${prefix}-`) ? name.slice(prefix.length + 1) : name;
  return bare.replace(/-([a-z0-9])/gi, (_, c: string) => c.toUpperCase());
}

const px = (v: string) => {
  const m = /^(-?\d+(?:\.\d+)?)px$/.exec(v.trim());
  if (!m) throw new TypeError(`not a px value: ${v}`);
  return Number(m[1]);
};
const ms = (v: string) => {
  const m = /^(\d+(?:\.\d+)?)ms$/.exec(v.trim());
  if (!m) throw new TypeError(`not a ms value: ${v}`);
  return Number(m[1]);
};

/** The first family name in a CSS font stack: `"Noto Sans", system-ui` → `Noto Sans`. */
function firstFamily(stack: string): string {
  return stack
    .split(',')[0]!
    .trim()
    .replace(/^["']|["']$/g, '');
}

export function fontRef(family: string, weight: number): FontRef {
  const compact = family.replace(/\s+/g, '');
  const instance = `${weight}${WEIGHT_NAMES[weight] ?? String(weight)}`;
  const registeredName = `${compact}_${instance}`;
  return {
    family,
    weight,
    registeredName,
    pkg: family.toLowerCase().replace(/\s+/g, '-'),
    file: `${instance}/${registeredName}.ttf`,
  };
}

export function generateTheme(
  src: DesignTokens,
  { isBundled }: { isBundled: (font: FontRef) => boolean },
): { errors: Issue[]; theme?: Theme; code: string } {
  const errors: Issue[] = [];
  const err = (code: string, message: string) => errors.push({ code, message });
  const themeIds = src.color.themes.map((t) => t.id);

  // Colour: primitives are plain strings, semantic tokens map each theme to a {primitive}.
  const primitives = new Map<string, string>();
  const semantic = new Set<string>();
  for (const t of src.color.tokens) {
    if (typeof t.value === 'string') {
      if (!HEX.test(t.value)) err('THEME_NOT_HEX', `primitive ${t.name}: ${t.value}`);
      primitives.set(t.name, t.value.toLowerCase());
    } else semantic.add(t.name);
  }
  const colors: Theme['colors'] = Object.fromEntries(themeIds.map((id) => [id, {}]));
  for (const t of src.color.tokens) {
    if (typeof t.value === 'string') continue;
    for (const key of Object.keys(t.value)) {
      if (!themeIds.includes(key)) err('THEME_UNKNOWN_THEME', `${t.name}: theme "${key}"`);
    }
    for (const id of themeIds) {
      const ref = t.value[id];
      if (ref === undefined) {
        err('THEME_VALUE_MISSING', `${t.name} has no value for theme "${id}"`);
        continue;
      }
      const alias = ALIAS.exec(ref)?.[1];
      if (!alias) err('THEME_NOT_ALIAS', `${t.name} (${id}): ${ref} is not a {primitive} alias`);
      else if (semantic.has(alias))
        err('THEME_SEMANTIC_ALIAS', `${t.name} (${id}) aliases semantic token ${alias}`);
      else if (!primitives.has(alias))
        err('THEME_UNKNOWN_ALIAS', `${t.name} (${id}) aliases unknown primitive ${alias}`);
      else colors[id]![tokenKey(t.name)] = primitives.get(alias)!;
    }
  }

  // Shadows: a CSS box-shadow string per theme (React Native's `boxShadow`), or null for none.
  const shadows: Theme['shadows'] = Object.fromEntries(themeIds.map((id) => [id, {}]));
  for (const t of src.shadow.tokens) {
    for (const id of themeIds) {
      const v = t.value[id];
      if (v === undefined) err('THEME_VALUE_MISSING', `${t.name} has no value for theme "${id}"`);
      else shadows[id]![tokenKey(t.name, 'shadow')] = v === 'none' ? null : v;
    }
  }

  // Type: each (family, weight) is its own registered font, because React Native cannot
  // reliably pick a weight of a custom family on iOS.
  const typography: Theme['typography'] = {};
  const fonts = new Set<string>();
  for (const group of src.type.groups) {
    for (const style of group.styles) {
      const familyKey = style.family ?? group.family;
      const stack = src.type.families[familyKey];
      if (!stack) {
        err('THEME_UNKNOWN_FAMILY', `${style.name}: family "${familyKey}"`);
        continue;
      }
      const font = fontRef(firstFamily(stack), style.fontWeight);
      if (!isBundled(font)) {
        err(
          'THEME_FONT_NOT_BUNDLED',
          `${style.name}: ${font.family} ${font.weight} (${font.registeredName}) is not bundled`,
        );
        continue;
      }
      fonts.add(font.registeredName);
      const fontSize = px(style.fontSize);
      const text: TextStyle = {
        fontFamily: font.registeredName,
        fontSize,
        lineHeight: px(style.lineHeight),
      };
      if (style.letterSpacing) {
        const em = /^(-?\d+(?:\.\d+)?)em$/.exec(style.letterSpacing.trim());
        text.letterSpacing = em ? Number(em[1]) * fontSize : px(style.letterSpacing);
      }
      typography[tokenKey(style.name)] = text;
    }
  }

  const scale = (tokens: Token<string>[], prefix: string, parse: (v: string) => number) =>
    Object.fromEntries(tokens.map((t) => [tokenKey(t.name, prefix), parse(t.value)]));

  const theme: Theme = {
    themeIds,
    colors,
    shadows,
    typography,
    fonts: [...fonts].sort(),
    space: scale(src.spacing.tokens, 'space', px),
    radius: scale(src.radius.tokens, 'radius', px),
    size: scale(src.size.tokens, 'size', px),
    motion: scale(src.motion?.tokens ?? [], 'motion', ms),
  };
  if (errors.length) return { errors, code: '' };
  return { errors, theme, code: render(theme) };
}

const lit = (v: unknown) => JSON.stringify(v, null, 2).replace(/"([A-Za-z_$][\w$]*)":/g, '$1:');

function render(t: Theme): string {
  const first = t.themeIds[0]!;
  return `// GENERATED by \`pnpm soro theme generate\` from docs/design/tokens.json (research A21).
// Do not edit: change docs/design/tokens.json and regenerate. \`pnpm lint\` fails if this is stale.
// Semantic tokens only (constitution Principle X). Read it through useTheme(), never directly.

export const themeIds = ${lit(t.themeIds)} as const;
export type ThemeId = (typeof themeIds)[number];

export const colors = ${lit(t.colors)} as const;
export type ColorToken = keyof (typeof colors)[${JSON.stringify(first)}];
export type ColorSet = Record<ColorToken, string>;

/** CSS box-shadow strings for React Native's \`boxShadow\`; null where a theme has none. */
export const shadows = ${lit(t.shadows)} as const;
export type ShadowToken = keyof (typeof shadows)[${JSON.stringify(first)}];

/** Every font the type styles use, by registered name (frontend/src/ui/fonts.ts loads them). */
export const fonts = ${lit(t.fonts)} as const;
export type FontName = (typeof fonts)[number];

export const typography = ${lit(t.typography)} as const;
export type TypographyToken = keyof typeof typography;

export const space = ${lit(t.space)} as const;
export const radius = ${lit(t.radius)} as const;
export const size = ${lit(t.size)} as const;
/** Durations in ms. */
export const motion = ${lit(t.motion)} as const;
`;
}

const TOKENS = 'docs/design/tokens.json';
const OUT = 'frontend/src/ui/theme.generated.ts';

export const themeGenerateCommand: Command = {
  name: 'theme generate',
  summary: `Generate ${OUT} from ${TOKENS} (semantic tokens only). --check fails if it is stale.`,
  usage: 'soro theme generate [--check]',
  options: { check: { type: 'boolean' } },
  async run(values, ctx) {
    const src = JSON.parse(readFileSync(path.join(ctx.repoRoot, TOKENS), 'utf8')) as DesignTokens;
    const fontsDir = path.join(ctx.repoRoot, 'frontend/node_modules/@expo-google-fonts');
    const { errors, code } = generateTheme(src, {
      isBundled: (f) => existsSync(path.join(fontsDir, f.pkg, f.file)),
    });
    if (errors.length) return { ok: false, errors, warnings: [] };
    const out = path.join(ctx.repoRoot, OUT);
    const current = existsSync(out) ? readFileSync(out, 'utf8') : undefined;
    if (values.check) {
      return current === code
        ? { ok: true, errors: [], warnings: [] }
        : {
            ok: false,
            errors: [{ code: 'THEME_STALE', path: OUT, message: 'run `pnpm soro theme generate`' }],
            warnings: [],
          };
    }
    if (current !== code) writeFileSync(out, code);
    return { ok: true, data: { written: OUT }, errors: [], warnings: [] };
  },
};
