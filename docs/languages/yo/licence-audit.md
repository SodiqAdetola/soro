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

### Candidate corpora, tools and models (R-19, T179, audited 2026-12-04)

"Not cleared" means `pending` (terms unclear or incomplete) or `excluded` (terms rule Soro out).

| Resource ID          | Kind       | Source                                         | Licence                                          | Commercial use | Share-alike | Attribution | Status                 | Allowed uses | Auditor, date                                    |
| -------------------- | ---------- | ---------------------------------------------- | ------------------------------------------------ | -------------- | ----------- | ----------- | ---------------------- | ------------ | ------------------------------------------------ |
| `yankari`            | corpus     | Hugging Face `acflp/YANKARI`; arXiv 2412.03334 | Apache-2.0 tag, contested by the paper           | unknown        | unknown     | unknown     | pending (not cleared)  | none         | maintainer (research by Claude Code), 2026-12-04 |
| `iroyinspeech-text`  | corpus     | Zenodo record 23138464                         | CC-BY-NC-4.0                                     | no             | no          | yes         | excluded (not cleared) | none         | maintainer (research by Claude Code), 2026-12-04 |
| `iroyinspeech-audio` | corpus     | ELRA-S0492                                     | ELRA END USER (non-commercial) / ELRA VAR (paid) | no             | unknown     | unknown     | excluded (not cleared) | none         | maintainer (research by Claude Code), 2026-12-04 |
| `yotext`             | tool       | github.com/adedejimakinde/yotext               | MIT (code); CC-BY-SA-4.0 (lexicon, per README)   | yes            | unknown     | yes         | pending (not cleared)  | none         | maintainer (research by Claude Code), 2026-12-04 |
| `yoruba-g2p`         | tool       | github.com/OpeyemiOsakuade/yoruba-g2p          | MIT (Epitran dependency not checked)             | yes            | no          | yes         | pending (not cleared)  | none         | maintainer (research by Claude Code), 2026-12-04 |
| `restoration-model`  | model      | to be chosen                                   | unknown                                          | unknown        | unknown     | unknown     | pending (not cleared)  | none         | maintainer (research by Claude Code), 2026-12-04 |
| `wiktionary`         | dictionary | en.wiktionary.org                              | CC-BY-SA-4.0 or GFDL                             | yes            | yes         | yes         | cleared                | lookup       | maintainer (research by Claude Code), 2026-12-04 |
| `fsi-yoruba-basic`   | reference  | ERIC ED010462 (FSI, 1963)                      | unknown (public domain reported, unconfirmed)    | unknown        | unknown     | unknown     | pending (not cleared)  | none         | maintainer (research by Claude Code), 2026-12-04 |
| `yoruba-ye-mi`       | reference  | coerll.utexas.edu/yemi                         | CC-BY-NC-ND (3.0 US or 4.0)                      | no             | no          | yes         | excluded (not cleared) | none         | maintainer (research by Claude Code), 2026-12-04 |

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

### T179 evidence (2026-12-04, official pages only)

- **`yankari`**: the Hugging Face card's metadata tag is `apache-2.0`, but the files are gated
  behind conditions that need a login and could not be read. The paper (arXiv 2412.03334v2, §4.6)
  says that "for other public news and blog content without explicit licenses for redistribution,
  we operated under the principles of fair use for non-commercial research". The arXiv listing's
  CC BY 4.0 is the paper's licence, not the dataset's. Commercial use of the text is therefore
  unclear: not cleared.
- **`iroyinspeech-text`**: the Zenodo record's description says "Licence: CC BY-NC 4.0", while its
  Rights field says CC BY 4.0. The stricter reading is taken. The 2024 LREC-COLING paper's
  "CC-BY-4.0" is superseded. Non-commercial: excluded.
- **`iroyinspeech-audio`**: the ELRA catalogue (ELRA-S0492) lists an ELRA END USER licence for
  non-commercial use (free for academic use) and an ELRA VAR licence for commercial use at about
  €11,200 (members) or €12,000. **Paid**: not adopted (CLAUDE.md budget rule). Excluded.
- **`yotext`**: the repository's LICENSE file is MIT (© 2026 Adedeji Makinde), but its README says
  "The lexicon in `src/yotext/data/` is derived from Yorùbá Wikipedia and available under CC BY-SA
  4.0". The two disagree, and the validator would rely on the lexicon. Not cleared until the author
  confirms; if the README is right, lookup or validation only, never drafting context.
- **`yoruba-g2p`**: LICENSE is MIT (© 2025 Opeyemi Osakuade); the README says "MIT License — free
  for academic and commercial use". It is "Epitran-backed", and Epitran's licence was not checked,
  so it stays not cleared until that dependency is confirmed.
- **`restoration-model`**: none chosen. Audit the model and its training data when one is.
- **`wiktionary`**: Wiktionary:Copyrights says text is dual-licensed under CC BY-SA 4.0 and the
  GFDL, with attribution and share-alike; the Wikimedia Terms of Use allow commercial reuse under
  those licences. Share-alike, so lookup only.
- **`fsi-yoruba-basic`**: ERIC record ED010462 ("Yoruba, Basic Course", Stevick and others, 1963,
  384 pages) names the authoring institution as the Foreign Service Institute, US Department of
  State, but carries no rights statement and has no full text. No official State Department page
  on the status of FSI course materials, and no copy of the course's title page, could be read
  (HathiTrust refused the request). Public-domain claims come only from unofficial mirrors and a
  reseller. **Not cleared, so the course is not used as a drafting source** (T269).
- **`yoruba-ye-mi`**: the COERLL site footer shows a Creative Commons BY-NC-ND licence (the badge
  says 4.0, the link 3.0 US). Non-commercial and no derivatives: nothing is copied or adapted. It
  was used only as a general reference for the usual order of beginner topics.

## Attribution owed

Nothing from these references is copied or shipped, so no attribution is shown in the app today. If
CLDR data or a Keyman layout is ever shipped, include its copyright and permission notice in the
app's open-source notices.
