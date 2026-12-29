# Adding a language

For maintainers adding a target or base language to Soro. Adding a language is a data, licence and
review job, never a code change (constitution Principle I). Everything about the language lives in
one bundle, `content/languages/<code>/` (contracts/language-bundle.md). Once the bundle exists,
course content is authored as described in [the authoring guide](../curriculum/authoring.md).

Work through the steps in order. Keep each box ticked in the pull request that adds the language.

## 1. Scaffold the bundle

- [ ] Run `pnpm soro language add <code>` with a valid BCP 47 tag. Synthetic test languages use
      `zz-*` and need `--synthetic`; they are never packed for production.
- [ ] Check what it wrote. Every content type (`text`, `audio`, `image`) is on `shadow`, with a
      `created` change-log entry each. There are no validators, no resources, no speech source and
      no AI routing overrides. `docs/languages/<code>/licence-audit.md` is the empty audit.
- [ ] Run `pnpm soro language export` and commit the updated
      `backend/supabase/functions/_shared/languages.generated.json` (CI runs `--check`).

## 2. The profile and its native-speaker review

- [ ] Fill in `profile.json` (data-model.md "LanguageProfile"): script, direction, segmentation,
      the dimensions with their combining marks and value names, tone-bearing letters, input
      equivalences, speech matching parameters and the screen-reader language. Delete the `TODO`
      key. Until then `loadBundle` rejects the bundle and nothing can be packed.
- [ ] Add locale copy for every `labelKey`, `valueLabelKeys` and `unmarkedLabelKey` the profile
      names (`frontend/locales/`).
- [ ] Add a review row to `docs/launch/reviewers.md`. A native speaker reviews the profile before
      any content item in the language is approved or any non-dev pack is built. Prepare that
      review research-first, following [profile-research.md](profile-research.md).
- [ ] List the characters' names in `properNames`: the only personal names sentences may use, each
      with its plain `display` form and fully marked `spoken` form.
- [ ] Fill in `conversation`, how people talk to each other in the language, so drafted sentences
      are varied and polite. Nothing about it is in the code or the prompt. Each entry has a
      plain-words `description` (given to the drafting model) and the `forms` that show it in a
      sentence. The native speaker reviews this too:

      | Field | What to put | Yoruba's values, as an example |
      | --- | --- | --- |
      | `people` | Ways to address someone other than by name | an older woman (`mà`), an older man (`sà`); the names Tola, Kemi and Bisi come from `properNames` |
      | `timesOfDay` | The words that show the time of day | morning `káàárọ̀`, afternoon `káàsán`, evening `káalẹ́`, night `ó dàárọ̀` |
      | `registers` | Levels of respect. One speaker's line may use one only. Set `byName: false` where the person is never called by name | respectful (`byName: false`, since elders are never called by first name): `ẹ`, `mà`, `sà`, `ẹ káàárọ̀`…; familiar: `káàárọ̀`, `ǹlẹ́`… |
      | `replyRegisters` | Who answers whom, and how: a line in register `to` may be answered only in a `with` listed for it | friends return the same greeting (familiar, answered familiar); an elder who greets first is answered respectfully (familiar, answered respectful); an elder greeted respectfully answers casually, never respectfully (respectful, answered familiar) |
      | `replies` | What counts as a reply: a line with a form of `to`, answered by one with a form of `with` | `káàárọ̀` is answered with `káàárọ̀`; `ó dàbọ̀` with `ó dàbọ̀` or `ó dàárọ̀` |

      Forms are matched word by word, longest first. So where a polite form contains a familiar one
      (`ẹ káàárọ̀`, `káàárọ̀`), list both, each under its own register. Leave out a list the language
      has no use for: a language with no `replies` is not asked for exchanges, and one with no
      `conversation` is held only to its sentence target, items and names. Add forms as later units
      teach them.

- [ ] Check that the target typefaces cover every character the profile uses (the font coverage
      test fails otherwise).

## 3. The review baseline

- [ ] Set `reviewBaseline` to the standard variety that human reviewers and validators both work
      against (constitution Principle IV), and record the reviewer's agreement with it.

## 4. Licence audit for every resource (R-19)

- [ ] List every candidate corpus, dictionary, model and tool in `resources.json`, each `pending`
      with no `allowedUses`.
- [ ] Audit each one in `docs/languages/<code>/licence-audit.md`: licence, commercial use,
      share-alike, attribution, and for models their training data too.
- [ ] Only then set `audit.status` and `allowedUses`. The schema refuses `cleared` with unknown
      terms, and refuses `draftingContext` for anything non-commercial or share-alike.

## 5. Validators and their adapters

- [ ] Choose validators for each content type in `validators.json`, each naming a registered
      adapter (`tools/src/validators/registry.ts`) and only resources cleared for `validation`.
- [ ] Mark checks that are evidence only as `informational: true` with `weight: 0`.
- [ ] Never use a `testOnly` adapter (such as `stub`) outside a synthetic language. Production
      builds and `auto_with_audit` refuse them.

## 6. Speech research (R-05)

- [ ] Run the R-05 evaluation for this language: platform recognisers first, then AI
      speech-to-text through the gateway, then verification mode, on the same test set.
- [ ] Set `speech.json` `source` to the simplest source that passes SC-008 and the privacy rule.
      If none passes, leave it at `none`: speaking is not offered, and can be enabled later by
      configuration. Calibrate the profile's `speech` thresholds from the same run.

## 7. Reviewer recruitment

- [ ] Recruit native-speaker reviewers for the language and give them the reviewer role for it.
      Under `shadow` every item still needs a human approval.
- [ ] One fluent native-speaker reviewer is enough to start (for Yoruba, the project owner is
      reviewer one). Every unit needs a spot check of all its items, sentences and clips before
      release (`soro review spot-check record`; FR-097). Until a second fluent reader is found the
      first may record it, and the build warns (`docs/launch/reviewers.md`).
- [ ] Choose a text-to-speech provider and voices in a blind check that includes the language's
      minimal pairs (tone, vowel quality), and write every voice and setting into `tts.json`
      (one or more voice characters, FR-106). Record each designed voice's description and keep a
      reference clip in the private content repository (`docs/audio/voice-characters.md`).
- [ ] **Pronunciation: start with variant A** (the default since 2026-12-26; T300, T301). In
      `tts.json`, set only a `pronunciation` block with a `carrierPhrase` (a short, natural
      lead-in in the language with a pause before the word, for example Yoruba
      `"Ọ̀rọ̀ náà ni… {word}."`), `temperature` 1 and `takes` 1. No `lessonStyle`, no
      `languageCode`. Word clips are spoken in the carrier and trimmed at the pause; sentences are
      spoken whole.
- [ ] Run `soro tts experiment` with variant A for every voice on the language's minimal pairs
      and two or three sentences, and listen: each word distinct, clean cuts, natural sentences.
      Add settings **only if the language fails this listening test**, one at a time, and
      re-listen: a second take (`takes`), then a `lessonStyle` (sent only as
      `speech_metadata.style`, never in the spoken text), then a `languageCode`, then, for single
      words a voice keeps getting wrong, the per-item `speechInput` override. Record the run in
      the private content repository (`evals/tts/<code>/`).
- [ ] When the course's clips are made, review anything flagged: `NO_CLEAR_PAUSE` (a word clip
      with no pause to cut at; not drafted, so make a new take and pick the best) and
      `CLIP_TOO_LONG` (a clip far longer than its text; listen for extra speech).

## 7a. A course plan and syllabus (FR-085 to FR-089)

A new language teaches the same spine as every other course, so it needs no new curriculum design
of its own, but it does need its own **course plan** (`courses/<courseId>/plan.json`, in the private
content repository): one plan unit per spine unit, each with its stage, can-do goal and scenario in
the base language, its **syllabus** (`targetItems`, in teaching order), its `recycledItems` from
earlier units, up to 8 `keyPhraseIds` and its lesson count. The sentence target and coverage
rules are shared defaults (about 24 sentences a unit); set `sentenceRules` only to differ. The maintainer approves it section by
section (`soro plan approve`); only then can `soro draft` and `soro course generate` use it. See
[authoring.md](../curriculum/authoring.md).

## 8. The Shadow Mode baseline

- [ ] Let reviewers decide items under `shadow` with the validators running. Every decision
      records the automated verdict, the human decision and whether they agreed.
- [ ] Check the figures with `pnpm soro report agreement --language <code>`, per exact content
      type and per check.

## 9. Evidence before any move to `auto_with_audit`

A move is per content type, and never for a whole language at once. Before
`pnpm soro policy set --language <code> --type <type> --mode auto_with_audit`:

- [ ] Replace the placeholder `bar` with real values and a rationale (its own change-log entry).
- [ ] The agreement report covers at least `minSample` decisions for that exact content type, with
      agreement at least `minAgreement` and a false-approve rate at most `maxFalseApprove`.
- [ ] The evidence was gathered under the same `threshold` that would be enabled, and after the
      most recent automatic reversion, if there was one.
- [ ] At least one scoring (non-informational) validator applies to the content type, none is
      `testOnly`, and every resource they use is `cleared`.
- [ ] `auditRate` is set. Automated approval is always audited by humans.
- [ ] `pnpm soro policy lint` passes, the pull request merges, and then you run
      `pnpm soro policy publish --language <code>` with your own admin session. CI never publishes.

If audited agreement later falls below the bar, the backend reverts the content type to `shadow`
at once. Run `pnpm soro policy sync` to record the reversion in the change log. Re-enabling needs
fresh evidence gathered after the reversion.
