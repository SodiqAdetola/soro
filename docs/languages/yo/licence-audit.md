# Licence audit: yo (R-19)

The evidence behind `content/languages/yo/resources.json` (contracts/language-bundle.md
"resources.json"; spec FR-068), written from `docs/languages/licence-audit-template.md`. Not legal
advice.

Every resource stays `pending` with no `allowedUses` until its row here is complete. The schema
enforces the rules below, so a resource with unknown terms can never be `cleared`.

## Rules (FR-068)

- Not `cleared` means no `allowedUses` at all.
- `unknown` licence terms block `cleared`.
- Non-commercial (`commercialUse: no`) or share-alike (`shareAlike: yes`) resources are never used
  for `draftingContext`, so they never help generate content. Lookup-only use is allowed only where
  the terms permit it.
- A model's audit covers its training data as well as the model itself.

## Resources

### References used for the profile review (T159, 2026-12-04)

These were consulted for facts only. No text from any of them is copied into Soro.

| Resource ID                  | Kind      | Source                                                   | Licence                         | Commercial use | Share-alike | Attribution | Status   | Allowed uses | Auditor, date                                    |
| ---------------------------- | --------- | -------------------------------------------------------- | ------------------------------- | -------------- | ----------- | ----------- | -------- | ------------ | ------------------------------------------------ |
| `cldr-yo`                    | reference | CLDR `common/main/yo.xml`, `common/collation/yo.xml`     | Unicode-3.0                     | yes            | no          | yes         | cleared  | lookup       | maintainer (research by Claude Code), 2026-12-04 |
| `unicode-ucd`                | reference | Unicode Character Database (local `unicodedata`, 13.0.0) | Unicode-3.0                     | yes            | no          | yes         | cleared  | lookup       | maintainer (research by Claude Code), 2026-12-04 |
| `unicode-faq-combining`      | reference | unicode.org FAQ, Characters and Combining Marks          | Unicode Terms of Use            | no             | no          | yes         | excluded | none         | maintainer (research by Claude Code), 2026-12-04 |
| `keyman-sil-yoruba-dot`      | reference | Keyman Yorùbá with Dot (SIL Global)                      | MIT                             | yes            | no          | yes         | cleared  | lookup       | maintainer (research by Claude Code), 2026-12-04 |
| `keyman-sil-yoruba8`         | reference | Keyman Yorùbá 8 and Yorùbá Ìrọ̀rùn help pages             | unknown                         | unknown        | unknown     | unknown     | pending  | none         | maintainer (research by Claude Code), 2026-12-04 |
| `wikipedia-en-yoruba`        | reference | Wikipedia, "Yoruba alphabet" and "Yoruba language"       | CC-BY-SA-4.0                    | yes            | yes         | yes         | cleared  | lookup       | maintainer (research by Claude Code), 2026-12-04 |
| `uga-yoruba`                 | reference | University of Georgia Yoruba tones and phonology pages   | unknown (copyright notice only) | unknown        | unknown     | unknown     | pending  | none         | maintainer (research by Claude Code), 2026-12-04 |
| `yoruba-orthography-history` | reference | Linguistik Online; Indiana University; Oladiipo (2017)   | unknown                         | unknown        | unknown     | unknown     | pending  | none         | maintainer (research by Claude Code), 2026-12-04 |
| `app-store-yoruba-keyboards` | reference | App Store listings of third-party Yoruba keyboards       | unknown                         | unknown        | unknown     | unknown     | pending  | none         | maintainer (research by Claude Code), 2026-12-04 |

### Candidate corpora, tools and models (R-19, not yet audited)

| Resource ID          | Kind       | Source                      | Licence                              | Commercial use | Share-alike | Attribution | Status  | Allowed uses | Auditor, date |
| -------------------- | ---------- | --------------------------- | ------------------------------------ | -------------- | ----------- | ----------- | ------- | ------------ | ------------- |
| `yankari`            | corpus     | to be confirmed             | unknown                              | unknown        | unknown     | unknown     | pending | none         | —             |
| `iroyinspeech-text`  | corpus     | to be confirmed             | CC-BY-NC-4.0 (reported, unconfirmed) | unknown        | unknown     | unknown     | pending | none         | —             |
| `iroyinspeech-audio` | corpus     | ELRA                        | ELRA licence (reported, unconfirmed) | unknown        | unknown     | unknown     | pending | none         | —             |
| `yotext`             | tool       | to be confirmed             | unknown                              | unknown        | unknown     | unknown     | pending | none         | —             |
| `yoruba-g2p`         | tool       | to be confirmed             | MIT (reported, unconfirmed)          | unknown        | unknown     | unknown     | pending | none         | —             |
| `restoration-model`  | model      | to be chosen                | unknown                              | unknown        | unknown     | unknown     | pending | none         | —             |
| `wiktionary`         | dictionary | https://www.wiktionary.org/ | CC-BY-SA (reported, unconfirmed)     | unknown        | unknown     | unknown     | pending | none         | —             |

## Evidence

- **`cldr-yo`, `unicode-ucd`**: CLDR's `common/LICENSE` is the Unicode License v3 (SPDX
  `Unicode-3.0`), and `yo.xml` carries the same SPDX identifier. It grants use, copying,
  modification, publishing, distribution and sale free of charge. It has no share-alike term. The
  copyright and permission notice must go with copies of the data files, or in associated
  documentation. <https://github.com/unicode-org/cldr/blob/main/LICENSE>,
  <https://www.unicode.org/copyright.html> (section 3.3: data files are under the Unicode License v3).
- **`unicode-faq-combining`**: the unicode.org terms of use (section 3.2) bar including Unicode
  products in a product or publication without written permission, except where more broadly
  licensed. Section 3.4 allows copies for personal or internal use only.
  <https://www.unicode.org/copyright.html>. Only facts were taken.
- **`keyman-sil-yoruba-dot`**: the keyboard's `LICENSE.md` is the MIT licence, copyright SIL Global.
  The copyright and permission notice must be included with copies.
  <https://github.com/keymanapp/keyboards/blob/master/release/sil/sil_yoruba_dot/LICENSE.md>
- **`keyman-sil-yoruba8`**: the help page shows only "Keyboard © 2012 Tavultesoft Pty Ltd". No
  licence file was found for it, and the repository-wide `LICENSE.md` path returned 404.
- **`wikipedia-en-yoruba`**: the page footers state CC BY-SA 4.0. Share-alike, so lookup only.
- **`uga-yoruba`**: the footer reads "© African Studies Institute, University of Georgia". No open
  licence is stated.
- **`yoruba-orthography-history`**, **`app-store-yoruba-keyboards`**: read through search summaries
  only. No licence checked.

## Attribution owed

Nothing from these references is copied or shipped, so no attribution is shown in the app today. If
CLDR data or a Keyman layout is ever shipped, include its copyright and permission notice in the
app's open-source notices.
