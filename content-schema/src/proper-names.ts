// Proper names (decided 2026-12-27): the language's characters, each a name shown to learners in a
// plain display form and spoken from a fully marked form. The display form is what content,
// tiles and answers carry; the spoken form is given to text-to-speech only (the clip's
// `speechInput.text`), so the name is still pronounced correctly. A typed answer may use either.
// Language-agnostic: the names and their marks are profile data.
import type { LanguageProfile } from './profile.ts';

export type ProperName = { display: string; spoken: string; voiceKey?: string | undefined };

export const properNamesOf = (p: Pick<LanguageProfile, 'properNames'> | undefined): ProperName[] =>
  p?.properNames ?? [];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `word` as a whole word (no letter or mark on either side), ignoring case, every match. */
export const wholeWord = (word: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{M}])${escape(word.normalize('NFC'))}(?![\\p{L}\\p{M}])`,
    ['g', 'i', 'u'].join(''),
  );

function replaceNames(text: string, names: readonly ProperName[], from: 'display' | 'spoken') {
  let out = text.normalize('NFC');
  for (const n of names) {
    const to = from === 'display' ? n.spoken : n.display;
    if (n[from] === to) continue;
    out = out.replace(wholeWord(n[from]), to.normalize('NFC'));
  }
  return out;
}

/** The text with each name's display form replaced by its marked spoken form (for TTS). */
export const spokenForm = (text: string, names: readonly ProperName[]) =>
  replaceNames(text, names, 'display');

/** The text with each name's spoken form replaced by its plain display form. */
export const displayForm = (text: string, names: readonly ProperName[]) =>
  replaceNames(text, names, 'spoken');

/** Whether a word (as segmented) is one of the names, in either form. */
export function isProperNameWord(word: string, names: readonly ProperName[]): boolean {
  const w = word.normalize('NFC').toLowerCase();
  return names.some(
    (n) =>
      n.display.normalize('NFC').toLowerCase() === w ||
      n.spoken.normalize('NFC').toLowerCase() === w,
  );
}
