// @hermes-skip: reads engine/src with node:fs; the check is static, so Node alone is enough.
// T028: fails if any file under engine/src/ contains a language-code literal (constitution
// Principle I; spec FR-050: "the learning loop MUST NOT contain any rule that names or assumes
// Yoruba").
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');

/** Short lowercase words the engine legitimately uses as string literals. Keep this list short;
 * anything added here must not be a language code. */
const ALLOWED_SHORT_WORDS = new Set(['ltr', 'rtl', 'ok']);

const stripComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');

/** Returns every language-code-like string literal in `code`. */
export function findLanguageLiterals(code: string): string[] {
  const found: string[] = [];
  const body = stripComments(code);
  for (const m of body.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    const s = m[2]!;
    const bcp47WithSubtag = /^[a-z]{2,3}(?:-(?:[A-Z]{2}|\d{3}|[A-Z][a-z]{3}))+$/.test(s);
    const twoLetter = /^[a-z]{2}$/.test(s) && !ALLOWED_SHORT_WORDS.has(s);
    const threeLetter = /^[a-z]{3}$/.test(s) && !ALLOWED_SHORT_WORDS.has(s);
    const synthetic = /^zz(?:-|$)/.test(s);
    if (bcp47WithSubtag || twoLetter || threeLetter || synthetic) found.push(s);
  }
  for (const m of body.matchAll(
    /\b(?:languageCode|screenReaderLang|targetLanguage|baseLanguage)\s*[!=]==?\s*(['"`][^'"`]*['"`])/g,
  )) {
    found.push(m[1]!);
  }
  return found;
}

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sourceFiles(path.join(dir, e.name))
      : /\.[cm]?[jt]sx?$/.test(e.name)
        ? [path.join(dir, e.name)]
        : [],
  );

describe('engine/src has no language-code literals (Principle I)', () => {
  it('detector catches the forbidden patterns', () => {
    expect(findLanguageLiterals(`if (p.languageCode === 'yo') {}`)).toEqual(['yo', "'yo'"]);
    expect(findLanguageLiterals(`const x = "yo";`)).toEqual(['yo']);
    expect(findLanguageLiterals('const t = `yo-NG`;')).toEqual(['yo-NG']);
    expect(findLanguageLiterals(`const s = 'zz-synthetic';`)).toEqual(['zz-synthetic']);
    expect(findLanguageLiterals(`x(lang != "yor")`)).toEqual(['yor']);
    expect(findLanguageLiterals(`if (profile.targetLanguage == 'en-GB') {}`)).toEqual([
      'en-GB',
      "'en-GB'",
    ]);
  });

  it('detector ignores comments and ordinary strings', () => {
    expect(
      findLanguageLiterals(`// e.g. 'yo'\n/* "yo-NG" */\nconst a = 'space', b = 'NFC', c = 'rtl';`),
    ).toEqual([]);
  });

  it('engine/src contains none', () => {
    const files = sourceFiles(srcDir);
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.flatMap((f) =>
      findLanguageLiterals(readFileSync(f, 'utf8')).map(
        (lit) => `${path.relative(srcDir, f)}: ${lit}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
