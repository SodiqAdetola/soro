// The language-code literal detector (T028, extended by T165; constitution Principle I). Shared
// by the repository-wide lint and by tests that check a single file has none.

/** Short lowercase words our code uses as string literals for other purposes (zod, React Native
 * style values, URL parts). A few happen to be ISO 639 codes too (`no`, `new`, `id`); they are
 * allowed only because every use is a non-language value. Never add a word here because a
 * language-specific rule needs it: move that rule into the language's bundle instead. */
export const ALLOWED_SHORT_WORDS = new Set([
  'ltr',
  'rtl',
  'ok',
  'zod',
  'id',
  'ui',
  'bg',
  'dev',
  'hex',
  'row',
  'ctx',
  'mic',
  'db',
  'ios',
  'url',
  'low',
  'tab',
  'hlc',
  'top',
  'raw',
  'app',
  'web',
  'new',
  'no',
  'git',
  'set',
  'add',
  'log',
  'run',
  'cmd',
  'to',
  'yes',
  // The ai/ package and its periods and task kinds (T125).
  'ai',
  'day',
  'tts',
  // The core validator check for Unicode NFC (T177), recorded as checkId 'nfc'.
  'nfc',
  // The design system's Tip icon name (docs/design/README.md "Icon"), used by the lesson runner
  // since it moved into frontend/src (spec 002 T004).
  'tip',
  // The HTML element for a keyboard hint (docs/design/README.md "Keyboard hint"; spec 002 T034).
  'kbd',
  // The ARIA role of the console's waveform (spec 002 T054).
  'img',
]);

const stripComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');

/** Returns every language-code-like string literal in `code`. */
export function findLanguageLiterals(code: string): string[] {
  const found: string[] = [];
  const body = stripComments(code);
  for (const m of body.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    const s = m[2]!;
    const bcp47WithSubtag = /^[a-z]{2,3}(?:-(?:[A-Z]{2}|\d{3}|[A-Z][a-z]{3}))+$/.test(s);
    const short = /^[a-z]{2,3}$/.test(s) && !ALLOWED_SHORT_WORDS.has(s);
    const synthetic = /^zz(?:-|$)/.test(s);
    if (bcp47WithSubtag || short || synthetic) found.push(s);
  }
  for (const m of body.matchAll(
    /\b(?:languageCode|screenReaderLang|targetLanguage|baseLanguage)\s*[!=]==?\s*(['"`][^'"`]*['"`])/g,
  )) {
    found.push(m[1]!);
  }
  return found;
}
