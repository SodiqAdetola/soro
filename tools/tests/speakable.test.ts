// T300 (TDD): the text gate before any synthesis. The text must be the approved version's text of
// the item, NFC, with only the combining marks the language profile lists; anything else is
// refused before a provider is called.
import { describe, expect, it } from 'vitest';
import { checkSpeakableText } from '../src/lib/speakable.ts';

const profile = {
  dimensions: [{ marks: { combining: ['́', '̀', '̄'] } }, { marks: { combining: ['̣'] } }],
};
const OKO = 'ọkọ̀'; // NFC: ọ (U+1ECD) k ọ (U+1ECD) U+0300

describe('checkSpeakableText (T300)', () => {
  it('accepts the approved, NFC form with the profile’s marks', () => {
    expect(checkSpeakableText({ text: OKO, approvedText: OKO, profile })).toEqual({ ok: true });
    expect(checkSpeakableText({ text: 'Kí ni orúkọ yín?', profile })).toEqual({ ok: true });
  });

  it.each([
    ['text that is not NFC', OKO.normalize('NFD'), OKO, 'notNfc'],
    ['an approved text that is not NFC', OKO, OKO.normalize('NFD'), 'notNfc'],
    ['a form with its marks stripped', 'oko', OKO, 'notApprovedForm'],
    ['a different tone', 'ọkọ́', OKO, 'notApprovedForm'],
    ['extra whitespace', ` ${OKO}`, OKO, 'notApprovedForm'],
    ['a mark the profile does not list', 'ọkọ̃', 'ọkọ̃', 'unknownMark'],
    ['empty text', '', '', 'empty'],
  ])('refuses %s', (_n, text, approvedText, reason) => {
    expect(checkSpeakableText({ text, approvedText, profile })).toEqual({
      ok: false,
      code: 'TEXT_NOT_APPROVED_FORM',
      reason,
    });
  });

  it('without a profile, checks NFC and the approved form only', () => {
    expect(checkSpeakableText({ text: 'ọkọ̃', approvedText: 'ọkọ̃' })).toEqual({
      ok: true,
    });
  });
});
