// T165 (extends T028): no source package contains a language-code literal (constitution
// Principle I; FR-050, FR-065). Code receives a language code and loads that language's bundle;
// it never names one. Covers engine/src, content-schema/src, tools/src (with the review console's
// bridge, tools/src/console-server), ai/src, frontend/src, backend/supabase/functions, and the
// review console's console/app and console/src (spec 002 T014). Generated files (`*.generated.*`)
// and bundle data (JSON) are excluded. UI locales are data too (`frontend/locales/locales.json`).
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './helpers/bundle.ts';
import { findLanguageLiterals } from './helpers/language-literals.ts';

export const LINTED_DIRS = [
  'engine/src',
  'content-schema/src',
  'tools/src',
  'ai/src',
  'frontend/src',
  'backend/supabase/functions',
  // The review console (spec 002 T014); its bridge is under tools/src.
  'console/app',
  'console/src',
];

const SKIPPED_DIRS = new Set(['node_modules', 'dist']);

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? SKIPPED_DIRS.has(e.name)
        ? []
        : sourceFiles(path.join(dir, e.name))
      : /\.[cm]?[jt]sx?$/.test(e.name) && !/\.generated\./.test(e.name)
        ? [path.join(dir, e.name)]
        : [],
  );

describe('the language-literal detector', () => {
  it('catches the forbidden patterns', () => {
    expect(findLanguageLiterals(`if (p.languageCode === 'yo') {}`)).toEqual(['yo', "'yo'"]);
    expect(findLanguageLiterals(`const x = "yo";`)).toEqual(['yo']);
    expect(findLanguageLiterals('const t = `yo-NG`;')).toEqual(['yo-NG']);
    expect(findLanguageLiterals(`const s = 'zz-synthetic';`)).toEqual(['zz-synthetic']);
    expect(findLanguageLiterals(`x(lang != "yor")`)).toEqual(['yor']);
    expect(findLanguageLiterals(`if (profile.targetLanguage == 'en-GB') {}`)).toEqual([
      'en-GB',
      "'en-GB'",
    ]);
    // A speech route keyed by a literal, as `ai/config/routing.json`'s reader once was.
    expect(findLanguageLiterals(`routing.speech['yo']`)).toEqual(['yo']);
    expect(findLanguageLiterals(`const REFERENCE_LOCALE = 'en';`)).toEqual(['en']);
  });

  it('ignores comments and ordinary strings', () => {
    expect(
      findLanguageLiterals(
        `// e.g. 'yo'\n/* "yo-NG" */\nconst a = 'space', b = 'NFC', c = 'rtl', d = 'row';`,
      ),
    ).toEqual([]);
  });
});

describe.each(LINTED_DIRS)('%s has no language-code literals (Principle I)', (dir) => {
  it('contains none', () => {
    const root = path.join(repoRoot, dir);
    const files = sourceFiles(root);
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.flatMap((f) =>
      findLanguageLiterals(readFileSync(f, 'utf8')).map(
        (lit) => `${path.relative(repoRoot, f)}: ${lit}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
