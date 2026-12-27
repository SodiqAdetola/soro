# Contract: `engine/` public API

`engine/` is pure TypeScript with no runtime dependencies (research A2). It is consumed by
`frontend/`, `backend/` Edge Functions (Deno) and `tools/`.

**Stability rule**: changing any exported signature requires a changeset entry and updates to
every consumer in the same pull request.

## Profiles

```ts
loadProfile(json: unknown): Result<LanguageProfile, ProfileError[]>   // validates with content-schema
type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
type ProfileError = { path: (string | number)[]; code: string };  // e.g. code 'unknownDimension'
// The returned profile is deeply frozen.
// The engine never reads files. Callers pass the profile from the language bundle: tools/ through
// loadBundle (contracts/language-bundle.md); the app from the signed course-config.json.
```

## Normalisation

```ts
normalize(text: string): string        // NFC; idempotent
tokenize(text: string, profile: LanguageProfile): Token[]   // uses profile.segmentation, never assumes spaces
joinWords(words: string[], profile: LanguageProfile): string // inverse for word-bank answers (T060)
type Token = { index: number; text: string; start: number; end: number }  // offsets into the NFC text
// segmentation 'custom' uses profile.segmenter, e.g. { strategy: 'separators', separators: ['·'] }
```

## Start-up self-check (research R-04; T154–T156)

```ts
checkPlatform(): SelfCheckResult      // pure check of String.prototype.normalize
initEngine(): SelfCheckResult         // runs the check once (app start-up) and records it
engineStatus(): SelfCheckResult       // the recorded result; runs the check if not yet run
type SelfCheckResult = { ok: true } | { ok: false; reason: SelfCheckFailure };
type SelfCheckFailure = 'normalizeMissing' | 'normalizeThrew' | 'compositionFailed'
                      | 'reorderingFailed' | 'decompositionFailed';
type EngineUnavailable = { ok: false; error: 'ENGINE_UNAVAILABLE'; reason: SelfCheckFailure };
```

The check confirms that known decomposed sequences compose (`o\u0323\u0301` → `\u1ECD\u0301`,
`s\u0323` → `\u1E63`), that marks typed out of canonical order are reordered, and that NFD
decomposes. **Every validation entry point** (`validateAnswer`, `scoreSpeechCandidates`,
`scoreVerifiedWords`, and any other export named `validate*`, `score*` or `classify*`) is wrapped
with `gateValidation` and returns `EngineUnavailable` instead of a result while the check is
failing. It never returns a grade or classification on an unchecked or faulty platform. A test
(`engine/tests/unit/self-check.test.ts`) calls every such export with the check failing.

## Answer validation and classification (FR-014 to FR-021)

```ts
validateAnswer(args: {
  input: string;
  accepted: string[];                       // approved alternatives
  profile: LanguageProfile;
  strictness: Record<DimensionId, 'strict' | 'lenient' | 'ignore'>;
  ignoreCaseAndPunctuation?: boolean;       // default true (FR-020)
  asBaseLanguage?: boolean;                 // true when `profile` grades a base-language answer
                                            // (T192); only then does `typoTolerance` apply
}): EngineUnavailable | {
  outcome: 'correct' | 'acceptedWithDifferences' | 'incorrect';
  matched: string;                          // the accepted answer used for feedback (correct form)
  differences: Difference[];                // one entry per dimension per position
  wordsWithDifferences: number[];           // indexes of affected words, for feedback (FR-016)
  typos?: Typo[];                           // words accepted as typos (T192); only when non-empty
}

type Typo = { token: number; expected: string; actual: string };   // token = word index in matched

type Difference = {
  dimensionId: DimensionId;                 // from the profile, e.g. 'tone', 'underdot'
  kind: 'missing' | 'wrong' | 'extra' | 'letter';
  position: { token: number; char: number };   // token = word index, as segmented by the profile;
                                               // char = cluster (base + marks) index in that word
  expected: string;
  actual: string;
};

resolveStrictness(args: {                   // FR-017; T057
  exercise: Pick<Exercise, 'type' | 'strictness'>;
  profile: LanguageProfile;
  lessonDefault?: StrictnessMap;            // Lesson.defaultStrictness
}): Record<DimensionId, 'strict' | 'lenient' | 'ignore'>
// Typed types (TYPED_TYPES): `ignore` for every declared dimension, whatever is set (FR-017;
// constitution v3.0.0, 2026-12-04). Every other type, per declared dimension: the exercise's
// value, else the lesson's default, else strict. Undeclared keys are dropped.
```

**Classification rules** (T056):

- Each word is split into clusters (a base character and its marks, in NFD). A combining mark
  that a dimension declares is compared under that dimension. Any other character, including an
  undeclared mark, is part of the letter.
- Mark differences: an expected mark that is absent is `missing`. A mark where none is expected is
  `wrong` if the dimension has an `unmarkedValue`, and `extra` otherwise. Different marks are
  `wrong`. A declared input equivalence is reported as `missing` in its dimension.
- Letter (spelling) differences, including missing and extra words, are always errors, whatever
  the strictness. They are reported as `kind: 'letter'` under the profile's first dimension of kind
  `letter`. If the profile has none (for example a base-language profile such as `en`, or
  `zz-synthetic`), the word is listed in `wordsWithDifferences` but no `Difference` is reported,
  so that only declared dimensions are named.
- With `ignoreCaseAndPunctuation`, comparison lowercases letters and drops punctuation at either
  end of each word. Word indexes still count punctuation-only tokens, so they match
  `tokenize(matched, profile)`.
- With several accepted answers, the best outcome wins, then the closest alignment.
- Typed base-language answers (for example `typeTranslation` with `targetToBase`) are graded with
  the base language's profile (decided 2026-11-28).
- **Spelling variants** (T191; decided 2026-11-28): a profile may declare `spellingVariants`,
  groups of interchangeable spellings of one word (for `en`, British and American spellings such
  as colour/color). A word typed as another spelling in the same group counts as that word, with
  no difference, so the outcome can be `correct`; `matched` is the answer as authored. Variants are
  data in the profile, and apply whichever role the profile has.
- **Typo tolerance** (T192; decided 2026-11-28; constitution Principle III): a profile may declare
  `typoTolerance: { maxEdits, minWordLength }`. Only when `asBaseLanguage` is true, a word of at
  least `minWordLength` letters that is at most `maxEdits` letter edits from the expected word is
  accepted as a typo: it is listed in `typos` and `wordsWithDifferences`, reports no `Difference`,
  and makes the outcome `acceptedWithDifferences`. It never applies to target-language answers,
  where one letter can change the meaning, even if the profile declares an allowance. An exact or
  variant match always beats a typo match.

**Guarantees** (each covered by property tests and by tests against the synthetic language):

- The result is identical for NFC and NFD forms of the same input.
- A difference is reported only for a dimension the profile declares.
- `lenient` accepts a `missing` mark and any declared input equivalence, but not a `wrong` mark.
- For a dimension whose `unmarkedValue` is set, an omitted mark counts as `missing`. In lenient
  mode, `missing` is accepted (FR-017 note).
- `acceptedWithDifferences` always comes with a non-empty `differences` list (FR-018), or, for a
  base-language answer, a non-empty `typos` list (T192).
- The engine contains no literal language code checks.

## Per-word speech scoring (FR-022, FR-023)

```ts
type WordResult = { index: number; expected: string; status: 'recognised' | 'notRecognised' };
type SpeechScore = {
  outcome: 'correct' | 'acceptedWithDifferences' | 'incorrect';
  matched: string;                 // the expected phrase used (approved text, shown to the learner)
  words: WordResult[];             // one per word of `matched`, segmented by the profile
  recognisedShare: number;         // 0..1
};

// Sources (a) platform and (b) gatewayTranscribe: candidate text
scoreSpeechCandidates(args: {
  candidates: string[];            // one transcript or several best guesses
  expected: string[];              // approved accepted phrases
  profile: LanguageProfile;
  acceptThreshold?: number;        // default profile.speech.defaultAcceptThreshold
}): SpeechScore | EngineUnavailable

// Source (c) gatewayVerify: per-word judgements returned by the model
scoreVerifiedWords(args: {
  expected: string[];
  verified: { phraseIndex: number; words: { index: number; recognised: boolean }[] };
  profile: LanguageProfile;
  acceptThreshold?: number;
}): SpeechScore | { ok: false; error: 'INVALID_JUDGEMENT' } | EngineUnavailable
```

**Guarantees**:

- Candidates and expected phrases are segmented by the profile, normalised with NFC, and have
  `profile.speech.stripDimensions` and input equivalences applied before token alignment. Tone is
  never scored.
- With several expected phrases or candidates, the pairing with the highest recognised share is
  used.
- `outcome` is `correct` when every word is recognised; `acceptedWithDifferences` when the share
  is at or above the threshold but some words are not recognised; and `incorrect` otherwise.
  Unrecognised words are always listed.
- `scoreVerifiedWords` rejects any judgement whose word indexes do not match the profile's
  segmentation of the expected phrase (a missing, extra, duplicated or out-of-range index, or a
  `phraseIndex` that names no expected phrase) with `INVALID_JUDGEMENT`, which the caller treats
  as speech checking being unavailable.
- Words that are only punctuation are not spoken: they are left out of `words`, and the indexes
  of the other words still follow `tokenize`. The threshold is the share of spoken words, rounded
  down, with a minimum of one.
- The scorer has no knowledge of the source. It is tested against fixtures for every source, and
  against `zz-synthetic`.

## Per-item outcomes (FR-073; added 2026-11-29)

```ts
attributeItemOutcomes(args: {
  exercise: Pick<Exercise, 'practises'>;
  learningItems: LearningItem[];            // from lesson.json
  formTexts: Record<ItemId, string>;        // text of each formItemId
  result: { outcome: Outcome | 'skipped'; matched?: string;
            differences?: Difference[]; words?: WordResult[] };
  profile: LanguageProfile;                 // the profile that graded the answer
}): ItemOutcome[]
type ItemOutcome = { learningItemId: string; outcome: Outcome | 'skipped'; dimensionIds: DimensionId[] };
```

**Guarantees** (TDD, including `zz-synthetic` and a profile with `segmentation: none`):

- Exactly one entry per `practises` entry, in the same order.
- Form matches use `tokenize(…, profile)` on NFC text, never spaces, so attribution is identical
  for NFC and NFD input.
- A difference or not-recognised word inside an item's form is attributed only to that item; an
  item with none is `correct`. If any difference falls outside every form, every item gets the
  exercise outcome (data-model.md "Answer attempt").
- `skipped` gives `skipped` for every item. No answer text appears in the result.

## Lesson runner (FR-021, FR-027 to FR-029, FR-071)

```ts
createLessonSession(lesson, exercises, opts: { listeningEnabled, speakingEnabled, speechSource, withdrawnItemIds, seenLearningItemIds }): Session
// T058 implements createLessonSession(lesson, exercises); the opts are added by T079, T106, T116
// and T201 (seenLearningItemIds: items with any non-skipped recorded outcome on this device).
restoreLessonSession(lesson, exercises, state: unknown, opts?): Result<Session, 'invalidState' | 'lessonMismatch'>
// speechSource 'none' or speakingEnabled false: speaking exercises are replaced by replacementExerciseId, or skipped
session.speechUnavailable(): Session  // same effect as skipModality('speaking') for the rest of the lesson
session.next(): Exercise | null
session.newItems(exerciseId): string[]   // learning items to mark as new and show the meaning of:
  // the exercise's `introduces`, plus any item it practises that is neither in
  // seenLearningItemIds nor introduced or practised earlier in this session (the skipped-
  // introduction fallback, FR-071)
session.missedEarlier(exerciseId): boolean  // answered incorrectly earlier in this attempt, so
  // it is being retried: the runner shows the "Missed earlier" marker (FR-021; T235). Saved in
  // the attempt state as `missed`; older states read as empty.
session.submit(exerciseId, outcome): Session
  // in a lesson of kind 'jumpAhead' (FR-102) an incorrect answer leaves the queue and is recorded in
  // `missed`; nothing is re-appended, newItems() is empty and missedEarlier() is false. For kinds
  // 'review' and 'jumpAhead', createLessonSession takes opts.queue (the selected exercise IDs).
session.skipModality('listening' | 'speaking'): Session
  // listening (T106): listening exercises leave the queue (reason 'modality'); audio-dependent
  // speaking exercises are replaced in place by a presentable replacementExerciseId (reason
  // 'replaced'), or removed. Saved in skippedModalities and re-applied on restore.
session.skipExercise(exerciseId, reason: 'mediaFailure' | 'withdrawn' | 'alternative'): Session
  // 'alternative': the learner took the exercise's accessible "skip" alternative (FR-032)
session.isComplete(): boolean
session.progress(): { done: number; total: number }  // answered correctly; plus distinct queued
session.serialize(): AttemptState     // persisted after every answer
type AttemptState = { v: 1; lessonId; queue: string[]; answered: string[];
  skipped: { exerciseId; reason: 'mediaFailure' | 'withdrawn' | 'alternative' | 'modality' | 'replaced' }[];
  skippedModalities: Modality[]; position: number;
  seenItems?: string[]; missed?: string[] };      // the sync push accepts exactly these fields
```

Sessions are immutable: every method that changes state returns a new session. `submit` throws
if `exerciseId` is not the current exercise. `skipExercise` removes every queued copy of the
exercise.

## Exercise generation (FR-092, FR-095, FR-096, FR-102 to FR-104; added 2026-11-30)

Pure and deterministic, run by `tools/` when a course is generated. The device never generates
exercises: it plays what the signed pack holds.

```ts
generateExercises(args: {
  lessonId: string;
  sources: ({ kind: 'sentence'; sentence: Sentence } | { kind: 'item'; item: LearningItem })[];
  templates: { templateId: TemplateId; version: number }[];   // approved versions only
  pool: LearningItem[];                     // approved items distractors may come from
  texts: Record<ItemId, string>;            // approved, non-withdrawn items only
  clips: Record<ItemId, ItemId>;            // target text item → its approved audio item (FR-082;
                                            // added 2026-12-04, T253: listenAndType plays it)
  profiles: { target: LanguageProfile; base: LanguageProfile };
  audio: boolean;                           // false when the target bundle's tts.json provider is
                                            // "none": no listenAndType is made (FR-010, T234)
}): Result<Exercise[], GenerateError[]>

assembleUnit(args: { unit: PlanUnit; earlierUnits: PlanUnit[]; learningItems; sentences; templates; texts;
  profiles; pool; audio })
  : Result<{ lessons: Lesson[]; exercises: Exercise[]; tiles: ItemId[] }, GenerateError[]>
assembleSectionReview(args: { section; units: PlanUnit[]; questions: number; … })
  : Result<{ lesson: Lesson; exercises: Exercise[] }, GenerateError[]>   // added 2026-12-04
assembleJumpAhead(args: { section; earlierUnits; questions: number; … }): Result<{ lesson: Lesson; exercises: Exercise[] }, GenerateError[]>
type GenerateError = { code: 'TEMPLATE_NOT_APPROVED' | 'ITEM_NOT_APPROVED' | 'SENTENCE_NOT_READY'
  | 'NOT_ENOUGH_DISTRACTORS' | 'NOT_ENOUGH_SOURCES' | 'NOT_ENOUGH_RECYCLING' | 'SPEAKING_DEPENDENT'
  | 'ID_COLLISION'; … };
```

**Guarantees** (TDD, with `zz-synthetic` and a `segmentation: none` profile):

- Same inputs give byte-identical output, whatever order the inputs are listed in. There is no
  clock and no random source: every choice is keyed on a hash of stable IDs, so adding one sentence
  does not change exercises made from others in other lessons.
- Every ID an exercise references is in `texts` (or, for a clip, in `clips`). A missing one is an
  error, never a blank.
- `sources` is in teaching order: `matchPairs` groups follow it, and the output follows it, source
  by source, templates in a fixed order. Every other input (templates, pool, texts, clips) may be
  in any order (amended 2026-12-04, T253).
- Translate and speak are made from sentences and phrases; choose and listen-and-type from
  sentences and from items with a form; a `choose` has three options, the answer and two
  distractors of the same kind (for a sentence, other sentences of the lesson); a word bank adds
  at most two tiles that belong to no accepted answer (T253).
- **Exercise IDs** are `<lessonId>.<templateId>.<hash>` (data-model.md `Exercise.generated`): `hash`
  is 16 hex digits of a 64-bit hash of the source IDs, in order, and of how many times this lesson
  already used this template on those sources. Two exercises with the same ID fail generation
  (`ID_COLLISION`); they are never renamed silently.
- **Sources per template**: one sentence or one item, except `matchPairs`, whose source is a group of
  4–5 learning items of the lesson: its items in teaching order, cut into consecutive groups of 5 (a
  last group of under 4 joins the one before, or is left out if the lesson has under 4). Its source
  IDs are those item IDs in teaching order.
- **Word banks** (`wordBankToBase`, `wordBankToTarget`) are made only from a sentence with at least 3
  tiles on the side being built. Otherwise the matching `choose` template is used in the same
  direction, from the same sentence.
- With `audio: false`, no `listenAndType` is made, and no other exercise depends on hearing audio.
- A distractor is an approved item of the same kind whose text, after normalisation, is no accepted
  answer for that prompt, and whose accepted meanings share none with the prompt's.
- `assembleUnit` splits the plan's target items over its lessons in plan order. Each lesson opens
  by introducing its new items with a `choose` template, then moves from recognition to recall
  (FR-004). Each core lesson has 10–15 exercises and at least 10 that are not speaking. The result
  passes `checkCurriculum`.
- **Planned recycling** (FR-104; added 2026-12-04): after the course's first unit, `assembleUnit`
  places the unit's sentences that use its `recycledItems`, in the plan's order, across its core
  lessons so that each has at least 30% of its exercises practising an item from an earlier unit
  (`earlierUnits` tells it which items those are). It never picks recycled items itself: they come
  from the plan. When the unit's sources cannot reach 30% over its core lessons together, it returns
  `NOT_ENOUGH_RECYCLING`; a single lesson below 30% is left to `checkCurriculum`'s warning.
- **The review pool** (FR-095): `assembleUnit` adds up to 60 exercises over the unit's own items,
  covering every one, introducing nothing. Earlier units' exercises are not copied into it: the
  device takes them from installed packs (amended 2026-12-04).
- `assembleUnit` returns `NOT_ENOUGH_SOURCES` when the unit's approved, non-withdrawn sources cannot
  fill its lessons (for example after a withdrawal). It never returns a shorter unit. What happens
  next is the caller's: `soro course generate` keeps that unit's last generated files and holds its
  packs (contracts/tools-cli.md).
- `assembleSectionReview` (FR-103; added 2026-12-04) makes a pool of up to 120 exercises over every
  item the section's units introduce, at least one per item and at least `questions` that are not
  speaking exercises, introducing none.
- `assembleJumpAhead` makes a pool of up to 120 exercises over the items of every earlier unit,
  introducing none, of which at least `questions` are `readWrite` exercises, so a full test never
  depends on audio or speech (data-model.md `Lesson.kind`).
- The engine reads no language code.

## Weak items and pools (FR-095, FR-102, FR-103; added 2026-11-30, amended 2026-12-04)

```ts
rankWeakItems(history: ItemOutcomeRecord[], learningItemIds: string[]): string[]   // weakest first;
                                         // learningItemIds in course order
selectReview(args: { pool: Exercise[]; ranked: string[]; earlier: Exercise[]; earlierRanked: string[];
  count: number; attemptNo: number; playable: (e: Exercise) => boolean }): string[]   // queue IDs
selectSectionReview(args: { pool: Exercise[]; rankedByUnit: string[][]; ranked: string[];
  earlier: Exercise[]; earlierRanked: string[]; count: number; attemptNo: number; playable }): string[]
// earlier: exercises of installed packs of earlier units (core lessons and review nodes), gathered by
// the app, never introducing an item; earlierRanked = rankWeakItems over the items they practise
selectJumpAhead(args: { pool: Exercise[]; unitOf: Record<LearningItemId, UnitId>;
  completeUnits: Set<UnitId>; count: number; attemptNo: number; playable }): string[]
jumpAheadResult(state: AttemptState, rules: { passShare: number; minAnswered: number })
  : 'passed' | 'notPassed' | 'noResult'
```

- **One weak-item order** (the same as spec FR-095 and SC-034). Skipped outcomes are ignored; the
  rest are taken in HLC order. Weakest first:
  1. every item with an `incorrect` outcome, however long ago: fewest outcomes since its latest
     `incorrect` first, then more `incorrect` outcomes in all first;
  2. items with no outcomes;
  3. items never `incorrect`: those with an `acceptedWithDifferences` outcome first, fewest outcomes
     since the latest of those first; then the rest (only `correct`).

  **Among equals, the least recently practised first**: the item whose latest non-skipped outcome
  has the older HLC, then course order (the order of `learningItemIds`). An item with no outcomes
  has no latest outcome; its group is already decided. So recent outcomes weigh more than older
  ones, and an error is never forgotten by age. The result does not depend on the order of
  `history`. The same function ranks the unit's items, earlier units' items and a section's items.
- `selectReview` (amended 2026-12-04) splits `count` into two parts: `floor(0.3 × count)` from
  `earlier`, by `earlierRanked` (items from **any** earlier unit with a playable exercise there), and
  the rest from `pool`, by `ranked` (the unit's items). In each part it covers the weakest items
  first, one exercise each, then goes round again, choosing recall over recognition where both
  exist, and then the lower exercise ID. When `earlier` cannot fill its share (empty in the course's
  first unit, or when no earlier packs are installed), `pool` fills the rest, so the queue is `count`
  long whenever the pool allows; it never needs a download. The result depends only on the history
  and the set of exercises given, not on their order, so it is deterministic for the same history
  and the same installed packs.
  The unit's part is queued first, then the earlier part. The 0.3 share is a constant in the engine,
  not data. `attemptNo` only varies which exercise of an item is used. Unplayable exercises (skipped
  modality, withdrawn) are never chosen.
- `selectSectionReview` (FR-103; added 2026-12-04) returns `count` playable exercises (the spine's
  `sectionReview.questions`; 20 at launch) when the pool allows, split like `selectReview`:
  `floor(0.3 × count)` from `earlier` (installed packs of units before the section), the rest from
  `pool`, which fills any shortfall. In the pool part: first one for the weakest item of each unit
  (`rankedByUnit`, in the order those items rank in `ranked`), so every unit is covered, then the
  section's other items in `ranked` order, one exercise each, then round again. Same recall
  preference, tie-break, `attemptNo` and `playable` rules as `selectReview`.
- `selectJumpAhead` always returns `count` playable exercises (the spine's `jumpAhead.questions`; 20
  at launch). It spreads them as evenly as possible over the earlier units not yet complete, then,
  if those cannot fill it, tops it up from completed earlier units, also spread evenly. It is only
  called while an earlier unit is incomplete (FR-102).
- `jumpAheadResult` leaves skipped questions out of the share: `noResult` when fewer than
  `minAnswered` (10 at launch) were answered, else `passed` when the share answered correctly is at
  least `passShare` (0.85 at launch), else `notPassed`.

## Soro Score (FR-100; added 2026-11-30)

```ts
soroScore(args: { units: { unitId; reviewLessonId; points }[]; completed: Set<LessonId>; bands: Band[] })
  : { score: number; band: CefrLevel; completeUnits: UnitId[] }
```

Pure. Property-tested: it never decreases as `completed` grows, and is the same for merged states
in any order.

## Sync merge (FR-037, FR-045, FR-046)

```ts
merge(a: ProgressState, b: ProgressState): ProgressState
applyOps(state: ProgressState, ops: SyncOp[]): ProgressState   // ignores already-applied opIds
hlcNow(prev: Hlc, wallMs: number, deviceId: string): Hlc
```

Implemented in `engine/src/sync/hlc.ts` and `engine/src/sync/merge.ts` (T072), which import
nothing outside `engine/src/sync/`, so the backend's Deno parity test loads them directly.

- `Hlc` is the string `<wallMs:15 digits>.<counter:5 digits>.<deviceId>`; plain string order is
  clock order (wall, counter, then device ID as the tie-break), the same in Postgres with
  `COLLATE "C"`. `HLC_ZERO`, `compareHlc`, `hlcMax`, `parseHlc` and `isHlc` are exported.
  `hlcNow(prev, …)` is always greater than `prev`, whatever the wall clock does.
- `ProgressState` is `{completions, unlocks, attempts, settings, itemOutcomes}`: completions and
  unlocks map a lesson to its earliest HLC; attempts and settings hold `{state|value, hlc}` with
  last writer wins (`state: null` is a cleared attempt); item outcomes are keyed by `outcomeId`.
  `EMPTY_PROGRESS` is the identity. `NEVER_SYNCED_SETTINGS` is `['micConsent']`, dropped by the
  merge. `opToState(op)` is one op's effect, and `applyOps(s, ops) = merge(s, ⊔ opToState(op))`.
- Every op is idempotent by construction, so "ignores already-applied opIds" holds with no
  op-ID bookkeeping in the state; the server's `sync_ops_applied` only saves repeated work.

**Laws** (proved with fast-check property tests):

- The merge is commutative, associative and idempotent.
- Completions and unlocks never decrease.
- Applying the same ops more than once gives the same result as applying them once.
- The result does not depend on the order ops arrive in; per lesson the latest attempt wins,
  per key the latest setting wins, and `micConsent` never appears.
- Item outcomes form a grow-only set by `outcomeId` (T208).

`withdrawnExerciseIds(exercises, withdrawnItemIds)` lists the exercises whose `dependsOnItemIds`
include a withdrawn item; `createLessonSession` and `restoreLessonSession` skip them as
`withdrawn` when given `withdrawnItemIds` (T079).
