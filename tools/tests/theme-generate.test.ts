// T212: the theme generator (research A21). docs/design/tokens.json → the typed, semantic-only
// theme module in frontend/src/ui/theme.generated.ts.
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  generateTheme,
  themeGenerateCommand,
  type DesignTokens,
} from '../src/commands/theme-generate.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bundled = () => true;

/** A small but complete token file in the docs/design/tokens.json shape. */
function source(overrides: Partial<DesignTokens['color']> = {}): DesignTokens {
  return {
    name: 'Test',
    version: 1,
    color: {
      themes: [
        { id: 'light', name: 'Light' },
        { id: 'dark', name: 'Dark' },
      ],
      tokens: [
        { name: 'ink-900', value: '#1a1714' },
        { name: 'paper', value: '#ffffff' },
        { name: 'night-900', value: '#151412' },
        { name: 'bg', value: { light: '{paper}', dark: '{night-900}' } },
        { name: 'surface-sunken', value: { light: '{ink-900}', dark: '{paper}' } },
      ],
      ...overrides,
    },
    type: {
      families: {
        sans: '"Instrument Sans", system-ui, sans-serif',
        display: '"Noto Serif Display", serif',
      },
      groups: [
        {
          name: 'Interface',
          family: 'sans',
          styles: [
            { name: 'body-strong', fontSize: '17px', lineHeight: '24px', fontWeight: 600 },
            {
              name: 'label',
              fontSize: '13px',
              lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: '0.02em',
            },
          ],
        },
        {
          name: 'Display',
          family: 'display',
          styles: [{ name: 'display-xl', fontSize: '40px', lineHeight: '44px', fontWeight: 600 }],
        },
      ],
    },
    spacing: { tokens: [{ name: 'space-5', value: '20px' }] },
    radius: { tokens: [{ name: 'radius-pill', value: '999px' }] },
    size: { tokens: [{ name: 'size-touch', value: '48px' }] },
    shadow: {
      tokens: [
        { name: 'shadow-raised', value: { light: '0 1px 2px rgba(0,0,0,0.1)', dark: 'none' } },
      ],
    },
    motion: { tokens: [{ name: 'motion-press', value: '120ms' }] },
  };
}

const codes = (r: ReturnType<typeof generateTheme>) => r.errors.map((e) => e.code);

describe('generateTheme', () => {
  it('resolves every semantic token for every theme through its primitive alias', () => {
    const r = generateTheme(source(), { isBundled: bundled });
    expect(r.errors).toEqual([]);
    expect(r.theme!.colors).toEqual({
      light: { bg: '#ffffff', surfaceSunken: '#1a1714' },
      dark: { bg: '#151412', surfaceSunken: '#ffffff' },
    });
  });

  it('never emits a primitive', () => {
    const { code } = generateTheme(source(), { isBundled: bundled });
    expect(code).not.toMatch(/ink900|ink-900|night900|paper:/);
  });

  it('rejects an alias to an unknown primitive, naming the token', () => {
    const r = generateTheme(
      source({ tokens: [{ name: 'bg', value: { light: '{nope}', dark: '{nope}' } }] }),
      { isBundled: bundled },
    );
    expect(codes(r)).toContain('THEME_UNKNOWN_ALIAS');
    expect(r.errors[0]!.message).toContain('bg');
  });

  it('rejects a semantic token missing a declared theme', () => {
    const r = generateTheme(
      source({
        tokens: [
          { name: 'paper', value: '#ffffff' },
          { name: 'bg', value: { light: '{paper}' } },
        ],
      }),
      { isBundled: bundled },
    );
    expect(codes(r)).toEqual(['THEME_VALUE_MISSING']);
    expect(r.errors[0]!.message).toMatch(/bg.*dark/);
  });

  it('rejects a semantic token that aliases another semantic token', () => {
    const r = generateTheme(
      source({
        tokens: [
          { name: 'paper', value: '#ffffff' },
          { name: 'bg', value: { light: '{paper}', dark: '{paper}' } },
          { name: 'surface', value: { light: '{bg}', dark: '{paper}' } },
        ],
      }),
      { isBundled: bundled },
    );
    expect(codes(r)).toEqual(['THEME_SEMANTIC_ALIAS']);
    expect(r.errors[0]!.message).toContain('surface');
  });

  it('rejects a primitive that is not a hex colour, and a value for an undeclared theme', () => {
    const r = generateTheme(
      source({
        tokens: [
          { name: 'paper', value: 'white' },
          { name: 'bg', value: { light: '{paper}', dark: '{paper}', sepia: '{paper}' } },
        ],
      }),
      { isBundled: bundled },
    );
    expect(codes(r).sort()).toEqual(['THEME_NOT_HEX', 'THEME_UNKNOWN_THEME']);
  });

  it('camelCases names, strips group prefixes, and converts px and em to points', () => {
    const { theme } = generateTheme(source(), { isBundled: bundled });
    expect(theme!.space).toEqual({ 5: 20 });
    expect(theme!.radius).toEqual({ pill: 999 });
    expect(theme!.size).toEqual({ touch: 48 });
    expect(theme!.motion).toEqual({ press: 120 });
    expect(theme!.typography.bodyStrong).toEqual({
      fontFamily: 'InstrumentSans_600SemiBold',
      fontSize: 17,
      lineHeight: 24,
    });
    expect(theme!.typography.label!.letterSpacing).toBeCloseTo(0.26, 5);
    expect(theme!.typography.displayXl!.fontFamily).toBe('NotoSerifDisplay_600SemiBold');
  });

  it('honours a per-style family override', () => {
    const s = source();
    s.type.groups[0]!.styles.push({
      name: 'target-hero',
      family: 'display',
      fontSize: '36px',
      lineHeight: '52px',
      fontWeight: 500,
    });
    expect(generateTheme(s, { isBundled: bundled }).theme!.typography.targetHero!.fontFamily).toBe(
      'NotoSerifDisplay_500Medium',
    );
  });

  it('lists every font the styles use, once', () => {
    const { theme } = generateTheme(source(), { isBundled: bundled });
    expect(theme!.fonts).toEqual(['InstrumentSans_600SemiBold', 'NotoSerifDisplay_600SemiBold']);
  });

  it('rejects a weight with no bundled font', () => {
    const r = generateTheme(source(), {
      isBundled: (f) => f.registeredName !== 'NotoSerifDisplay_600SemiBold',
    });
    expect(codes(r)).toEqual(['THEME_FONT_NOT_BUNDLED']);
    expect(r.errors[0]!.message).toContain('display-xl');
  });

  it('maps "none" shadows to null per theme', () => {
    const { theme } = generateTheme(source(), { isBundled: bundled });
    expect(theme!.shadows).toEqual({
      light: { raised: '0 1px 2px rgba(0,0,0,0.1)' },
      dark: { raised: null },
    });
  });

  it('is deterministic', () => {
    expect(generateTheme(source(), { isBundled: bundled }).code).toBe(
      generateTheme(source(), { isBundled: bundled }).code,
    );
  });
});

describe('soro theme generate', () => {
  const ctxFor = (repo: string) => ({ repoRoot: repo, env: {}, homeDir: repo });

  function fakeRepo() {
    const repo = mkdtempSync(path.join(tmpdir(), 'soro-theme-'));
    mkdirSync(path.join(repo, 'docs/design'), { recursive: true });
    mkdirSync(path.join(repo, 'frontend/src/ui'), { recursive: true });
    writeFileSync(path.join(repo, 'docs/design/tokens.json'), JSON.stringify(source()));
    // Font files, laid out as the @expo-google-fonts packages lay them out.
    for (const [pkg, file] of [
      ['instrument-sans', '600SemiBold/InstrumentSans_600SemiBold.ttf'],
      ['noto-serif-display', '600SemiBold/NotoSerifDisplay_600SemiBold.ttf'],
    ] as const) {
      const p = path.join(repo, 'frontend/node_modules/@expo-google-fonts', pkg, file);
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, '');
    }
    return repo;
  }

  it('writes the module, and --check passes when it is current and fails when it is stale', async () => {
    const repo = fakeRepo();
    const out = path.join(repo, 'frontend/src/ui/theme.generated.ts');
    expect((await themeGenerateCommand.run({ check: true }, ctxFor(repo))).errors[0]!.code).toBe(
      'THEME_STALE',
    );
    expect((await themeGenerateCommand.run({}, ctxFor(repo))).ok).toBe(true);
    expect(readFileSync(out, 'utf8')).toContain('export const colors');
    expect((await themeGenerateCommand.run({ check: true }, ctxFor(repo))).ok).toBe(true);
    writeFileSync(out, readFileSync(out, 'utf8').replace('#ffffff', '#fffffe'));
    expect((await themeGenerateCommand.run({ check: true }, ctxFor(repo))).errors[0]!.code).toBe(
      'THEME_STALE',
    );
  });

  it('reports a font that is not installed', async () => {
    const repo = fakeRepo();
    const s = source();
    s.type.groups[0]!.styles.push({
      name: 'body',
      fontSize: '17px',
      lineHeight: '24px',
      fontWeight: 400,
    });
    writeFileSync(path.join(repo, 'docs/design/tokens.json'), JSON.stringify(s));
    const r = await themeGenerateCommand.run({}, ctxFor(repo));
    expect(r.errors.map((e) => e.code)).toEqual(['THEME_FONT_NOT_BUNDLED']);
  });

  it('the committed module matches docs/design/tokens.json', async () => {
    const r = await themeGenerateCommand.run({ check: true }, ctxFor(repoRoot));
    expect(r.errors).toEqual([]);
  });
});
