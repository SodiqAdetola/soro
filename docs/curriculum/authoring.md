# Authoring a course: stages, plans, units, learning items, sentences and Tips

For course authors and reviewers. The rules are enforced by `soro pack build` and
`soro content verify` through `checkCurriculum` (`content-schema/src/curriculum.ts`; spec FR-069 to
FR-074; data-model.md "Teach-before-test check"). Nothing here depends on the language: the same
rules apply to every course.

## Four stages (FR-085)

1. **Curriculum design** (the maintainer): the spine and the course **plan** (`plan.json`), approved
   section by section (`soro spine approve`, `soro plan approve`). AI may suggest, never decide.
2. **Raw content**: `soro draft` drafts each unit's learning items and sentences, with accepted
   answers and audio; validators check them, reviewers approve them under the policy in force, and
   `soro content pull` brings the approved items and records into the course files.
3. **Exercises**: `soro course generate` makes every exercise from approved items and sentences with
   approved **templates** (`content/templates/templates.json`), deterministically: each unit's core
   lessons and review node, each section's section review node, and each later section's jump-ahead
   test. `soro pack build` refuses a stale generated exercise (`GENERATED_STALE`) or an unapproved
   template version (`TEMPLATE_NOT_APPROVED`).
4. **Personalisation** (on the device, no AI): missed exercises return in the lesson, and review
   nodes bring back the learner's weakest items, including earlier units' ones.

## Plans: the syllabus, recycling and key phrases

A plan unit (data-model.md "CoursePlan") holds the unit's stage, can-do goal and scenario, its
**syllabus** (`targetItems`, in teaching order), its **recycled items** (`recycledItems`: earlier
units' items it reuses, in the order wanted; empty in the first unit), up to 8 **key phrases** for
the guidebook, its Tips and its lesson count (4–6; the review node is extra). Approving a section
needs a target item and a key phrase in each unit, and a recycled item in each unit after the
first (`SYLLABUS_INCOMPLETE`). Drafting uses every recycled item in at least one of the unit's
sentences (`RECYCLE_UNUSED` warns while one is missing); generation places those sentences so each core lesson has at least 30% of its exercises
on earlier units' items (`NOT_ENOUGH_RECYCLING` when the unit cannot).

## Sentences

Sentences (`sentences.json`) hold references only: the target text and its meaning, accepted
answers in each direction, the learning items used (in order), and the tiles of each side. Every
word must fall inside a form of one of its learning items (`SENTENCE_UNKNOWN_WORD`), the tiles must
join to the text, and no item may be introduced after the sentence's unit.

### How many, and what they cover (decided 2026-12-28)

A unit of four lessons needs 40 to 60 exercises, so it needs enough different sentences. These
rules are the same for every language (`SENTENCE_RULE_DEFAULTS` in `content-schema/src/plan.ts`):

| Rule            | Default | Meaning                                                                         |
| --------------- | ------- | ------------------------------------------------------------------------------- |
| `target`        | 24      | Sentences per unit. "About": within a tenth (22 of 24) is enough.               |
| `minPerItem`    | 3       | Different sentences each target item appears in. A recycled item needs one.     |
| `minPeople`     | 5       | Different people addressed: the characters by name, and the profile's `people`. |
| `minTimesOfDay` | 3       | Different times of day.                                                         |
| `minExchanges`  | 4       | Two-line exchanges: a line and its reply (stored as one sentence of two lines). |

- **To change a rule**, add `sentenceRules` with only what differs, for example
  `{"target": 30}`: at the top of `plan.json` for the whole course, or in one unit. A unit's rules
  are part of its section's design, so changing them needs the section approved again; the
  course's are not.
- **What the words are** comes from the language's profile (`conversation` and `properNames`; see
  [adding a language](../languages/adding-a-language.md)). A minimum is never more than the unit's
  own items can say: a unit that teaches no greeting is not asked for times of day.
- **An item appears** in a sentence when its form is there, also inside a longer item (`ẹ` in
  `Ẹ káàárọ̀ mà`), but a familiar form inside a polite one does not count as the familiar one.
- **Each line keeps one level of respect.** In an exchange, the profile says which level
  answers which (`replyRegisters`): it depends on who the speakers are to each other.
- **Only the unit's own and recycled items** are used, with the characters' names.

`soro draft --task draft.sentence` (prompt version 6 on) **adds** what is missing up to the target,
10 sentences a call, telling the model what the unit has and still lacks. It keeps approved and
waiting sentences, takes the place only of those sent back in review, and leaves out
near-duplicates (the same but for the name, punctuation or capitals: `SENTENCE_DUPLICATE`) and lines
that mix levels of respect (`SENTENCE_REGISTER_MIXED`), reply at the wrong level
(`SENTENCE_REPLY_REGISTER`) or call by name someone who never is (`SENTENCE_NAME_NOT_RESPECTFUL`). `--count` asks for a number; `--replace`
drafts the whole set again. If a later call fails, what the earlier ones drafted is kept
(`BATCH_FAILED`).

**Before generating**, run the dry run: `soro course generate --course <id> --check`. It reports
each unit's coverage item by item and flags one that falls short (`UNIT_TOO_THIN`, a warning that
says what is missing).

### Proper names (decided 2026-12-27)

- **Names come only from the language's characters**: the profile's `properNames`, which are the
  voice characters (for Yoruba: Tola, Kemi and Bisi). A course's `personalNames` list may hold only
  these; `soro plan check` refuses any other name (`NAME_NOT_A_CHARACTER`). A new name is added
  only when a new character is added, to the profile and to `tts.json`, with its voice.
- **A name is shown in its plain display form** (`Bisi`), without tone marks or underdots,
  everywhere learners see it: lessons, tiles and answers. Every other word stays fully marked.
- **It is spoken from its fully marked form** (`Bísí`), the profile's `spoken` form: voicing puts
  it in the text it gives text-to-speech and records that text as the clip's `speechInput.text`,
  so the name is still pronounced correctly.
- **Typed answers accept either form** of a name.
- **A character introducing themselves** ("Orúkọ mi ni Bisi") is voiced in that character's own
  voice, from the language's `selfIntroductions` lines in `tts.json`.
- Names are exempt from the mark checks (`lexicon`) and are allowed words in a sentence
  (`sentence-words`). `draft.sentence` from version 5 offers only these names, in their display
  form.

## Files in a course directory

| File                  | Holds                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `course.json`         | The course, with its sections and their units inline.                                                                |
| `lessons.json`        | Lessons: `lessonId`, `kind`, `unitId` or `sectionId`, `order`, `exerciseIds` (10–15, or a pool with `presentCount`). |
| `exercises.json`      | Exercises, each with `practises` and, where it teaches, `introduces`.                                                |
| `items.json`          | Content items (text, audio, images). Everything shown is an approved item.                                           |
| `learning-items.json` | Learning items (optional: a course without it declares none).                                                        |
| `tips.json`           | Tips (optional).                                                                                                     |
| `sentences.json`      | Sentences (required by the build; may be empty for a hand-made course).                                              |
| `plan.json`           | The course plan (designed courses).                                                                                  |
| `spot-checks.json`    | Spot checks per unit (required before release).                                                                      |

## Sections and levels

- A course is a list of **sections**, each `{sectionId, order, cefrLevel, units}`. `cefrLevel` is one
  of A1, A2, B1, B2, C1, C2. In section order the level never goes down (`CEFR_ORDER`); several
  sections may share a level.
- Learners see the level through locale keys (`course.level.A1`, `course.levelName.A1`), never
  through content.

## Units and can-do statements

- A unit is `{unitId, order, stage, spineUnitId, canDoItemId, scenarioItemId, cefrRef?, tipIds,
keyPhraseIds, recycledItemIds, lessons, reviewLessonId}`. `order` is unique in
  its section; `unitId` and lesson IDs are unique in the course.
- `canDoItemId` names an approved **base-language text** item with the unit's goal, written by Soro
  in the CEFR style ("I can greet someone and say my name"). The build fails if it is missing,
  unapproved, withdrawn, or not base-language text (`CAN_DO_INVALID`).
- `cefrRef` is optional, for authors only: it may **name** the Companion Volume scale the goal was
  adapted from. Never paste descriptor text into it or into a can-do statement. See
  [licence-audit.md](./licence-audit.md): the descriptors are not cleared for copying.
- `stage` (`recognition`, `mixed`, `production`) guides the exercise mix. The build warns
  (`STAGE_MIX`) when a recognition unit is mostly recall, or a production unit mostly recognition.

## Unit shape: review nodes, section review nodes and jump-ahead tests

- Each unit's `lessons` ends with its **review node** (`reviewLessonId`, a lesson of kind `review`):
  a pool of up to 60 exercises over the unit's own items, covering every one and introducing none,
  presenting 10. Completing it completes the unit and adds its spine points to the score.
- Each section ends with its **section review node** (`Section.reviewLessonId`, kind
  `sectionReview`): a pool of up to 120 over every item its units introduce, presenting the spine's
  `sectionReview.questions`; it unlocks the next section and shows the milestone card.
- Every section after the first has a **jump-ahead test** (`Section.jumpAheadLessonId`, kind
  `jumpAhead`): a pool of up to 120 reading and writing exercises over all earlier units, presenting
  the spine's `jumpAhead.questions`. It is outside the unlock order.
- Each unit lists 1–8 `keyPhraseIds`, items it introduces; with its Tips they are its guidebook.
- Every unit must work with speaking off: no core lesson below 10 and no pool below what it
  presents once speaking exercises are removed, and no item left without a recall exercise.

## Benchmarks: reference only

The spine (`spine/spine.json`, in the private content repository) names, for each unit, what it was
benchmarked against: `cefr-cv-2020` (CEFR Companion Volume), `bc-eaquals-core-inventory` (British
Council–EAQUALS Core Inventory) and `ncssfl-actfl-can-do` (NCSSFL-ACTFL Can-Do Statements). None of
them is cleared for copying ([licence-audit.md](./licence-audit.md)), and the Can-Do Statements
forbid commercial use. So:

- A benchmark's `ref` **names** a scale, heading or topic ("Overall spoken interaction",
  "Functions: greeting"), never its descriptor or statement text.
- Write can-do goals, scenario briefs and Tips in your own words. Don't copy, translate back or
  closely paraphrase a source's wording, examples or lists; use the sources only to check coverage
  and order.
- Ignore their English grammar content: it is about English, not the course's language.
- The spine names no language (`SPINE_NAMES_LANGUAGE`).

## Learning items and prerequisites

- A learning item is `{learningItemId, kind, unitId, formItemIds, meaningItemId, prerequisites}`.
  `kind` (word, phrase, grammar) is informational. `unitId` is the unit that introduces it.
- `formItemIds` are the target-language items that realise it; they let the engine attribute an
  answer's differences to the item. A grammar point may have none.
- `meaningItemId` is an approved base-language item, shown when the item is introduced.
- `prerequisites` must be introduced in the same unit or an earlier one
  (`PREREQUISITE_LATER_UNIT`), must not form a cycle (`PREREQUISITE_CYCLE`), and must be introduced
  before the item (`PREREQUISITE_NOT_TAUGHT`; the same exercise may introduce both).
- Never reuse a `learningItemId` for a different item: it keys learners' per-item history.

## Teach before test: `practises` and `introduces`

- In a course that declares learning items, every exercise lists what it `practises`
  (`PRACTISES_MISSING` otherwise). Every ID must exist (`LEARNING_ITEM_UNKNOWN`).
- Each practised item must be **introduced first**, by exactly one exercise (`INTRODUCED_TWICE`),
  in its own unit (`INTRODUCTION_OUTSIDE_UNIT`). `introduces` must be a subset of `practises`.
- Only a **reading/writing recognition** exercise can introduce: `chooseTranslation`,
  `selectMissingWord`, `matchPicture` or `matchPairs` (`INTRODUCTION_NOT_RECOGNITION`). Listening
  and speaking can be turned off, and recall exercises test rather than teach.
- An exercise that practises an item before its introduction, or one never introduced, fails with
  `USED_BEFORE_INTRODUCTION`; an item never introduced anywhere also reports `NOT_INTRODUCED`.
- Order is course order: section, unit, lesson, then position in `exerciseIds`. A replacement
  exercise is checked at the position of the exercise it replaces.
- An introducing exercise must list its items' `meaningItemId`s in `dependsOnItemIds`
  (`DEPENDS_ON_INCOMPLETE`), so withdrawing a meaning skips the exercise.
- In practice: open each lesson with the recognition exercises that introduce its new items, then
  the recall and production exercises that use them.

## Tips

- A Tip is `{tipId, unitId, showAtUnitStart, titleItemId, blocks, explainsLearningItemIds}`, listed
  by its unit's `tipIds` in display order (`TIP_INVALID` otherwise, or if a unit lists a missing Tip).
- 1–6 blocks. `explanation` blocks are base-language text of at most 400 grapheme clusters;
  `example` blocks are target-language text, with optional `audioItemId` (examples only).
- `showAtUnitStart: true` shows the Tip once, before the first exercise of the first lesson of the
  unit a learner starts. Every Tip is also one tap away in the lesson header and on the course
  screen. A Tip with a withdrawn item is hidden.

## Spelling, marks and typed answers

Soro's main goal is speaking and understanding for conversation, not writing (constitution v3.0.0
Principle III, decided 2026-12-04). So:

- **Displayed content** always uses the standard, fully marked spelling of the language's review
  baseline (`reviewBaseline` in the profile).
- **Typed answers never require marks.** Typed exercises ignore every mark difference, and the
  schema refuses `strictness` on them. Don't try to make a typed exercise test marks; use an
  exercise where the marks are shown (tiles, choices, matching), where strictness is yours to set.
- List every common accepted form of an answer (FR-019), such as contracted and full forms.
- Where a choice trades writing accuracy against ease for the learner, choose ease.

### Yoruba rules (T159 profile review)

- **Contractions** are written as one word with no apostrophe, keeping their tones (`nílé` for
  `ní ilé`). The apostrophe form (`ń'lé`) and the full form (`ní ilé`) are also accepted answers.
- **When a contraction is first introduced**, its unit has a Tip explaining the breakdown (`nílé` =
  `ní` "at" + `ilé` "home", and why the vowel drops), and the contracted form's word hint (FR-081,
  the meaning in its learning item) shows its parts: `ní + ilé: at home`. The syllabus (T269)
  follows this.
- **Gliding tones** are written as two vowels (`òó`), never with a circumflex or caron. Nothing
  checks this automatically, so reviewers reject items that use them.
- **The underdot** is always a dot (U+0323), never the older vertical line (U+0329). Learners may
  type the line, and typed answers accept it, but content never uses it.

## Codes at a glance

`LEARNING_ITEM_UNKNOWN`, `PREREQUISITE_CYCLE`, `PREREQUISITE_LATER_UNIT`, `NOT_INTRODUCED`,
`USED_BEFORE_INTRODUCTION`, `PREREQUISITE_NOT_TAUGHT`, `INTRODUCED_TWICE`,
`INTRODUCTION_NOT_RECOGNITION`, `INTRODUCTION_OUTSIDE_UNIT`, `CEFR_ORDER`, `TIP_INVALID`,
`PRACTISES_MISSING`, `SPINE_UNIT_UNKNOWN`, `SPINE_UNIT_TWICE`, `SPINE_ORDER`, `PHRASES_FIRST`,
`GRAMMAR_FIRST_UNIT`, `GRAMMAR_ONLY`, `ITEM_WITHOUT_SENTENCE`, `SENTENCE_ITEM_LATER`,
`RECYCLE_SHARE` (a warning per lesson, an error per unit), `RECYCLE_UNUSED`,
`REVIEW_NODE_INVALID`, `SECTION_REVIEW_INVALID`, `JUMP_AHEAD_INVALID`, `GUIDEBOOK_INVALID`,
`SPEAKING_DEPENDENT` and `UNIT_SHAPE` (a warning) (from `checkCurriculum`); and from the build:
`CAN_DO_INVALID`, `SCENARIO_INVALID`, `DEPENDS_ON_INCOMPLETE`, `POOL_INVALID`, `GENERATED_STALE`,
`TEMPLATE_NOT_APPROVED`, `ANSWER_TOO_LONG`, `UNIT_HELD`, `DESIGN_NOT_APPROVED`,
`SPOT_CHECK_MISSING`, `SPOT_CHECK_STALE`, `SPOT_CHECK_SAME_APPROVER` (a warning) and `STAGE_MIX`
(a warning); and from `soro course generate`, `UNIT_TOO_THIN` (a warning). Each names the section, unit, lesson, exercise and learning item (or Tip) involved.
