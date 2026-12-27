# Dev and test fixtures (never shipped)

These courses exist only for development, automated tests and end-to-end flows (tasks T036,
T037). **They are never released to learners.**

- `yo-from-en-dev/`: a Yoruba-profile course (target `yo`, base `en`).
- `zz-synthetic-dev/`: the same course built on the synthetic test language
  (`content/languages/zz-synthetic/profile.json`), used by the engine and e2e synthetic tests.

Each has two `A1` sections (T271). Section `a1` has two units: `u1` (stage `recognition`) has
three lessons and its review node `r1`; `u2` (stage `mixed`, T294) has one lesson, `l4`, described
under "Planned recycling" below, and its review node `r2`. Section `a1b` has one unit, `u3`, with
lesson `l5` and review node `r3`. Each section ends with a section review node (`sr1`, `sr2`), and
`a1b` has a jump-ahead test, `j1b`; see "Unit shape" below. Course order is `l1`, `l2`, `l3`, `r1`,
`l4`, `r2`, `sr1`, `l5`, `r3`, `sr2`; `j1b` is outside it. `l1` and
`l2` (12 exercises each) cover every reading/writing exercise type (FR-006): `wordBankBuild`,
`typeTranslation` (both directions), `typeMissingWord`, `selectMissingWord`,
`chooseTranslation`, `matchPicture` and `matchPairs`. `l3` (10 exercises, Phase 6) mixes
reading/writing with every listening type (FR-007): `chooseWhatYouHear` (`e01`, `e07`),
`typeWhatYouHear` (`e03`, `e10`) and `buildWhatYouHear` (`e05`). It introduces nothing: it
practises words introduced in `l1` and `l2`. Since Phase 7 it ends with a speaking exercise,
`e11` (`listenRepeat`), whose declared replacement `e12` (`readAloud`, not in the lesson's own
list) is itself speaking. The dev course's speech source is `none`, so both are skipped from the
start and `l3` plays its ten exercises as before; with "can't listen now" and a usable source,
`e11` is presented as `e12` (FR-032). With speech unavailable, `e11` is skipped (FR-025).

## Audio (Phase 6)

- `media/clipA.m4a`, `clipC`, `clipD`, `clipE` and `clipP1` are the audio items `yo.aA` … `yo.aP1`
  (`zz.aA` … in the synthetic course, the same files). Each is an English voice saying a label
  ("test clip A", "test clip, phrase A B"), generated with macOS `say -v Samantha` and encoded with
  `afconvert -f m4af -d aac -b 48000 -c 1` (AAC-LC, 48 kbps, mono; research R-08). They are
  obviously not Yoruba. The words they stand for are in the exercise's `accepted` answer.
- **Audio for every target-language word (T236, FR-082)**: every target-language form and
  prompt sentence has a clip, linked by its `audioItemId`, and each audio item's `text` is the
  transcript it stands for (the same text as the item it speaks). `clipA`, `clipC`, `clipD`,
  `clipE` and `clipP1` serve `wA`, `wC`, `wD`, `wE` and `p1`; `clipAlow`, `clipB`, `clipF`,
  `clipG` and `clipH` (`yo.aAlow` … `yo.aH`, and `zz.aB` … `zz.aH`) were made the same way for
  `wAlow`, `wB`, `wF`, `wG` and `wH`, saying "test clip A low", "test clip B" and so on. The
  blank sentences (`blank1`, `blank2`) have no clip: a sentence with a blank is never spoken.
- Accessible alternatives (FR-032): `e01`, `e03` and `e07` offer the base-language meaning as a
  text version (shown only with a screen reader running or "I can't use audio" on; otherwise a
  skip); `e05` and `e10` offer a skip.

## Curriculum structure (T199; FR-069 to FR-072)

- **Can-do and scenario**: unit `u1` has the can-do item `en.cando.u1` and the scenario item
  `en.scenario.u1` (made-up fixture text; FR-088).
- **Spine** (T263): both courses follow the fixture spine `spine/spine.json` (`fixture-spine`), a
  made-up two-section spine that names no language. `u1` teaches spine unit `fx.u1`. Courses under
  `content/fixtures/` always use this spine (`soro pack build` needs one).
- **Useful phrases first** (FR-089): `li.wA`, `li.wB` and `li.wC` are phrases, so the first item
  the course introduces (A) is a phrase and half of `u1`'s items are. The rest are words.
- **Sentences** (`sentences.json`, T263): `s.p1` to `s.p3` are the phrases `p1` to `p3` (A B, C E,
  D F), so every word `u1` introduces is used in a sentence of `u1` (`ITEM_WITHOUT_SENTENCE`).
  Their base-language tiles are `en.tile.test`, `en.tile.phrase` and `en.tile.AB` (`CE`, `DF`).
- **Learning items** (`learning-items.json`): one word item per test word, `li.wA` to `li.wH`, each
  with its target form and base-language meaning. `li.wE` has the prerequisite `li.wC`. `li.wG`
  and `li.wH` only appear as distractors, so no exercise practises them.
- **Teach before test**: every exercise lists what it `practises`. The lessons open with the
  recognition exercises that `introduce` each word (l1: `e10` A, `e11` B, `e08` C, `e09` F,
  `e07` E; l2: `e12` D), before any recall use. Exercise IDs keep their original numbers, so
  `lessons.json` order differs from the IDs.
- **Tips** (`tips.json`): `tip.u1.start` is shown at unit start, and `tip.u1.marks` is
  on demand. Each has an explanation block and a target-language example. `tip.u1.marks`'s
  example has audio (`yo.aP1`, the phrase clip; Phase 6), so it has a play button.

## Planned recycling (T294; FR-104)

- `u2` (spine unit `fx.u2`, can-do `en.cando.u2`, scenario `en.scenario.u2`) introduces `li.wG`
  (a word, moved from `u1`, where it was only a distractor) and recycles `li.wA` and `li.wD` from
  `u1` (`recycledItemIds`). Its sentences `s.p4` (G A) and `s.p5` (G D) use both, so
  `RECYCLE_UNUSED` passes.
- `l4` has 10 reading/writing exercises (`l4.e01` to `l4.e10`); `e05`, `e06`, `e07` and `e09`
  practise an item from `u1`, so 40% of the lesson recycles (at least 30% is required; under 30%
  for the unit fails the build, and for one lesson warns: `RECYCLE_SHARE`).

## Unit shape (T271; FR-093 to FR-095, FR-102, FR-103)

- **Review nodes** (`kind: review`, `presentCount` 10): `r1` is a pool of 12 reading/writing
  exercises over `u1`'s items (`r1.e01` to `r1.e12`, copies of `l1.e01`–`e06` and `l2.e01`–`e06`
  that introduce nothing); `r2` is a pool of 10 over `li.wG` alone (`l4`'s G-only exercises, each
  twice); `r3` the same over `li.wH`. A review pool holds only its own unit's items: earlier
  units' exercises are chosen on the device from installed packs.
- **Section review nodes** (`kind: sectionReview`, `presentCount` 20, the fixture spine's
  `sectionReview.questions`): `sr1` (22 exercises, `r1`'s and `r2`'s sources) covers every item
  `a1` introduces; `sr2` (20, `li.wH` only) covers `a1b`.
- **Jump-ahead test** (`kind: jumpAhead`, `presentCount` 20): `j1b`, at the start of `a1b`, is 22
  reading/writing exercises over `u1` and `u2`, introducing nothing.
- **`u3`** (spine unit `fx.u3`, can-do `en.cando.u3`, scenario `en.scenario.u3`) introduces `li.wH`,
  moved from `u1`, where it was only a distractor, and now a phrase, so it needs no sentence. Its
  lesson `l5` is `l4` with G and H swapped: it introduces H and 40% of it practises `u1`'s and
  `u2`'s items.
- **Guidebooks**: `u1`'s key phrases are `li.wA` and `li.wB`, `u2`'s `li.wG`, `u3`'s `li.wH`.
- The units have fewer than the 4–6 core lessons a real unit has, so the build warns
  `UNIT_SHAPE` for each; that is the only warning.
- Pool packs are `<courseId>.<unitId>.<lessonId>` for review nodes and
  `<courseId>.<sectionId>.<lessonId>` for section review nodes and the jump-ahead test.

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

## End-to-end aids (yo-from-en-dev only)

Two details exist so the Maestro flow `frontend/tests/e2e/us1-lesson.yaml` (T066) can cover
quickstart scenario 3 with pseudo-words:

- `l1.e01` (word bank, strict by default; the 8th exercise of l1) has a distractor tile `yo.wAlow` that differs from the
  answer word only in tone, so a tile placed with the wrong tone is incorrect.
- `l2.e04` (the 5th exercise of l2) is a typed translation whose author set tone to `strict` (underdot stays at the typed
  default, lenient). Its answer `ńzà` has no underdots, so typing "nza" is incorrect with tone
  differences only, including the syllabic nasal.

## Provisional shapes

Some exercise shapes are not fixed by data-model.md yet, and are settled when the exercise
components are built (T060):

- **Missing word**: the prompt item holds the sentence with `___` where the word goes.
- **Match pairs**: `promptItemIds[i]` pairs with `accepted[i]`; `optionItemIds` holds the same
  target items shuffled.
- **Match picture**: the options are image items, and the accepted answer is the matching image
  item (its `text` is a caption for screen readers).
