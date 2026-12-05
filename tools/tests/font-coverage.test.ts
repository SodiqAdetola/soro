// T219: the bundled target typefaces cover every character a language profile can show
// (spec FR-077; research A21). Reads each production profile's letters and marks as data, so
// no language is named here (Principle I). The synthetic test language (zz-*) is never shown
// with production fonts and is skipped.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fontRef } from '../src/commands/theme-generate.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Code points in a TrueType/OpenType font's Unicode cmap (formats 4 and 12). */
function cmapCodePoints(file: string): Set<number> {
  const buf = readFileSync(file);
  const numTables = buf.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (buf.toString('latin1', rec, rec + 4) === 'cmap') cmap = buf.readUInt32BE(rec + 8);
  }
  if (cmap < 0) throw new Error(`no cmap in ${file}`);
  const out = new Set<number>();
  const subtables = buf.readUInt16BE(cmap + 2);
  for (let i = 0; i < subtables; i++) {
    const off = cmap + buf.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = buf.readUInt16BE(off);
    if (format === 4) {
      const segX2 = buf.readUInt16BE(off + 6);
      const ends = off + 14;
      const starts = ends + segX2 + 2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = buf.readUInt16BE(ends + s * 2);
        const start = buf.readUInt16BE(starts + s * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) out.add(c);
      }
    } else if (format === 12) {
      const groups = buf.readUInt32BE(off + 12);
      for (let g = 0; g < groups; g++) {
        const base = off + 16 + g * 12;
        for (let c = buf.readUInt32BE(base); c <= buf.readUInt32BE(base + 4); c++) out.add(c);
      }
    }
  }
  return out;
}

type Profile = {
  languageCode: string;
  dimensions: {
    marks?: { combining?: string[]; baseLetters?: string[] };
    toneBearing?: { vowels?: string[]; syllabicNasals?: string[] };
  }[];
  inputEquivalences?: { typed: string; canonical: string }[];
};

/** Every character the profile can put on screen: its letters and marks, alone and combined. */
function charactersOf(p: Profile): Set<string> {
  const chars = new Set<string>();
  const add = (s: string) => {
    for (const form of [s, s.toUpperCase()]) for (const ch of form.normalize('NFC')) chars.add(ch);
  };
  for (const d of p.dimensions) {
    const marks = d.marks?.combining ?? [];
    const bases = [
      ...(d.marks?.baseLetters ?? []),
      ...(d.toneBearing?.vowels ?? []),
      ...(d.toneBearing?.syllabicNasals ?? []),
    ];
    marks.forEach(add);
    for (const b of bases) {
      add(b);
      for (const m of marks) add(b + m);
    }
  }
  for (const e of p.inputEquivalences ?? []) add(e.canonical);
  return chars;
}

const generated = readFileSync(path.join(repoRoot, 'frontend/src/ui/theme.generated.ts'), 'utf8');
const tokens = JSON.parse(readFileSync(path.join(repoRoot, 'docs/design/tokens.json'), 'utf8')) as {
  type: {
    families: Record<string, string>;
    groups: { family: string; styles: { name: string; family?: string; fontWeight: number }[] }[];
  };
};

/** The font files of every target-* style. */
const targetFonts = tokens.type.groups.flatMap((g) =>
  g.styles
    .filter((s) => s.name.startsWith('target-'))
    .map((s) => {
      const stack = tokens.type.families[s.family ?? g.family]!;
      const f = fontRef(stack.split(',')[0]!.trim().replace(/"/g, ''), s.fontWeight);
      return { style: s.name, ...f };
    }),
);

const bundles = path.join(repoRoot, 'content/languages');
const profiles = readdirSync(bundles)
  .filter((d) => !d.startsWith('zz-') && existsSync(path.join(bundles, d, 'profile.json')))
  .map((d) => JSON.parse(readFileSync(path.join(bundles, d, 'profile.json'), 'utf8')) as Profile);

describe('target typefaces', () => {
  it('every target style is in the generated theme', () => {
    expect(targetFonts.length).toBeGreaterThanOrEqual(4);
    for (const f of targetFonts) expect(generated).toContain(f.registeredName);
  });

  it.each(targetFonts.map((f) => [f.style, f] as const))(
    '%s covers every character of every production profile',
    (_style, font) => {
      const cmap = cmapCodePoints(
        path.join(repoRoot, 'frontend/node_modules/@expo-google-fonts', font.pkg, font.file),
      );
      for (const p of profiles) {
        const missing = [...charactersOf(p)].filter((ch) => !cmap.has(ch.codePointAt(0)!));
        expect({ language: p.languageCode, missing }).toEqual({
          language: p.languageCode,
          missing: [],
        });
      }
    },
  );

  // A control for the cmap reader, and the reason target text never uses an interface style:
  // the interface typeface lacks some target-language letters.
  it('the interface typeface does not cover every target character', () => {
    const sans = tokens.type.families.sans!.split(',')[0]!.trim().replace(/"/g, '');
    const font = fontRef(sans, 400);
    const cmap = cmapCodePoints(
      path.join(repoRoot, 'frontend/node_modules/@expo-google-fonts', font.pkg, font.file),
    );
    const all = profiles.flatMap((p) => [...charactersOf(p)]);
    expect(all.some((ch) => !cmap.has(ch.codePointAt(0)!))).toBe(true);
  });

  it('reads the profiles it checks', () => {
    expect(profiles.map((p) => p.languageCode)).toContain('yo');
    expect(charactersOf(profiles.find((p) => p.languageCode === 'yo')!).size).toBeGreaterThan(20);
  });
});
