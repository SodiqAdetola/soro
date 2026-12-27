# Yoruba language bundle: notes for maintainers

The profile was reviewed in T159 (2026-12-04, profile 1.1.0). The full review, with every value,
its sources and the reviewer's answers, is
[docs/languages/yo/profile-review.md](../../../docs/languages/yo/profile-review.md). The sources
and their licences are in `resources.json` and
[docs/languages/yo/licence-audit.md](../../../docs/languages/yo/licence-audit.md).

## Guiding rule

Soro's main goal is speaking and understanding for conversation, not writing. Typed answers are as
lenient as possible: plain letters, `sh` for `ṣ`, the old vertical line below for the dot, missing
or wrong marks, common variants and contractions are all accepted, and the correct form is shown as
a teaching note. Displayed content always uses the standard, fully marked spelling of Standard
Yoruba (Nigerian standard orthography). Where a setting trades writing accuracy against ease,
choose ease.

## Profile notes

- Tone: acute = high, grave = low, unmarked = mid. The macron (U+0304) marks mid only on syllabic
  nasals where needed (`n̄`, `m̄`).
- Underdot: the dot below (U+0323) on `e o s`. The vertical line below (U+0329) is declared as an
  underdot mark only so that typed answers accept it. Content never uses it.
- Contractions: one word, no apostrophe (`nílé`). The apostrophe and full forms are accepted
  answers. The first time a contraction appears, a Tip and the word hint show its parts. See
  [docs/curriculum/authoring.md](../../../docs/curriculum/authoring.md).
- Gliding tones: two vowels (`òó`), never a circumflex or caron.
- Proper names (profile 1.2.0, decided 2026-12-27): the only personal names are the three
  characters, Tola, Kemi and Bisi (`properNames`), each the name of a voice in `tts.json`. A name
  is shown plain, without tone marks or underdots (`Bisi`), and spoken from its fully marked form
  (`Bísí`, `Kẹ́mi`, `Tọ́lá`), which voicing gives text-to-speech as the clip's `speechInput.text`.
  Typed answers accept either form. All other Yoruba stays fully marked. A name is added only with
  a new character. A sentence in which a character introduces themselves (`Orúkọ mi ni Bisi`,
  `Èmi ni Bisi`, `Bisi ni orúkọ mi`: `selfIntroductions` in `tts.json`) is voiced in that
  character's own voice. See [docs/curriculum/authoring.md](../../../docs/curriculum/authoring.md)
  "Proper names".
