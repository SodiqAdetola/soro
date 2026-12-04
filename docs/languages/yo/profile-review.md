# Yoruba profile review (T159)

The native-speaker review of `content/languages/yo/profile.json`, done research-first as described
in [profile-research.md](../profile-research.md). Reviewer: `rev-yo-01` (the project owner).
Research and answers: 2026-12-04. **Status: complete.** Profile 1.0.0 → 1.1.0.

**Guiding rule (the maintainer, 2026-12-04).** Soro's main goal is speaking and understanding for
conversation, not writing. Typed answers are as lenient as possible: plain letters, `sh`, missing or
wrong marks, common variants and contractions are all accepted. Displayed content always uses the
standard, fully marked spelling, so learners see it correctly. Where any remaining setting trades
writing accuracy against ease, choose ease. Constitution v3.0.0 Principle III now states this.

Labels: **confirmed** (sources agree, profile matches), **corrected** (sources agree, profile was
wrong and is now fixed), **uncertain** (sources disagree or are thin), **decision** (a product
choice). Source IDs are entries in `content/languages/yo/resources.json`, audited in
[licence-audit.md](licence-audit.md).

## Summary

| #   | Value                                                        | Label                            | Sources                                                                             |
| --- | ------------------------------------------------------------ | -------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | `script`: `Latn`                                             | confirmed                        | `cldr-yo`, `wikipedia-en-yoruba`                                                    |
| 2   | `direction`: `ltr`                                           | confirmed                        | `cldr-yo`                                                                           |
| 3   | `segmentation`: `space`                                      | confirmed                        | `wikipedia-en-yoruba`, `cldr-yo` (punctuation exemplars)                            |
| 4   | Tone marks: acute U+0301 = high, grave U+0300 = low          | confirmed                        | `cldr-yo`, `wikipedia-en-yoruba`, `uga-yoruba`, `keyman-sil-yoruba-dot`             |
| 5   | Unmarked syllable = mid tone                                 | confirmed                        | `wikipedia-en-yoruba`, `uga-yoruba`                                                 |
| 6   | Macron U+0304 = mid tone on syllabic nasals (n̄, m̄)           | **corrected**                    | `cldr-yo`, `wikipedia-en-yoruba`, `keyman-sil-yoruba-dot`                           |
| 7   | Tone value names for screen readers                          | confirmed (+ mid for the macron) | follows from 4–6                                                                    |
| 8   | Tone-bearing vowels `a e ẹ i o ọ u`                          | confirmed                        | `cldr-yo`, `wikipedia-en-yoruba`                                                    |
| 9   | Syllabic nasals `n m`                                        | confirmed                        | `cldr-yo`, `wikipedia-en-yoruba`, `uga-yoruba`, `keyman-sil-yoruba-dot`             |
| 10  | Underdot U+0323 on `e o s` (ẹ ọ ṣ)                           | confirmed                        | `cldr-yo` (exemplars and collation), `wikipedia-en-yoruba`, `keyman-sil-yoruba-dot` |
| 11  | Unicode and NFC behaviour of stacked marks                   | confirmed                        | `unicode-ucd`, `unicode-faq-combining`                                              |
| 12  | Input equivalences o→ọ, e→ẹ, s→ṣ                             | confirmed                        | `keyman-sil-yoruba-dot`, `app-store-yoruba-keyboards`                               |
| 13  | "sh" typed for "ṣ"                                           | decision: accepted               | `wikipedia-en-yoruba`, `keyman-sil-yoruba-dot`                                      |
| 14  | Vertical line below (e̩ o̩ s̩) typed for the dot                | decision: accepted               | `keyman-sil-yoruba8`, `wikipedia-en-yoruba`                                         |
| 15  | Contour tone marks (circumflex â, caron ǎ)                   | decision: never used             | `wikipedia-en-yoruba`, `keyman-sil-yoruba-dot`, `cldr-yo`                           |
| 16  | Elision and the apostrophe (ní ilé, nílé, ń'lé)              | uncertain: one word, answered    | `wikipedia-en-yoruba`                                                               |
| 17  | How lenient typed-answer marking is                          | decision: changed (ignore)       | spec FR-017, constitution v3.0.0                                                    |
| 18  | `speech.stripDimensions`: `tone`                             | decision (already made)          | spec FR-022                                                                         |
| 19  | `speech.maxWordEditRatio` 0.34, `defaultAcceptThreshold` 0.6 | decision (already made)          | research A11; calibrated in R-05                                                    |
| 20  | `reviewBaseline`: "Standard Yoruba"                          | decision: wording made explicit  | `yoruba-orthography-history`, `wikipedia-en-yoruba`                                 |
| 21  | `screenReaderLang`: `yo`                                     | confirmed                        | `cldr-yo`                                                                           |

## Details

### 1–3. Script, direction, segmentation (confirmed)

Yoruba is written in the Latin script, left to right, with words separated by spaces. CLDR's
punctuation exemplars include the apostrophe and hyphens, which the engine's `space` segmentation
keeps inside a word. Elision is item 16.

### 4–5. Tone marks (confirmed)

High tone is the acute accent, low is the grave, and mid is normally left unmarked. Every source
agrees. CLDR's main exemplar set lists exactly the acute and grave forms on the seven vowels and on
`m` and `n`.

### 6. The macron for mid tone on syllabic nasals (corrected)

**The profile was wrong.** CLDR's main exemplars include `m̄` and `n̄`, Wikipedia gives `n̄` as the
macron's use (mid tone marked where needed to avoid ambiguity), and the Keyman Yorùbá with Dot
keyboard offers the macron on `m` and `n` (its example is M̄). The profile declared only the acute
and the grave.

What that meant in the engine: an undeclared mark becomes part of the letter. A learner who typed
`n` where an item has `n̄` would have got a **spelling** error, which is never accepted, instead of a
missing tone, which lenient marking accepts.

Change (profile 1.0.0 → 1.1.0):

```diff
-        "combining": ["́", "̀"],
+        "combining": ["́", "̀", "̄"],
         "unmarkedValue": "mid",
         "valueLabelKeys": {
           "́": "dimensionValue.tone.high",
-          "̀": "dimensionValue.tone.low"
+          "̀": "dimensionValue.tone.low",
+          "̄": "dimensionValue.tone.mid"
         },
```

Now `n` for `n̄` is a missing mid tone: accepted when tone is lenient, an error when strict, and a
screen reader says "mid tone". A test pins this (`engine/tests/unit/validate-yo.test.ts`).

### 7. Value names (confirmed)

Acute = "high tone", grave = "low tone", unmarked = "mid tone", and now macron = "mid tone"
(existing locale key `dimensionValue.tone.mid`).

### 8–9. Tone-bearing letters (confirmed)

The seven oral vowels `a e ẹ i o ọ u` and the syllabic nasals `n` and `m` carry tone. The nasal is
written `m` before `b` (UGA). That is a spelling fact for content, not a profile value. Nasal vowels
are written as a vowel plus `n` (`an ẹn in ọn un`), which the profile handles as ordinary letters.

### 10. Underdot (confirmed)

The dot below (U+0323) on `e`, `o` and `s` makes `ẹ ọ ṣ`. CLDR sorts them as separate letters after
`e`, `o` and `s`, and `gb` after `g`. `gb` is one letter of the 25-letter alphabet but two
characters, so no profile value is needed for it. Capitals `Ẹ Ọ Ṣ` exist as single code points, and
case is ignored when marking answers (FR-020). `c q v x z` are not Yoruba letters (CLDR auxiliary
set).

### 11. Unicode and NFC (confirmed)

Checked against the Unicode Character Database:

| Letter | NFC                             | NFD                    |
| ------ | ------------------------------- | ---------------------- |
| ẹ ọ ṣ  | U+1EB9, U+1ECD, U+1E63          | e/o/s + U+0323         |
| ẹ́      | U+1EB9 U+0301 (two code points) | e + U+0323 + U+0301    |
| ọ̀      | U+1ECD U+0300                   | o + U+0323 + U+0300    |
| ń ǹ ḿ  | U+0144, U+01F9, U+1E3F          | n/m + acute or grave   |
| m̀ n̄ m̄  | no single code point            | m/n + U+0300 or U+0304 |

There is no single code point for a dotted vowel with a tone mark, and Unicode will not add one.
The dot below (combining class 220) always sorts before tone marks (230) in normalised text, so
`e + acute + dot` and `e + dot + acute` normalise to the same string. The engine normalises to NFC
before comparing, so either typing order is accepted.

### 12. Input equivalences o→ọ, e→ẹ, s→ṣ (confirmed)

Ordinary keyboards lack `ẹ ọ ṣ`: Keyman needs dedicated keys for them, and keyboard-app listings
state that Apple's built-in keyboards don't offer them (a vendor claim, so thin). The equivalences
let lenient marking accept the plain letter as a missing underdot.

### 13. "sh" for "ṣ" (decision)

Facts: the Benin standard writes `sh` where Nigeria writes `ṣ`. `sh` is how English speakers spell
the sound, and no Keyman layout offers `sh` as a shortcut. Within a Yoruba word an `s` is never
followed by `h`, so accepting `sh` cannot hide a real spelling error.

**Recommendation: accept `sh` for `ṣ` when underdot marking is lenient**, reported as a missing
underdot, with the correct form shown. Learners from English will type it, and the correct form is
always shown. It would be one new entry: `{ "typed": "sh", "canonical": "ṣ", "dimension":
"underdot" }`.

**Answer: accept.** Added as an input equivalence. `shé` for `ṣé` is accepted with an underdot note.
Known limit: speech matching folds `ṣ` to `s` (the first equivalence), so a recogniser that writes
`she` would not match. Speech is off for Yoruba until R-05, and T119 now requires the fix: speech
matching must accept `sh` as `ṣ`.

### 14. Vertical line below (e̩ o̩ s̩) for the dot (decision)

Facts: older Yoruba printing used a short vertical line under the letter (U+0329) instead of a dot.
Keyman's Yorùbá 8 keyboard can still produce it, and its "Yorùbá with Bar" keyboard is deprecated.

Engine facts: U+0329 is not declared, so it is graded as a spelling difference. An equivalence
could accept it only on letters without a tone mark, because equivalences match a letter exactly,
tone included. Accepting it fully would need an engine change.

**Recommendation: don't accept it; leave the profile as it is.** It is rare in modern typing, an
answer would be marked wrong, and the correct form is shown. Revisit if reviewers see learners
typing it.

**Answer: accept.** Once typed answers ignore mark differences (item 17), there was a simple way to
do it: U+0329 is declared as a second underdot mark (screen-reader name "line below"). `o̩mo̩` for
`ọmọ` is accepted in typed answers as an underdot difference, with or without tone marks, and no
engine change was needed. It stays wrong where marks are shown, and it is never used in content.

### 15. Contour tone marks (decision)

Facts: a circumflex (falling) or caron (rising) on one vowel is sometimes used, mainly in
dictionaries and linguistic writing (Wikipedia). Keyman offers both. CLDR's exemplars, which list
the letters of everyday writing, include neither.

**Recommendation: don't declare them, and don't use them in content.** Write contour tones as two
vowels instead (for example `òó`). Nothing checks this automatically yet, so reviewers enforce it
when approving items.

**Answer: never use them; write two vowels.** Recorded as an authoring rule.

### 16. Elision and the apostrophe (uncertain)

Facts: when two words run together, one vowel is dropped. Wikipedia shows an optional apostrophe
(`ń'lé` from `ní ilé`) and also forms written as one word with no apostrophe (`sọ́dọ̀` from
`sí ọ̀dọ̀`). Other descriptions say contractions are usually written as one word. The sources
disagree on whether the apostrophe is standard.

No profile value changes either way: each content item lists its accepted forms (FR-019). The
question is the content rule. **Recommendation:** write the contracted form the way standard
published Yoruba does, and add the full, uncontracted form as an accepted alternative wherever the
contraction is optional.

**Answer: one word, no apostrophe.** Content writes the standard contracted form as one word, with
its tones (`nílé` for `ní ilé`). The apostrophe form (`ń'lé`) and the full form (`ní ilé`) are also
accepted answers. When a contraction is first introduced, its unit's Tip explains the breakdown
(`nílé` = `ní` "at" + `ilé` "home", and why the vowel drops), and the word hint for a contracted form
shows its parts (`ní + ilé`: at home). Recorded in `docs/curriculum/authoring.md` for the syllabus
(T269) and in `content/languages/yo/README.md`.

### 17–19. Decisions made before this review

- **Changed by this review.** Before: typed answers defaulted to lenient (a missing mark accepted, a
  wrong mark an error), and authors could make a typed exercise strict. **Answer (2026-12-04):**
  learners are never expected to type marks. Typed exercises always resolve to `ignore`, so every
  mark difference is accepted and the correct form is shown as a teaching note, never as a
  mistake. Authors cannot override this: the schema refuses `strictness` on typed exercises.
  Strictness stays configurable where the marks are shown (tiles, choices, matching). This needed
  a constitution amendment (v3.0.0, Principle III). The dev fixture `l2.e04` lost its strict tone.
  The feedback panel still shows an accepted answer with an alert icon and "Correct, but check the
  marks". Changing it to a teaching note is follow-up task T293.
- Speech never scores tone (FR-022), so `tone` is stripped before speech matching.
- The speech thresholds are calibrated by R-05. Speech is off for Yoruba until then
  (`speech.json` `source: none`).

### 20. Review baseline (confirmed; wording is a decision)

Facts: Standard Yoruba is written in the standard orthography of Nigeria, set by Western State
committees from 1966 and revised by a federal committee in 1974. The sources give different dates
for "the" standard, so the date is a research note, not a profile value. The Benin standard
differs in letters (`ɛ ɔ sh kp`).

**Recommendation:** make the wording specific, `"Standard Yoruba (Nigerian standard orthography)"`,
so reviewers and validators know that Benin spellings are not the baseline.

**Answer: name it explicitly**, so all displayed content is consistent. `reviewBaseline` is now
`"Standard Yoruba (Nigerian standard orthography)"`. Learners' `sh` is still accepted (item 13).

### 21. Screen-reader language (confirmed)

`yo` is the BCP 47 and CLDR locale code for Yoruba.

## Research notes (no profile value)

- The standard orthography is dated variously as 1965–66 (Bamgbọ̀ṣé's proposals and the 1966
  committee) and 1974 (the federal Joint Consultative Committee). Read through summaries only.
- Whether the iPhone's built-in keyboards offer `ẹ ọ ṣ` rests on vendor listings. The maintainer
  can confirm it on the test iPhone 15 (Settings → General → Keyboard → Keyboards).
- Sources differ on `j` ([d͡ʒ] or [ɟ]) and on where the nasal is written `m`. Neither affects the
  profile.

- Benin letters typed by a learner (`ɛ` for `ẹ`, `ɔ` for `ọ`) are still spelling differences. An
  equivalence would match only untoned letters (equivalences match tone marks exactly), so they
  were left out. Revisit with an engine change if learners type them.

## Reviewer answers

All answered by `rev-yo-01` on 2026-12-04. None was left as "to check with a second fluent
speaker". The optional second-reviewer spot check of the profile (`docs/launch/reviewers.md`)
still applies.

| #   | Question                | Answer                                                                                   |
| --- | ----------------------- | ---------------------------------------------------------------------------------------- |
| 13  | "sh" for "ṣ"            | Accept                                                                                   |
| 14  | Line below for the dot  | Accept (declared as an underdot mark)                                                    |
| 15  | Circumflex and caron    | Never; write two vowels                                                                  |
| 16  | Elision                 | One word, no apostrophe; apostrophe and full forms accepted; Tip and hint show the parts |
| 17  | Typed-answer strictness | Always `ignore`, no author overrides (constitution v3.0.0)                               |
| 20  | Baseline wording        | "Standard Yoruba (Nigerian standard orthography)"                                        |
