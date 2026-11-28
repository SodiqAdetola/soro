// Tokenisation (contracts/engine-api.md "Normalisation"; data-model.md
// `LanguageProfile.segmentation`).
//
// The strategy comes from the profile and the engine never assumes spaces:
// - `space`: words are separated by runs of Unicode whitespace;
// - `none`: every base character, with the combining marks that follow it, is a token;
// - `custom`: a generic, data-driven segmenter named by `profile.segmenter` (for now only
//   `separators`, which splits on characters the profile declares).
// Text is normalised to NFC first, and offsets refer to the normalised text.
import type { LanguageProfile } from '@soro/content-schema';
import { normalize } from '../normalize/index.ts';

export type Token = {
  /** Position of the token in the sequence (the "word index" used in feedback). */
  index: number;
  text: string;
  /** UTF-16 offsets into the NFC-normalised text: [start, end). */
  start: number;
  end: number;
};

type Span = { text: string; start: number };

export function tokenize(text: string, profile: LanguageProfile): Token[] {
  const nfc = normalize(text);
  let spans: Span[];
  switch (profile.segmentation) {
    case 'space':
      spans = matchAll(nfc, /\S+/gu);
      break;
    case 'none':
      // A cluster is one non-mark, non-space character and the marks that follow it. Marks with
      // no base (at the start, or after a space) form a cluster of their own.
      spans = matchAll(nfc, /[^\s\p{M}]\p{M}*|\p{M}+/gu);
      break;
    case 'custom':
      spans = splitOnSeparators(nfc, profile.segmenter?.separators ?? []);
      break;
  }
  return spans.map((s, index) => ({
    index,
    text: s.text,
    start: s.start,
    end: s.start + s.text.length,
  }));
}

function matchAll(text: string, re: RegExp): Span[] {
  return Array.from(text.matchAll(re), (m) => ({ text: m[0], start: m.index }));
}

function splitOnSeparators(text: string, separators: readonly string[]): Span[] {
  const isSeparator = new Set(separators);
  const spans: Span[] = [];
  let start = 0;
  const flush = (end: number) => {
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed) spans.push({ text: trimmed, start: start + lead });
  };
  let i = 0;
  for (const ch of text) {
    if (isSeparator.has(ch)) {
      flush(i);
      start = i + ch.length;
    }
    i += ch.length;
  }
  flush(text.length);
  return spans;
}

/** Joins words (for example word-bank tiles) into one answer that `tokenize` splits back into
 * the same words: a space for `space`, nothing for `none`, the first separator for `custom`. */
export function joinWords(words: readonly string[], profile: LanguageProfile): string {
  switch (profile.segmentation) {
    case 'space':
      return words.join(' ');
    case 'none':
      return words.join('');
    case 'custom':
      return words.join(profile.segmenter?.separators[0] ?? ' ');
  }
}
