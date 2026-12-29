# Data Model: Core Learning Loop

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-11-28

The model is split into three layers:

1. **Content data**: versioned files in `content/`, whose formats are defined in `content-schema/`.
2. **Server data**: Postgres in Supabase, with row-level security (RLS).
3. **Device data**: SQLite plus lesson-pack files on the device.

Every target-language key is a `languageCode` (a BCP 47 tag such as `yo`, or `zz-synthetic` for
the test language).

---

## 1. Content data (`content-schema/`, stored in `content/`)

### LanguageBundle — `content/languages/<languageCode>/`

One directory per language holds everything language-specific (FR-065): `profile.json`,
`approval-policy.json`, `policy-changelog.json`, and the optional `validators.json`,
`resources.json`, `speech.json`, `tts.json` (the text-to-speech provider and every voice
setting, as data; decided 2026-11-29) and `ai-routing.json`. The layout, defaults for missing parts
(FR-066) and the rules for each file are in
[contracts/language-bundle.md](./contracts/language-bundle.md). The bundle replaces the old
`content/profiles/<languageCode>.json` and the `speech` block of `ai/config/routing.json`.

### LanguageProfile — `content/languages/<languageCode>/profile.json`

| Field | Type | Rules |
|---|---|---|
| `languageCode` | string | Unique, and valid BCP 47 (`zz-*` reserved for synthetic test languages). |
| `version` | semver | Bumped on any change. Packs record the profile version they were built against. |
| `script` | ISO 15924 code | e.g. `Latn`. |
| `direction` | `ltr` \| `rtl` | |
| `segmentation` | `space` \| `none` \| `custom` | `none` means character-level tokens. `custom` names a generic segmenter strategy, never a language. |
| `segmenter` | `{ strategy: "separators", separators: string[] }` | Required when, and only when, `segmentation` is `custom`. Names a generic strategy; `separators` splits on the declared characters. |
| `dimensions[]` | Dimension | Ordered. Each has `id`, a `labelKey` (locale key) and a `marks[]` definition (below). |
| `dimensions[].kind` | `tone` \| `letter` \| `length` \| `custom` | `letter` covers underdots and spelling. Classification is driven by `marks`, not by `kind`. |
| `dimensions[].marks` | `{ combining: string[], baseLetters?: string[], unmarkedValue?: string, valueLabelKeys?: { [mark]: localeKey }, unmarkedLabelKey?: localeKey }` | For tone: the combining codepoints (e.g. U+0301 high, U+0300 low), with `unmarkedValue: "mid"`. For underdots: combining U+0323, or base-letter pairs. `valueLabelKeys` and `unmarkedLabelKey` name each value for screen-reader feedback ("missing high tone", FR-030; added 2026-11-28). Every key in `valueLabelKeys` must be a declared mark, and `unmarkedLabelKey` needs `unmarkedValue`. |
| `dimensions[].toneBearing` | `{ vowels: string[], syllabicNasals: string[] }` (optional) | Yoruba: vowels `a e ẹ i o ọ u`; syllabic nasals `n m`. |
| `inputEquivalences[]` | `{ typed: string, canonical: string, dimension: id }` | e.g. `{typed:"o", canonical:"ọ", dimension:"underdot"}`. These apply only when that dimension is `lenient` or `ignore`. |
| `speech` | `{ stripDimensions: id[], maxWordEditRatio: number, defaultAcceptThreshold: number }` | Per-word matching parameters (research A11). For Yoruba: strip `tone`, ratio calibrated in R-05, default threshold 0.6. These are the bundle's speech thresholds; the speech *source* is in the bundle's `speech.json`. |
| `reviewBaseline` | string | e.g. `"Standard Yoruba"` (Principle IV). |
| `screenReaderLang` | BCP 47 | The language tag applied to target-language text for screen readers (FR-030). |
| `properNames[]` | `{ display, spoken, voiceKey? }` (optional; added 2026-12-27) | The language's characters' names, the only personal names content may use. `display` (one word, no dimension mark) is what content, tiles and answers carry; `spoken` (the same word fully marked) is what text-to-speech is given, recorded as the clip's `speechInput.text`; `voiceKey` is the character's `tts.json` voice. A typed answer may use either form. Yoruba: Tola/Tọ́lá, Kemi/Kẹ́mi, Bisi/Bísí. |
| `conversation` | `{ people[], timesOfDay[], registers[], replyRegisters[], replies[] }` (optional; added 2026-12-28) | How people talk to each other, for varied, polite sentences. Each of the first three lists `{ id, description, forms[] }`; a register may set `byName: false` (its addressee is never called by name); `replyRegisters` lists `{ description, to, with }`, which register may answer which; a reply is `{ description, to[], with[] }`. Forms are matched word by word, longest first; a form belongs to one register, and a speaker's line keeps to one. Data for drafting and coverage only. |

The profile is validated by a zod schema, which is also exported as JSON Schema. The engine
refuses a profile that fails validation.

### Spine — `spine/spine.json` (FR-086, FR-100, FR-102; added 2026-11-30)

One language-neutral spine serves every course. The real one is in the private content repository
(T157), beside `courses/`; the fixture spine is `content/fixtures/spine/spine.json`. The schema is
`content-schema/src/spine.ts`; `checkSpine` is pure.

`{spineId, version, sections: SpineSection[], settings: {bands: Band[], jumpAhead, sectionReview, approvals}}`

- **SpineSection** `{spineSectionId, order, cefrLevel, units: SpineUnit[], approvals: DesignApproval[]}`. `cefrLevel` never
  decreases in `order`.
- **SpineUnit** `{spineUnitId, order, canDo, scenarioBrief, points, benchmarks[]}`. `canDo` and
  `scenarioBrief` are authoring text in Soro's own words; learners see the course's own approved
  items instead. `points` is an integer ≥ 1. Each benchmark is `{source, ref}`: `source` is one of
  `cefr-cv-2020`, `bc-eaquals-core-inventory`, `ncssfl-actfl-can-do`, and `ref` **names** a scale
  or heading (at most 120 characters), never its text. At least one benchmark per unit.
- **Band** `{cefrLevel, fromScore}`: the first starts at 0, `fromScore` strictly increases with the
  level, and a band starts no higher than the total points of the spine units below that level, so
  it can always be reached.
- **jumpAhead** `{questions: 10..30, passShare: 0.5..1, minAnswered: 1..questions}`. At launch:
  20, 0.85 and 10 (decided 2026-11-30).
- **sectionReview** `{questions: 15..20}`: how many exercises a section review node presents
  (FR-103). At launch: 20 (decided 2026-12-04). Approved with the rest of `settings`.
- `spineUnitId` is stable and never reused. Between two versions, `checkSpine(next, previous)`
  fails if a released unit is removed or its `points` fall, or a band's `fromScore` rises (FR-100).
- `checkSpine` is given the names of the languages that have bundles (from data, by the caller) and
  rejects a spine text field that contains one as a whole word (`SPINE_NAMES_LANGUAGE`).
- **Finding the spine**: `--spine <file>`, else `SORO_SPINE_FILE`, else `../spine/spine.json` beside
  the courses root (`--courses` / `SORO_COURSES_ROOT`). Courses under `content/fixtures/` always use
  the fixture spine. A spine that is not found is an error, never a skipped check.

**DesignApproval** `{contentHash, spineSectionHash?, approvedBy, approvedAt}`, in an append-only
`approvals` list on each spine section, on the spine's `settings`, and on each plan section (approval
is per section; decided 2026-11-30). `approvedBy` is a pseudonymous ID. `contentHash` is the SHA-256
of the canonical JSON of that part without its `approvals`. For a plan section, `spineSectionHash` is
the content hash of its spine section when approved.

- `isSectionApproved(part, spineSection?)` is true only when `approvals` holds the part's current
  hash (and the spine section's current hash). So an edit unapproves that part and nothing else.
- `wasSectionApproved(part, designHash)` is true when `approvals` holds that hash: an earlier approved
  version, which keeps a generated section buildable while it is edited.
- Approving is done by the maintainer with `soro spine approve` / `soro plan approve`; no other command
  adds an approval.

### CoursePlan — `courses/<courseId>/plan.json` (FR-087; added 2026-11-30)

`{courseId, spineId, version, sections: [{sectionId, order, spineSectionId, units: PlanUnit[],
approvals: DesignApproval[]}]}`. Each plan section names one spine section, each at most once and in
spine order. In the private content repository, beside the course it
designs. It is authoring data: never packed and never shown to learners.

| PlanUnit field | Rules |
|---|---|
| `unitId`, `order`, `spineUnitId` | One plan unit per spine unit, in spine order, each at most once. |
| `stage` | As on the Unit. |
| `canDo`, `scenario` | Base-language authoring text. They become the unit's `canDoItemId` and `scenarioItemId` items, which are approved like any other item. |
| `targetItems[]` | **The syllabus**, in teaching order: `{learningItemId, kind, gloss, form?, prerequisites[], note?}`. `gloss` is the base-language meaning. `form` is the target-language form, where the maintainer fixes it; drafting then uses it as given. |
| `recycledItems[]` | **Planned recycling** (FR-104; added 2026-12-04): learning item IDs introduced by earlier plan units, in the order the maintainer wants them reused, chosen in the plan, never at random. Drafting uses each in at least one of the unit's sentences; generation places those sentences so each core lesson reaches the recycling share. Empty in the course's first unit. |
| `keyPhraseIds[]` | Up to 8 of the unit's `targetItems`, for the guidebook. |
| `tips[]` | `{tipId, topic}`. May be empty. |
| `lessonCount` | 4–6 (3 or 7 only with a `note`); the review node is extra. |
| `sentenceRules?` | Only what differs for this unit (see below; added 2026-12-28). |

**`personalNames`** (optional; added 2026-12-26): `{names[], note?, approvals: DesignApproval[]}`,
the only personal names drafted sentences may use. Names are unique and in NFC, and each is the
`display` form of one of the target profile's `properNames`, the language's characters (decided
2026-12-27: plan check and `plan approve --names` refuse any other, `NAME_NOT_A_CHARACTER`, and so
does `soro draft`; a name is added only with a new character). From `draft.sentence` version 5 the
names are offered in that plain form and a name drafted with marks is put back in it. The
list is approved on its own, like a section (the hash of the list without its `approvals`), so an
edit unapproves it. `soro draft` offers the names to `draft.sentence` from version 4 as tiles (not
learning items), refuses an unapproved list (`NAMES_NOT_APPROVED`), and leaves out any sentence
with another name (`SENTENCE_UNTILED`).

**`sentenceRules`** (optional, on the plan and on a unit; added 2026-12-28): `{target?, minPerItem?,
minPeople?, minTimesOfDay?, minExchanges?}`. `sentenceRulesFor(plan, unit)` takes the unit's value,
else the plan's, else the shared default (24, 3, 5, 3, 4). Defaults are applied when read and never
written, so a plan without them keeps its section hashes and approvals. **Sentence coverage** (the
engine's `sentenceCoverage`) compares a unit's sentences with them; the words come from the
profile's `conversation` and `properNames`, and a minimum is never more than the unit's items can
express. A sentence whose text has two lines, separated by a newline, is an exchange.

`targetItems`, `recycledItems` and `keyPhraseIds` may be empty in a draft (the structure, T268, comes
before the syllabus, T269). **Approving a section** needs at least one target item and one key phrase
in each of its units, and at least one recycled item in each unit after the course's first
(`SYLLABUS_INCOMPLETE`).

`checkPlan(plan, spine, {forApproval?: sectionId})` is pure and returns violations:
`SYLLABUS_INCOMPLETE` (only for the section being approved), `PLAN_SPINE_MISMATCH` (wrong spine, or
an unknown, repeated or out-of-order section), `SPINE_UNIT_UNKNOWN`, `SPINE_UNIT_TWICE`, `SPINE_ORDER`,
`PLAN_ITEM_DUPLICATE`, `PREREQUISITE_LATER_UNIT`, `KEY_PHRASE_UNKNOWN`, `RECYCLE_INVALID` (a recycled
item that no earlier plan unit introduces, or that is listed twice in a unit; added 2026-12-04), and
the useful-phrases-first
codes below (`PHRASES_FIRST`, `GRAMMAR_FIRST_UNIT`, `GRAMMAR_ONLY`), which it shares with
`checkCurriculum` so that a plan fails before anything is drafted from it. The phrases-first codes
apply to a unit once it has target items.

### Course, Section, Unit and Lesson (FR-003, FR-069; amended 2026-11-29 and 2026-11-30)

A course directory holds `course.json` (the Course, with sections and units inline),
`lessons.json`, `exercises.json`, `items.json`, `learning-items.json`, `sentences.json`,
`tips.json`, and, for designed courses, `plan.json` and `spot-checks.json`. Nothing in
these shapes names a language. `course.json` sections and units, `lessons.json` and generated
exercises are written by `soro course generate` from the approved plan and approved content.

- **Course** `{courseId, targetLanguage, baseLanguage, version, spineId, sections: Section[]}`. `courseId` is unique. For launch: `yo-from-en`.
- **Section** `{sectionId, order, cefrLevel: A1|A2|B1|B2|C1|C2, designHash?, jumpAheadLessonId?, reviewLessonId, units: Unit[]}`.
  `designHash` is the content hash of the approved plan section it was generated from (hand-made
  fixture sections have none).
  `jumpAheadLessonId` is required on every section except the first, which must not have one
  (FR-102). `reviewLessonId` (added 2026-12-04) is the section review node, required on every
  section (FR-103); like `Unit.reviewLessonId` it is stable and never reused. Section `order`
  is unique. Sorted by `order`, `cefrLevel` never decreases. Several sections may share a level.
  The level label shown to learners is a locale key (`course.level.A1`), not content.
- **Unit** `{unitId, order, stage: recognition|mixed|production, spineUnitId, canDoItemId, scenarioItemId, cefrRef?, tipIds[], keyPhraseIds[], recycledItemIds[], lessons: LessonRef[], reviewLessonId}`.
  - `order` is unique within its section; `unitId` is unique within the course.
  - `canDoItemId` references an approved base-language ContentItem holding the unit's can-do
    statement (FR-069). It is written by Soro in the CEFR style.
  - `cefrRef` is optional free text naming the Companion Volume scale the goal was adapted from
    (for example `"CV2020 Overall spoken interaction A1"`), for authors and reviewers only. It is
    never shown to learners and never contains descriptor text (R-19).
  - `scenarioItemId` references an approved base-language text item: the unit's real-life scenario,
    at most 200 grapheme clusters (FR-088). Required, like `canDoItemId`.
  - `spineUnitId` names the spine unit this unit teaches. Course order follows spine order.
  - `tipIds[]` lists the unit's Tips in display order (may be empty). `keyPhraseIds[]` lists 1–8
    learning items the unit introduces. Together they are the unit's **guidebook** (FR-094).
  - `recycledItemIds[]` is copied by `soro course generate` from the plan unit's `recycledItems`
    (FR-104; added 2026-12-04), so the build can check them without the plan. Empty in the course's
    first unit.
  - `lessons` ends with `reviewLessonId` (FR-093). `reviewLessonId` is stable: its completion is
    what makes the unit complete (FR-100), so it is never reused or replaced.
- **Lesson** `{lessonId, kind: core|review|sectionReview|jumpAhead, unitId?, sectionId?, order, exerciseIds,
  presentCount?, defaultStrictness}`. `kind` defaults to `core`.
  - `core`: `unitId`, 10–15 `exerciseIds`, no `presentCount`. The rule that a lesson has 10–15
    exercises is enforced at build time (FR-003).
  - A pool lesson **presents** `presentCount` of its exercises (FR-003).
  - `review`: `unitId`; `exerciseIds` is a **pool** of up to 60 exercises that practise only the
    unit's items, cover every one of them, and introduce none; `presentCount` is 10–15 (FR-095). The
    earlier-units part of a review (about 30%) is **not** in the pool: the device chooses it from the
    exercises of earlier units' packs already installed (amended 2026-12-04; "Review node" below).
  - `sectionReview` (added 2026-12-04, FR-103): `sectionId` instead of `unitId`; a pool of up to 120
    exercises over the items the section's units introduce, covering every one of them and
    introducing none, of which at least `presentCount` are not speaking exercises; `presentCount` is
    the spine's `sectionReview.questions`. Its earlier-units part (about 30%) is chosen on the
    device, as for `review`. It is `Section.reviewLessonId` and comes after the
    section's last unit in course order, so it **is** part of the unlock sequence.
  - `jumpAhead`: `sectionId` instead of `unitId`; a pool of up to 120 exercises over the items of
    all earlier units, introducing none, of which at least `presentCount` are reading/writing
    exercises, so a full test never depends on audio or speech; `presentCount` is the spine's
    `jumpAhead.questions` (FR-102). It is in no unit's `lessons`, so it is not part of the unlock sequence.
- **Course order** is section `order`, then unit `order`, then lesson `order`, then the section
  review node (after the section's last unit), then the position in `exerciseIds`. Unlocking (FR-005) and the teach-before-test check (FR-071) both use it.

### LearningItem — `learning-items.json` (FR-070)

| Field | Type | Rules |
|---|---|---|
| `learningItemId` | string | Unique within the course. Stable: it keys per-item history (FR-073), so it is never reused for a different item. |
| `kind` | `word` \| `phrase` \| `grammar` | Used by the useful-phrases-first rules (FR-089) and by generation, which draws distractors from the same kind (FR-092). No other rule branches on it. There is no letter, sound or tone kind, on purpose. |
| `unitId` | UnitRef | The unit that introduces the item. |
| `formItemIds[]` | ContentItem refs | Target-language items that realise the item (for example the word itself). May be empty for a grammar point. Used to attribute differences to the item (FR-073). Each form item has exactly one audio clip (its `audioItemId`), reused wherever the form appears (FR-082). |
| `meaningItemId` | ContentItem ref | An approved base-language item shown when the item is introduced. Required. |
| `acceptedMeaningItemIds[]` | ContentItem refs | Optional. Other approved base-language meanings accepted as answers (FR-019, FR-090). |
| `prerequisites[]` | LearningItem refs | Each must be introduced in the same unit or an earlier one (course order). No cycles. |

Learning items are course data: they hold only references, so they need no approval of their
own. Everything they cause to be shown (forms, meanings) is an approved ContentItem.

### Sentence — `sentences.json` (FR-090, FR-091; added 2026-11-30)

Course data that holds references only, like a learning item. The schema is
`content-schema/src/sentence.ts`.

| Field | Type | Rules |
|---|---|---|
| `sentenceId` | string | Unique within the course. Stable: generated exercise IDs use it. |
| `unitId` | UnitRef | The earliest unit that may use the sentence. |
| `targetItemId` | ContentItem ref | The approved target-language text, with its `audioItemId` (FR-082). |
| `meaningItemId` | ContentItem ref | The approved base-language translation. |
| `acceptedTargetItemIds[]`, `acceptedMeaningItemIds[]` | ContentItem refs | Other approved answers in each direction (FR-019). |
| `learningItemIds[]` | LearningItem refs | Every learning item the sentence uses (words, phrases, and any grammar point it shows), in order of appearance. |
| `targetTileItemIds[]` | ContentItem refs | The tiles of the target sentence, in order: learning-item form items, so each tile has its own approved clip. |
| `baseTileItemIds[]` | ContentItem refs | The tiles of the translation, in order: approved base-language text items, one per distinct token in the course, shared by every sentence that uses it. |

Rules: the tiles of a side, joined with the profile's `joinWords`, equal that side's text apart from
case and punctuation; every non-punctuation token of the target text, by the profile's tokenizer,
falls inside a form of one of `learningItemIds` (`SENTENCE_UNKNOWN_WORD`); and no listed item is
introduced after `unitId`.

### Exercise templates — `content/templates/templates.json` (FR-092; added 2026-11-30)

`{templates: [{templateId, version, approvedBy, approvedAt}]}`: the template versions the maintainer
has approved (Principle IV: "templates" are approved components). Template code is in
`engine/src/generate/` and contains no target- or base-language text; instructions are locale keys.
Changing what a template produces means a new `version`, which must be approved here.

| `templateId` | Exercise type | Made from |
|---|---|---|
| `translateToBase`, `translateToTarget` | `typeTranslation` | a sentence or phrase |
| `wordBankToBase`, `wordBankToTarget` | `wordBankBuild` | a sentence with at least 3 tiles on the side being built; otherwise `choose` is used in the same direction |
| `listenAndType` (never for a language with no audio) | `typeWhatYouHear`, with the meaning as its text alternative | a sentence, or an item's form |
| `speak` | `readAloud`, with a generated non-speaking `replacementExerciseId` over the same source | a sentence or phrase |
| `matchPairs` | `matchPairs` | 4–5 items |
| `chooseToBase`, `chooseToTarget` | `chooseTranslation`; the introducing template | an item or sentence |

The app still supports all 14 exercise types (FR-006 to FR-008). Types with no template are only
made by hand, as the dev fixtures do.

### SpotCheck — `spot-checks.json` (FR-097; added 2026-11-30)

An append-only list: `{unitId, reviewerId, at, learningItemIds[], sentenceIds[], audioItemIds[], result:
passed|problemsFixed, sameAsApprover, note?}`. `reviewerId` is pseudonymous (`rev-<code>-NN`); the
note holds no personal data. `sameAsApprover` is true when the checker approved any of the content
covered, worked out from the approval records. A unit is covered when its latest check lists every
item it introduces, every sentence of the unit and every clip they use. IDs, not versions, are
compared, so a correction needs no new check.

### Tip — `tips.json` (FR-072)

| Field | Type | Rules |
|---|---|---|
| `tipId` | string | Unique within the course. |
| `unitId` | UnitRef | Must list this Tip in its `tipIds`. |
| `showAtUnitStart` | boolean | If true, shown before the first exercise the first time the learner starts any lesson of the unit. |
| `titleItemId` | ContentItem ref | Base-language text. |
| `blocks[]` | `{ kind: explanation\|example, itemId, audioItemId? }` | 1–6 blocks. `explanation` is base-language text of at most 400 grapheme clusters; `example` is target-language text, with optional audio. |
| `explainsLearningItemIds[]` | LearningItem refs | Optional. Links the Tip to what it explains, for authors and future features. |

Every item a Tip references must be approved and is listed in the pack manifest. A Tip whose item
is withdrawn is hidden until it is corrected (FR-013).

### Exercise

| Field | Type | Rules |
|---|---|---|
| `exerciseId` | string | Unique within the course. |
| `type` | enum | One of the 14 types in FR-006, FR-007 and FR-008: `wordBankBuild`, `typeTranslation`, `typeMissingWord`, `selectMissingWord`, `chooseTranslation`, `matchPicture`, `matchPairs`, `typeWhatYouHear`, `chooseWhatYouHear`, `buildWhatYouHear`, `listenRepeat`, `readAloud`, `speakTranslation`, `dialogueRespond`. |
| `direction` | `targetToBase` \| `baseToTarget` | Only where applicable. |
| `modality` | `readWrite` \| `listening` \| `speaking` | Derived from `type`. Used for skips and settings (FR-027, FR-028). |
| `promptItemIds[]` | ContentItem refs | |
| `optionItemIds[]` | ContentItem refs | Tiles, options, distractors. |
| `accepted[]` | `{ text: string, itemId }` | At least one. All are approved content (FR-019). |
| `strictness` | `{ [dimensionId]: strict\|lenient\|ignore }` | Refused on typed exercises (`typeTranslation`, `typeMissingWord`, `typeWhatYouHear`), which always resolve to `ignore` for every dimension (FR-017; constitution v3.0.0, 2026-12-04). Where the marks are shown (tiles, choice, matching), an author-set value wins, then the lesson's `defaultStrictness`, then `strict`. |
| `accessibleAlternative` | `{ kind: text\|skip, itemId? }` | Required when `modality = listening` (FR-032). |
| `speech` | `{ acceptThreshold?: number }` | Speaking exercises only. Falls back to the profile's `defaultAcceptThreshold` (FR-022). |
| `replacementExerciseId` | ExerciseRef | Speaking exercises only. **Required** for audio-dependent speaking types (`listenRepeat`, `dialogueRespond`), and optional for the others. The referenced exercise MUST NOT depend on hearing audio (for example `readAloud` or a text-based exercise for the same item) (FR-032). It is used when the learner cannot listen ("can't listen now" or listening turned off). When speech is unavailable, a non-speaking replacement is used; a speaking replacement, or a missing one, means the exercise is skipped (FR-025). |
| `practises[]` | LearningItem refs | The learning items this exercise practises (FR-070). At least one for every exercise in a course that declares learning items. |
| `introduces[]` | LearningItem refs | A subset of `practises`. Allowed only on a recognition-demand, `readWrite` exercise in the learning item's introducing unit (FR-071). The runner marks these items as new and shows their `meaningItemId`. |
| `generated` | `{ templateId, templateVersion, sentenceId?, learningItemIds[] }` | Present on every generated exercise (FR-092). `exerciseId` is then `<lessonId>.<templateId>.<hash>` (at most 128 characters): `hash` is 16 hex digits of a 64-bit hash of the source IDs, in order, and of how many times this lesson already used this template on them. It is stable, works for templates with several sources, and a collision fails generation (`ID_COLLISION`). Hand-made exercises have none. |
| `dependsOnItemIds[]` | derived | The union of all item references, including the `meaningItemId` of every introduced learning item. Used for withdrawals (FR-013). |

**Exercise demand** (FR-004, FR-071). Each exercise type has a fixed demand, defined once in
`content-schema/src/exercise.ts` and used by the stage-mix warning and the teach-before-test
check:

- **recognition**: `chooseTranslation`, `selectMissingWord`, `matchPicture`, `matchPairs`,
  `chooseWhatYouHear`;
- **recall/production**: every other type (type, build and speak).

Only `readWrite` recognition types can introduce an item, because listening and speaking
exercises can be turned off or skipped (FR-027, FR-028).

### Teach-before-test check (FR-071; `content-schema/src/curriculum.ts`)

`checkCurriculum(course, lessons, exercises, learningItems, tips, {sentences, spine})` (the last
argument added 2026-11-30) is a pure function used by
`soro pack build` and `soro content verify` (which re-runs it over the curriculum the signed packs
carry). It walks the course order and returns every violation, each `{code, sectionId?,
lessonId?, exerciseId?, learningItemId?, tipId?}` (course-wide codes such as `CEFR_ORDER` and
`PREREQUISITE_CYCLE` have no lesson):

| Code | Rule |
|---|---|
| `LEARNING_ITEM_UNKNOWN` | An exercise, prerequisite or Tip references a learning item that does not exist. |
| `PREREQUISITE_CYCLE` | Prerequisites form a cycle. |
| `PREREQUISITE_LATER_UNIT` | A prerequisite's introducing unit comes after the item's unit. |
| `NOT_INTRODUCED` | An item is practised but never introduced. |
| `USED_BEFORE_INTRODUCTION` | An exercise practises an item before (or without) the exercise that introduces it. |
| `PREREQUISITE_NOT_TAUGHT` | An item is introduced before one of its prerequisites is introduced. |
| `INTRODUCED_TWICE` | More than one exercise introduces the same item. |
| `INTRODUCTION_NOT_RECOGNITION` | An introducing exercise is not a `readWrite` recognition type. |
| `INTRODUCTION_OUTSIDE_UNIT` | An item is introduced outside its introducing unit. |
| `CEFR_ORDER` | A section's `cefrLevel` is lower than an earlier section's. |
| `TIP_INVALID` | A Tip's unit does not list it, a unit lists a Tip that does not exist, or it breaks the block limits. |
| `PRACTISES_MISSING` | In a course that declares learning items, an exercise practises none (added 2026-11-29; the `practises` rule above). |
| `SPINE_UNIT_UNKNOWN`, `SPINE_UNIT_TWICE`, `SPINE_ORDER` | A unit names no spine unit, one another unit has, or breaks spine order; or its section's level is not the spine's (FR-087; added 2026-11-30, as are all the codes below). |
| `PHRASES_FIRST` | The first item introduced in the course is not a phrase, or fewer than half of the first unit's introduced items are (FR-089). |
| `GRAMMAR_FIRST_UNIT` | The first unit introduces a grammar point (FR-089). |
| `GRAMMAR_ONLY` | A unit introduces only grammar points, or an exercise practises a grammar point and no word or phrase (FR-089). |
| `ITEM_WITHOUT_SENTENCE` | A word is used in no sentence of the unit that introduces it (FR-089), neither as a tile nor inside a longer item's form (amended 2026-12-28). |
| `SENTENCE_ITEM_LATER` | A sentence uses an item introduced after its unit, or an exercise uses a sentence before all of its items are introduced (FR-091). |
| `REVIEW_NODE_INVALID` | A unit has no review node, it is not last, or its pool introduces an item, practises another unit's items, leaves one of the unit's items out, or holds more than 60 exercises (FR-093, FR-095). The earlier-units part is chosen on the device and never packed, so it is not checked here. |
| `SECTION_REVIEW_INVALID` | A section has no section review node, or its pool introduces an item, practises an item from outside the section, leaves out an item the section introduces, or holds more than 120 exercises (FR-093, FR-103; added 2026-12-04). |
| `RECYCLE_SHARE` | After the course's first unit, under 30% of a core lesson's exercises practise an item introduced by an earlier unit: a **warning** for the lesson; an **error** for a unit whose core lessons together are under 30% (FR-104; added 2026-12-04). The share is a constant in `content-schema`, not data. |
| `RECYCLE_UNUSED` | A unit's `recycledItemIds` names an item no earlier unit introduces, or one used in none of the unit's sentences (FR-104; added 2026-12-04). |
| `JUMP_AHEAD_INVALID` | A section after the first has no jump-ahead test (or the first has one), or its pool introduces an item, uses an item not introduced earlier, or leaves out an earlier unit (FR-102). |
| `GUIDEBOOK_INVALID` | `keyPhraseIds` is empty or names an item the unit does not introduce (FR-094). |
| `SPEAKING_DEPENDENT` | With speaking exercises removed (or their non-speaking replacements used), a core lesson has under 10 exercises, a pool (review, section review or jump-ahead) is under its `presentCount`, or an item has no recall exercise left (FR-096). |
| `UNIT_SHAPE` | **Warning**: fewer than 4 or more than 6 core lessons (FR-093). |

`SPINE_UNIT_UNKNOWN`, `SPINE_UNIT_TWICE`, `SPINE_ORDER`, `ITEM_WITHOUT_SENTENCE`,
`SENTENCE_ITEM_LATER` and `RECYCLE_UNUSED` need `sentences` and `spine`, which packs do not carry, so
they are **build-only**:
`soro pack build` always passes both (a missing one is an error), and `content verify` runs every
other code over what the packs carry.

A review pool is checked at its position at the end of its unit, a section review pool at the end
of its section, and a jump-ahead pool at the start of its section. `RECYCLE_SHARE` warnings are
reported with the errors but do not fail the build, like `UNIT_SHAPE`.

A replacement exercise is checked at the position of the exercise it replaces. The check never
reads a language code or a profile.

### ContentItem

| Field | Type | Rules |
|---|---|---|
| `itemId` | string | Stable across versions. |
| `version` | integer | Increases on each correction. |
| `languageCode` | string | `en` for base-language copy inside exercises. |
| `kind` | `text` \| `audio` \| `image` | |
| `contentType` | string | Optional. Defaults to `kind`. It is a bare kind or a finer dotted type (`text.word`, `audio.word`), as data, and its first segment equals `kind`. It MUST exactly match an entry in the language's approval policy: there is no inheritance, so an undeclared type fails closed. It is part of the item version: changing it creates a new version, which is validated and approved again (contracts/language-bundle.md "Adding a finer content type"). |
| `text` | string | Stored as NFC. Build fails if `text !== text.normalize('NFC')`. |
| `mediaPath`, `sha256`, `bytes` | | For audio and image items. |
| `audioItemId` | ContentItem ref | Target-language text items only (FR-082; decided 2026-11-29). The approved `audio` item that speaks this text: one per learning-item form, reused everywhere it appears, and one per sentence. Required for every target-language text item shown in an exercise, option, tile or Tip example, except in a language whose bundle has no text-to-speech provider (`tts.json` `provider: "none"`, T234). The audio item's `text` equals this item's text. |
| `provenance` | `{ origin: aiDrafted\|humanAuthored\|aiSynthesized, provider?, model?, promptId?, promptVersion?, voiceId?, settings?, sourceItemId?, sourceItemVersion?, author?, createdAt, retrievedExampleIds? }` | Required (Principle IV). `retrievedExampleIds` lists corpus examples given to the drafting prompt as context (research A19). **Audio items** always have `origin: aiSynthesized` (decided 2026-11-29: no native-speaker recordings), with the text-to-speech `provider`, `model`, `voiceId` and generation `settings` (for example speed, stability and style, as the provider names them), and the approved text item and version it was generated from. A rejected clip is regenerated as a new version with adjusted text, settings or voice, never recorded. `humanAuthored` is not valid for `audio` items. `speechInput` records what the provider was given (FR-084): `{ kind: "text" }` (the default: the fully marked displayed text), `{ kind: "text", text }` when what was spoken differs from the displayed text (added 2026-12-27: the text with the characters' names in their marked `spoken` form) or `{ kind: "phonemes", format: "ipa" \| <provider format>, value, g2p: { adapter, version } }` (a tone-marked phonetic transcription from the bundle's grapheme-to-phoneme adapter, used after a rejection for wrong tones). It is never shown to learners and the pack builder leaves `value` out of packs; the displayed text never changes. Audio provenance also records the voice: `voiceId` (the provider's voice ID), `voiceName` (the character, for example Tola), `voiceKey` (the stable `tts.json` key the item is assigned to, FR-106; the next version of a clip keeps it) and, for older clips only, `voiceLocale`; and the clip's `fingerprint` (decided 2026-11-29; T247; amended 2026-12-05 and 2026-12-26): the SHA-256 of the displayed text, `speechInput`, language, provider, model, the assigned voice (`voiceId`, `style`), every shared setting sent to the provider, and how the clip was rendered (carrier phrase, lesson style, take). Two clips with the same fingerprint are the same clip. Pronunciation (T300): `settings` records `carrierPhrase` and `lessonStyle` when used, with `temperature` and `speechLanguageCode`; `take` (`{ index, of }`) when `takes` > 1; and for a word clip spoken in a carrier phrase, `trim`: `{ method: "carrierPause", sourceSeconds, pauseStartSec, pauseEndSec, cutSec, fadeMs }` (the untrimmed length, the pause found, where it was cut, and the fade-in). |
| `approval` | ApprovalRecord (below) | Replaces the earlier `review` field. `status` follows the state machine below. |
| `withdrawn` | boolean | True means the item is never presented. |

**ApprovalRecord** (FR-064; constitution Principle IV v2.0.0):

| Field | Type | Rules |
|---|---|---|
| `status` | `drafted` \| `auto_checked` \| `in_review` \| `changes_requested` \| `approved` \| `withdrawn` | |
| `baseline` | string | The standard variety from the profile's `reviewBaseline`. Human review and validators both work against it. |
| `validation` | ValidationResult | Required from `auto_checked` onward: `{runId, score, verdict: approve\|review, checks: CheckResult[]}`, with one result per check (core checks plus the bundle's validators), per [contracts/language-bundle.md](./contracts/language-bundle.md). |
| `approver` | `{kind: "human", reviewerId}` \| `{kind: "automated", policyId, policyVersion}` | Required when `status` is `approved`. |
| `policy` | `{policyId, policyVersion, contentType, mode}` | Required when `approved`: the policy version and content-type entry in force for this item when it was decided. |
| `approvedAt` | ISO 8601 | Required when `approved`. |
| `agreement` | `{automatedVerdict: approve\|review, humanDecision: approve\|requestChanges, agreed: boolean}` | Recorded on every human decision where a validation result exists (`shadow`, `human` with validators, and audits). |
| `audit` | `{auditorId, at, decision: confirm\|reject, agreed: boolean}` | Only for sampled automated approvals. |

Validity rule, checked by `isApprovalValid(record, policyHistory)` in
`content-schema/src/approval-policy.ts`:

- a **human** approval is valid under any mode;
- an **automated** approval is valid only if the policy version in force at `approvedAt` set
  `auto_with_audit` for the item's exact content type, `validation.verdict` was `approve` under that version's
  `threshold`, and no check was `fail` or `error`.

Pack build, `content verify` and the device check validity and `status`. Nothing else they do
depends on `approver.kind`.

**Approval state machine**:

```text
drafted ──validate──▶ auto_checked ──assign──▶ in_review ──approve──▶ approved (approver: human)
                          │                       │
                          │                       └─request changes─▶ changes_requested ─edit─▶ drafted
                          └──auto-approve (only if the effective policy is auto_with_audit
                             and verdict = approve)──▶ approved (approver: automated) ──sampled──▶ audit queue
approved ──correct (new version, re-validate)──▶ auto_checked (v+1) ──▶ … ──▶ approved (v+1) [revision feed: corrected]
approved ──withdraw──▶ withdrawn [revision feed: withdrawn]
audit reject ──▶ correct or withdraw (FR-013, FR-063)
```

Only `approved`, non-withdrawn items with a valid approval record can enter a pack. Under
`human` and `shadow`, nothing automated can ever set `approved`.

### ApprovalPolicy and PolicyChange — in each LanguageBundle

- **ApprovalPolicy** `{languageCode, policyId, version, contentTypes: {<contentType>: {mode, threshold, auditRate?, bar: {minAgreement, minSample, maxFalseApprove, auditWindow}}}}`. Keys are content types as data (`text`, `text.word`, …).
- **PolicyChange** `{changeId, at, policyVersion, contentType, from, to, reason: created|manual|autoRevert, rationale, evidence, actor}`.

The rules and the declared-vs-effective policy split are in
[contracts/language-bundle.md](./contracts/language-bundle.md).

### LessonPack (on disk; the contract is in [contracts/lesson-pack.md](./contracts/lesson-pack.md))

The manifest has this shape:

```text
{packFormat, packId, packVersion, courseId, lessonId, profile: {languageCode, version}, builtAt, releaseKeyId, totalBytes, files[], items[]}
```

- `files[]` entries are `{path, sha256, bytes}`.
- `items[]` entries are `{itemId, version, status:"approved", origin, policy: {policyId, policyVersion}}`.
- `lesson.json` also carries the lesson's `learningItems` (every one its exercises practise, with
  their meanings) and its unit's `tips`; `course-config.json`'s outline carries the sections and
  each unit's can-do and scenario text, spine unit and points (contracts/lesson-pack.md). Every
  item those reference is listed in
  `items[]`.

`manifest.sig` is an Ed25519 signature over the canonical JSON.

### Speech routing — bundle `speech.json` → signed `course-config.json`

Speech routing is set per language in `content/languages/<languageCode>/speech.json`, as
`{source: platform|gatewayTranscribe|gatewayVerify|none, locale?, onDeviceOnly?}`. The speech
thresholds stay in the bundle's `profile.json` (`speech`), because the engine scorer reads them
from the profile.
A bundle without the file has `source: none` (FR-066). `tools/pack build` copies it, with the
profile, into each course's signed configuration, so the app knows both offline. Launch value
for Yoruba: set by R-05. If no source passes, it is `none`.

### RegionalAgePolicy — `content/policy/regional-age-policy.json`

The file has this shape:

```text
{version, countries: {GB:{minAge:13}, US:{minAge:13}, CA:{minAge:13}}, default:{admit:false}}
```

The teen band is `13–17`. The launch markets are the UK, US and Canada only. Adding a market
(Nigeria, after R-14) is a data change to this file, not a code change.

---

## 2. Server data (Postgres, Supabase)

All tables have RLS enabled. Roles come from `auth.jwt()->app_metadata.role`, which is one of
`learner` (the default), `reviewer` or `admin`. Anonymous users are `learner`, with
`is_anonymous = true`.

| Table | Key fields | Access | Notes |
|---|---|---|---|
| `learner_identities` | `id` (= `auth.users.id`), `created_at`, `age_band` (`13-17`\|`adult`), `age_policy_version`, `country`, `reinstall_safe` | The owning learner can read and write. An admin can read. | No date of birth is stored (FR-044). Deleting a row cascades to everything below. |
| `lesson_completions` | (`identity_id`, `lesson_id`), `first_completed_hlc`, `server_hlc` | Owner (read; writes through `sync_push`) | A grow-only set, keeping the earliest HLC. Rows are never deleted except when the account is deleted. |
| `lesson_unlocks` | (`identity_id`, `lesson_id`), `first_unlocked_hlc`, `server_hlc` | Owner (read; writes through `sync_push`) | A grow-only set. `first_unlocked_hlc` added 2026-11-29 (T073) to mirror the device and engine state. |
| `lesson_attempts` | (`identity_id`, `lesson_id`), `state jsonb`, `hlc`, `device_id`, `server_hlc` | Owner (read; writes through `sync_push`) | Last-writer-wins by (`hlc`, `device_id`); the device ID is the HLC's last part. `state` is the engine AttemptState only, never the saved answers, or JSON null for a cleared attempt. |
| `learner_settings` | (`identity_id`, `key`), `value jsonb`, `hlc`, `device_id`, `server_hlc` | Owner (read; writes through `sync_push`) | Per-key last-writer-wins. Keys include `theme` (FR-075) and `learningEvents` (FR-055). `micConsent` is never stored here (a check constraint). |
| `learning_item_outcomes` | `outcome_id` (UUIDv7) PK, `identity_id`, `course_id`, `lesson_id`, `exercise_id`, `learning_item_id`, `outcome` (`correct`\|`acceptedWithDifferences`\|`incorrect`\|`skipped`), `dimension_ids text[]`, `input_kind`, `hlc`, `device_id`, `server_hlc` | Owner (read). Inserted only through `sync_push`, which rejects any field that could carry text (decided 2026-11-29, T209: a direct insert would bypass that check). No update or delete except by `delete_identity`. | Per-item history (FR-073). Append-only; merged by union on `outcome_id`. No answer text. Indexed on (`identity_id`, `learning_item_id`, `hlc`) for aggregated error rates (FR-099) and future spaced repetition; unit and section review nodes and jump-ahead tests read the device's copy (`item_outcomes`). |
| `sync_ops_applied` | (`identity_id`, `op_id` UUIDv7) PK, `applied_at` | Function only | Makes sync idempotent (no duplication). Keyed per identity, so one learner's op IDs never suppress another's. Pruned after 30 days by `pg_cron` (a later retry is harmless: every op is idempotent). |
| `sync_clocks` | `identity_id` PK, `last_hlc` | Function only | The server clock per identity. `sync_push` ticks it under a row lock and stamps changed rows with it (`server_hlc`), so `sync_pull(sinceHlc)` never misses a late row (T073). |
| `content_items` | `item_id`, `version`, `language_code`, `kind`, `content_type` (text, not an enum), `text`, `media_path`, `sha256`, `bytes`, `provenance jsonb`, `approval_status`, `approval jsonb`, `withdrawn` | Read: reviewer, admin. Write: through functions only. | Mirrors the content files for review and audit. `approval` holds the ApprovalRecord. `sha256` and `bytes` (media only) are the file's fingerprint and size, added by `0015_media_records.sql` (2026-12-29); null only on media submitted before it and not repaired. |
| `content_reviewers` | `user_id` (= `auth.users.id`) PK, `reviewer_id` (pseudonymous, `rev-<code>-NN`), `language_codes text[]`, `active` | Read: admin, and each reviewer their own row. Written by the maintainer only. | Added 2026-11-30 (T128): which signed-in user is which pseudonymous reviewer, and the languages they may decide. `content_review_decision` requires the caller to be the assigned reviewer for the item's language. |
| `content_review_events` | `id`, `item_id`, `version`, `from_status`, `to_status`, `actor_kind` (`human`\|`automated`), `actor_id` (reviewer ID, or policy ID and version), `actor_role`, `policy_id`, `policy_version`, `policy_mode`, `validation jsonb` (score, verdict and per-check results), `automated_verdict`, `human_decision`, `agreed`, `content_type`, `event_kind` (`transition`\|`validation`\|`audit`), `note`, `at` | Append-only. Insert through functions. Read: reviewer, admin. | Audit trail for Principle IV, and the source of agreement reports (FR-062). |
| `approval_policy_state` | (`language_code`, `content_type` text, not an enum, so new content types need no migration), `declared_version`, `declared_mode`, `effective_mode`, `reverted_at`, `threshold`, `audit_rate`, `bar jsonb` | Read: reviewer, admin. Write: `policy_publish` and the reversion trigger only. | The effective policy (contracts/language-bundle.md). |
| `approval_policy_changes` | `id` (the bundle's `changeId`), `language_code`, `content_type`, `policy_version`, `from_mode`, `to_mode`, `reason` (`created`\|`manual`\|`autoRevert`), `rationale`, `evidence jsonb`, `at`, `synced_to_bundle` | Append-only. Read: reviewer, admin. | Mirrors the bundle change log. `autoRevert` rows are written here first, synced to the bundle by `soro policy sync` (maintainer), and marked `synced_to_bundle` by the `policy-drift` job when it sees them on `main`. |
| `content_audit_queue` | `item_id`, `version`, `language_code`, `content_type`, `sampled_at`, `assigned_to`, `decided_at`, `decision` | Read: reviewer (own language), admin. Write: functions only. | Sampled automated approvals awaiting human audit (FR-063). |
| `content_revisions` | `revision` bigserial, `item_id`, `action` (`corrected`\|`withdrawn`), `new_version`, `affected_packs text[]`, `at` | Read: anyone authenticated (`content_updates` RPC). Insert: admin function. | The revision feed (FR-013). |
| `packs` | (`pack_id`, `pack_version`), `course_id`, `lesson_id`, `storage_path`, `bytes`, `manifest_sha256`, `released_at` | Read: authenticated | Download sizes are shown before download (FR-059); `bytes` counts every file, manifest and signature included. `course_id` added for `list_packs(courseId)`. |
| `content_problem_reports` | `report_id` (UUIDv4, so it encodes no time) PK, `language_code`, `course_id`, `lesson_id`, `pack_version`, `exercise_id`, `item_ids text[]`, `reason` (`wrongAccepted`\|`correctRejected`\|`audioWrong`\|`other`), `typed_answer` (nullable, NFC, at most 200 Unicode code points counted after NFC, as `char_length` counts them), `status` (`open`\|`resolved`), `resolved_by`, `resolution`, `at` (the date only) | Insert through `report_problem` only. Read: reviewer (own languages), admin. | Problem reports (FR-098; added 2026-11-30). No identity, device, HLC or comment. The typed answer is the only text from the learner (FR-098). Deleted 13 months after receipt (`pg_cron`). Rate limits are not keyed to anyone: at most 20 reports a day are sent by a device (counted on the device only), and the server accepts at most 100 open reports per exercise and 2,000 a day in all. |
| `course_outlines` | (`course_id`, `course_version`), `storage_path`, `released_at` | Read: authenticated | The signed standalone outline files (T190; contracts/lesson-pack.md "Course outline file"). |
| `audio_clips` | `fingerprint` PK, `item_id`, `version`, `language_code`, `approval_status`, `provenance jsonb`, `master_path`, `master_sha256`, `master_bytes`, `pack_path`, `pack_sha256`, `pack_bytes`, `created_at` | Read: reviewer, admin. Write: functions only. | One row per generated clip (decided 2026-11-29; T248). Masters (lossless) live in the private `audio-masters` Storage bucket and pack versions in Storage; the files are never in the public repository. Regenerating creates a new item version and a new row; old rows are kept for audit. |
| `ai_calls` | `request_id`, `task`, `provider`, `model`, `prompt_id`, `prompt_version`, `cost_usd`, `latency_ms`, `env`, `at`, `actor`, `clip_fingerprint` (text-to-speech calls only), `characters` | Admin | Cost logging (A14). Contains no learner audio or text. A cache hit makes no call and is counted as a zero-cost reuse (T250). |
| `ai_budgets` | `env`, `task`, `period`, `limit_usd` | Admin | Enforced by the gateway. |
| `usage_events` | `id`, `identity_id`, `name`, `props jsonb`, `client_at`, `received_at` | Insert through the ingest function. Read: admin. | `props` has an allow-list schema per event name. Rows for 13–17s without opt-in are rejected. Deleted after 13 months, or with the identity (FR-056). |
| `support_recovery_requests` | `id`, `claimed_email`, `status`, `verified_by`, `resolved_identity_id`, `notes`, `at` | Admin | Account recovery through support (FR-043). Uses the same function surface as the future admin app. |
| `deletion_requests` | `id`, `identity_id`, `source` (`app`\|`web`), `requested_at`, `completed_at` | Function only | Deletion happens in one transaction plus Storage cleanup. The row is kept, with the identity anonymised, as evidence of deletion. |

**Deleting an identity** (FR-048, FR-049, FR-056): one SQL function, `delete_identity(id)`. It runs
in a transaction and:

1. Deletes `learner_identities`, which cascades to progress, settings and usage events.
2. Deletes the `auth.users` row through the admin API in the Edge Function.
3. Records completion in `deletion_requests`.

If any step fails, the whole deletion rolls back and nothing is partly deleted.

---

## 3. Device data (SQLite plus files)

| Table or location | Fields | Notes |
|---|---|---|
| `identity` | `identity_id`, `is_anonymous`, `age_band`, `reinstall_safe`, `device_id` | One row. The credential itself is in secure storage, not SQLite. |
| `age_screen` | `admitted`, `band`, `policy_version`, `country`, `at` | Kept even when the learner is blocked (Assumptions). |
| `completions`, `unlocks` | `lesson_id`, `hlc` | Local copies of the server's grow-only sets. |
| `attempts` | `lesson_id`, `state` (JSON: queue, answered, skipped modalities, position), `hlc` | Written after every answer (FR-036). A finished or abandoned attempt is kept as `state` JSON null with its HLC, so the clear syncs (T080). |
| `settings` | `key`, `value`, `hlc` | Includes `micConsent`, which is never synced, `wifiOnly`, `listening` (boolean, default true; synced, FR-028), `speaking` (boolean, default true; synced, FR-028; T118), `autoplayAudio` (boolean, default true; synced, FR-079), `cantUseAudio` (boolean, default false; synced; listening exercises offer their text version, FR-032, decided 2026-11-29), `learningEvents` (boolean; synced, FR-055; defaults to off for 13–17 and on for adults, and written with its value when the age band is known, so that the server never has to guess), and `theme` (`system` \| `light` \| `dark`, default `system`; synced, FR-075). An unknown stored `theme` value reads as `system`. |
| `sync_outbox` | `op_id`, `op` (JSON), `created_hlc`, `sent_at?` | Appended in the same transaction as each progress write. Retried until the server acknowledges. Never lost. An unsent putAttempt or putSetting is replaced by a newer one for the same key. Acknowledged rows are pruned after 7 days. |
| `sync_state` | `device_id`, `last_hlc`, `pull_cursor` | One row (003_sync, T080). The device ID used in every HLC (the identity row reuses it), the highest HLC made or seen, and the `serverHlc` of the last pull. |
| `pending_pack_updates` | `pack_id`, `revision` | Corrections from the revision feed waiting for a download the connection allows (T078). |
| `fetched_outlines` | `course_id`, `course_version`, `file`, `sig` | The newest verified outline fetched when online, re-verified on every read (T190). |
| `event_outbox` | `id`, `name`, `props`, `client_at` | Purged when learning events are turned off (FR-055). |
| `packs` | `pack_id`, `pack_version`, `path`, `bytes`, `installed_at` | `path` is relative to the app's documents folder (`packs/<packId>@<version>`), never a full path: iOS moves the data folder when the app is updated (T302; full paths from before are converted on start-up). Deleting a download removes the row and the directory, but not progress (FR-039). Only the learner deletes a pack; the app never removes one on its own (amended 2026-12-04, FR-039). Installed packs of earlier units feed the earlier part of reviews (FR-095). |
| `pack_deletions` | `pack_id`, `at` | Device-only (added 2026-12-04, FR-105). Written when the learner deletes a pack, cleared when they download it again. The background restore skips these packs. Lost on reinstall, so a reinstall restores everything completed. |
| `item_outcomes` | `outcome_id`, `attempt_id`, `course_id`, `lesson_id`, `exercise_id`, `learning_item_id`, `outcome`, `dimension_ids`, `input_kind`, `hlc`, `synced` | Append-only per-item history (FR-073). Written in the same transaction as `attempts`. Also feeds `seenLearningItemIds` for the "new" hint (FR-071), per course. `attempt_id` groups rows into one `recordItemOutcomes` op per answer attempt, and `course_id` is that op's `courseId` (both added 2026-11-29, T203). Only `hlc` and `synced` may change after insert. |
| `report_outbox` | `report_id`, `payload` (JSON), `day` | Problem reports waiting to be sent (FR-098; added 2026-11-30). Idempotent on `report_id`. `payload` is exactly what the report screen showed. When sent, `payload` is cleared, `report_id` is replaced by a random value, and the row is kept until the day ends, only to count the device's 20 a day. Removed with the identity (FR-047, FR-048). |
| `milestones_seen` | `course_id`, `section_id`, `at` | Device-only. Stops a milestone card reappearing (FR-101). The card is due when the section review node is completed (FR-103). |
| `tips_seen` | `tip_id`, `at` | Device-only. Stops a unit-start Tip reappearing. Not synced: being shown a Tip again is harmless. |
| `withdrawn_items` | `item_id`, `revision` | Applied from the revision feed. |
| `content_cursor` | `last_revision` | |
| Files `packs/<packId>/` | manifest, sig, lesson.json, media | Installed only after verification. |
| Files `packs/.staging/` | partial downloads | Resumable, and never read by the lesson runner. |

### Answer attempt (in memory, then saved inside `attempts.state`)

The shape is:

```text
{attemptId (UUIDv7), exerciseId, input: {kind: typed|tiles|selected|spoken, value?}, outcome: correct|acceptedWithDifferences|incorrect|skipped,
 differences: [{dimensionId, wordIndex, positions[], expected, actual}],
 words?: [{index, expected, status: recognised|notRecognised}], recognisedShare?,
 items: [{learningItemId, outcome, dimensionIds[]}]}
```

Spoken audio is never saved. Only the outcome is kept (FR-026). Except in a problem report
the learner chose to send (FR-098), `input.value` stays on the
device inside `attempts.state` and is never part of `items` or of the synced history.

`items` has one entry per learning item in the exercise's `practises` (FR-073), computed by the
engine's `attributeItemOutcomes`:

- a `skipped` exercise gives `skipped` for every item;
- otherwise, each difference (or not-recognised word) whose word index falls inside a match of
  one of an item's `formItemIds` texts in the matched answer, tokenised by the profile, is
  attributed to that item. An item with attributed differences gets the exercise's outcome and
  those dimensions; an item with none gets `correct`;
- if any difference cannot be attributed to an item, every practised item gets the exercise's
  outcome.

Each attempt is also appended to `item_outcomes` (one row per item) and queued as a
`recordItemOutcomes` sync op.

### Lesson attempt state machine (FR-021, FR-027, FR-029)

```text
notStarted → inProgress(queue)
inProgress: answer correct|acceptedWithDifferences → remove from queue
            answer incorrect → re-append to queue end
            skip modality / withdrawn / media failure / accessible skip → remove (skipped)
            skip listening → audio-dependent speaking exercise → its replacement, in place
            queue empty → completed  (appends to completions + unlocks next)
```

**Review node** (FR-095; amended 2026-12-04): when the attempt starts, the device gathers the
**earlier exercises**: every exercise of every installed pack (`packs`) whose lesson is a core lesson
or review node of an earlier unit in course order, any earlier unit, leaving out exercises that
introduce an item and unplayable ones (withdrawn, skipped modality). It never downloads anything for
this. `selectReview` then picks the queue: about 70% from the node's own pool, 30% (rounded down)
from the earlier exercises, the pool filling any shortfall. The queue is saved, so a resumed attempt
keeps it even if installed packs change; a queued exercise whose pack is no longer installed is
removed as skipped when it comes up, like a withdrawn one. Otherwise it is a lesson as above.

**Section review node** (FR-103; added 2026-12-04): the same, with `selectSectionReview`; its
earlier exercises come from units before the section. Completing
it unlocks the next section's first lesson, and only then is the section's milestone card due.

**Jump-ahead test** (FR-102): the queue is what `selectJumpAhead` picked. An incorrect answer also
leaves the queue (recorded in `missed`); nothing is re-appended. When the queue is empty:

```text
answered + missed < minAnswered            → noResult (nothing recorded)
answered / (answered + missed) ≥ passShare → passed: completeLesson for every lesson of every earlier
                                             unit and every earlier section review node,
                                             unlockLesson for the section's first lesson, in
                                             one transaction
otherwise                                  → notPassed (nothing lost; may be taken again)
```

**Derived progress** (FR-100, FR-101, FR-103; not stored): a unit is complete when its `reviewLessonId` is in
`completions`; a section is complete when its `Section.reviewLessonId` is, and its milestone card is
due then (section review nodes add no points); the Soro Score is the sum of the points of complete units; the band is the highest
whose `fromScore` ≤ the score. A jump-ahead pass shows its own result screen listing the units
completed, not their milestone cards, and does not add the test to `completions`. The test is offered
while any earlier unit is incomplete. Because completions only grow, neither can go down.

A lesson always completes eventually, because skipped exercises leave the queue and the queue
only shrinks or repeats exercises the learner answered incorrectly.
