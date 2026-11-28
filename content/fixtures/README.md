# Dev and test fixtures (never shipped)

These courses exist only for development, automated tests and end-to-end flows (tasks T036,
T037). **They are never released to learners.**

- `yo-from-en-dev/`: a Yoruba-profile course (target `yo`, base `en`).
- `zz-synthetic-dev/`: the same course built on the synthetic test language
  (`content/profiles/zz-synthetic.json`), used by the engine and e2e synthetic tests.

Each has one unit (stage `recognition`) with two lessons of 12 exercises, which together cover
every reading/writing exercise type (FR-006): `wordBankBuild`, `typeTranslation` (both
directions), `typeMissingWord`, `selectMissingWord`, `chooseTranslation`, `matchPicture` and
`matchPairs`.

## Rules

- **No real course content.** Target-language strings are made-up pseudo-words. The Yoruba
  fixture deliberately uses letters that Yoruba does not use (z, v, q, x, c), so the words are
  obviously not Yoruba, while still exercising tone marks, underdots and a syllabic nasal. Base-
  language strings are labels such as "test word A". Real launch content lives only in the
  private content repository (T157).
- Every item is `approved` by the fixture reviewer `fixture-reviewer`, with author
  `fixture-author`. Neither is a real person.
- **The pack builder refuses fixtures for production**: `soro pack build --env prod` rejects any
  course under `content/fixtures/`, and any item approved by `fixture-reviewer` (T033).
- Strings are stored with `\u` escapes, so an editor cannot silently change their
  normalisation.
- `pack-versions.json` is written by `soro pack build` and records each pack's version and content
  hash, so unchanged content keeps its pack version.

## Provisional shapes

Some exercise shapes are not fixed by data-model.md yet, and are settled when the exercise
components are built (T060):

- **Missing word**: the prompt item holds the sentence with `___` where the word goes.
- **Match pairs**: `promptItemIds[i]` pairs with `accepted[i]`; `optionItemIds` holds the same
  target items shuffled.
- **Match picture**: the options are image items, and the accepted answer is the matching image
  item (its `text` is a caption for screen readers).
