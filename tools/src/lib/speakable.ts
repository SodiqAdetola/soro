// The text gate before any synthesis (T300; contracts/language-bundle.md "tts.json"). What a
// provider is asked to speak must be exactly the item's approved, fully marked form: NFC, equal to
// the approved version's text, and with no combining mark the language profile does not list.
// A form with stripped or changed marks is a different word, so it is refused before any call.
// Language-agnostic: the marks come from the profile's dimensions.

export type SpeakableCheck =
  | { ok: true }
  | {
      ok: false;
      code: 'TEXT_NOT_APPROVED_FORM';
      reason: 'empty' | 'notNfc' | 'notApprovedForm' | 'unknownMark';
    };

type ProfileMarks = { dimensions: readonly { marks: { combining: readonly string[] } }[] };

export function checkSpeakableText(req: {
  text: string;
  /** The approved version's text, when the text comes from a course item. */
  approvedText?: string;
  profile?: ProfileMarks;
}): SpeakableCheck {
  const no = (reason: Extract<SpeakableCheck, { ok: false }>['reason']): SpeakableCheck => ({
    ok: false,
    code: 'TEXT_NOT_APPROVED_FORM',
    reason,
  });
  const { text, approvedText, profile } = req;
  if (!text.trim()) return no('empty');
  if (text !== text.normalize('NFC')) return no('notNfc');
  if (approvedText !== undefined) {
    if (approvedText !== approvedText.normalize('NFC')) return no('notNfc');
    if (text !== approvedText) return no('notApprovedForm');
  }
  if (profile) {
    const known = new Set(profile.dimensions.flatMap((d) => d.marks.combining));
    for (const ch of text.normalize('NFD')) {
      if (/\p{M}/u.test(ch) && !known.has(ch)) return no('unknownMark');
    }
  }
  return { ok: true };
}
