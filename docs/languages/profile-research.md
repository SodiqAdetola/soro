# Researching and reviewing a language profile

For maintainers preparing the native-speaker review of a language profile
(`content/languages/<code>/profile.json`). It is step 2 of [adding a language](adding-a-language.md),
done research-first: gather the facts from independent sources, compare the profile with them, then
ask the native-speaker reviewer only what the research cannot settle. Yoruba (T159) was the first
language done this way: see [yo/profile-review.md](yo/profile-review.md) for a worked example.

## 1. Research

Gather the facts below from **several independent sources**. Record facts only and copy no text,
because most references can be read but not reproduced.

| Fact the profile needs                                                          | Profile field                             | Where to look first                                                          |
| ------------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| Script and direction                                                            | `script`, `direction`                     | CLDR locale; ISO 15924                                                       |
| Alphabet: letters, digraphs, letters only in loanwords                          | (context for every check)                 | CLDR `exemplarCharacters` (main, auxiliary, index); orthography description  |
| Marks: which ones, what each means, which letters carry them                    | `dimensions[].marks`, `toneBearing`       | CLDR main exemplars (they list the marked letters); orthography description  |
| Unmarked values (for example a mid tone left unwritten)                         | `marks.unmarkedValue`, `unmarkedLabelKey` | Orthography description; a grammar or teaching reference                     |
| Unicode and NFC behaviour of each marked letter                                 | (checks only)                             | The Unicode Character Database, checked locally (see below)                  |
| Word segmentation: spaces, hyphens, elision, clitics                            | `segmentation`, `segmenter`               | Orthography description; CLDR punctuation exemplars                          |
| Common typing variants: unmarked letters, digraphs, older or regional spellings | `inputEquivalences`                       | Keyboard layouts; orthography history; regional standards                    |
| Which marked letters keyboards offer, and how                                   | (decides which equivalences matter)       | Open-source layouts (Keyman); the phone's built-in keyboard on a real device |
| The standard variety and its orthography                                        | `reviewBaseline`                          | Orthography history; language references                                     |
| Screen-reader language tag                                                      | `screenReaderLang`                        | BCP 47 / CLDR locale code                                                    |

Sources that worked for Yoruba, as a starting list:

- **Unicode CLDR**: `common/main/<code>.xml` and `common/collation/<code>.xml` on GitHub
  (Unicode License v3, so facts and data are reusable with attribution).
- **Keyman keyboards** (help.keyman.com and the keymanapp/keyboards repository; licences are per
  keyboard, often MIT).
- **Descriptions of the standard orthography**: the committee reports where available, and
  scholarly summaries of them.
- **General references for cross-checking**: Wikipedia (CC BY-SA, so lookup only, never drafting
  context), university language pages.

Check the Unicode facts directly rather than trusting a description:

```sh
python3 -I -c "import unicodedata as u; s='ẹ́'; print([hex(ord(c)) for c in u.normalize('NFC', s)], [u.combining(c) for c in u.normalize('NFD', s)])"
```

For each marked letter, record its NFC form (one precomposed code point, or a letter plus combining
marks), its NFD form, and whether mark order matters after normalisation (marks with different
combining classes are reordered; marks with the same class keep their typed order).

**Record every source** in `content/languages/<code>/resources.json` with `kind: "reference"`, its
licence terms and what it was used for, and add a row to `docs/languages/<code>/licence-audit.md`.
A source with known, permissive terms may be `cleared` for `lookup`. One with unknown terms stays
`pending` with no uses, and the notes say it was consulted for facts only.

## 2. Compare and label

Compare every profile value with the research and give it one label:

- **confirmed**: the sources agree and the profile matches.
- **corrected**: the sources agree and the profile was wrong. Fix it, bump the profile `version`,
  update the tests that pin the profile, and show the change to the maintainer.
- **uncertain**: the sources disagree, or there is only one thin source.
- **decision**: a product choice, not a fact. Examples: how lenient answer marking is, whether a
  regional or informal spelling (such as "sh" for "ṣ") is accepted.

Product choices already settled in the spec (for example the FR-017 strictness defaults) are
labelled **decision (already made)** with a pointer to where they were decided. Don't ask about
them again.

Check what each change does in the engine before proposing it. For example, a mark the profile does
not declare becomes part of the letter, so a learner who leaves it out gets a spelling error, which
is never accepted.

## 3. Write the review

Write `docs/languages/<code>/profile-review.md` with one row per value: the value, its label and
its sources. For each correction, show the before and after. For each decision, give a
recommendation and the reason for it. List facts that were researched but change no value
separately, as research notes.

## 4. Ask the reviewer

Ask the native-speaker reviewer **only** about the uncertain items and the decisions, **one at a
time**, in plain English with an example in the language. If the reviewer is unsure, record the
item as **to check with a second fluent speaker** instead of guessing. Those items go on the
second-reviewer spot check in `docs/launch/reviewers.md`.

## 5. Apply and record

- Apply the answers to the profile (and its tests), bump `version`, and run the tests.
- Update the review document with each answer and the date.
- Update `docs/launch/reviewers.md` (pending reviews and status log).
- Mark the review task complete in `tasks.md` and commit on the feature branch.
