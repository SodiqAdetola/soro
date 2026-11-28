---

description: "Task list for the Core Learning Loop (Yoruba for English Speakers)"
---

# Tasks: Core Learning Loop (Yoruba for English Speakers)

**Input**: Design documents from `specs/001-core-learning-loop/`. These are [plan.md](./plan.md),
[spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/](./contracts/) and [quickstart.md](./quickstart.md).

**Tests**: Tests are **required**.

- Constitution Principle VII makes strict test-first development (TDD) mandatory for the core
  engine. That covers profile loading, answer validation and classification, NFC, the AI safety
  and review gate, and offline sync and merge. These tests MUST also run against the synthetic
  test language.
- All other production code MUST ship with tests.
- Test tasks marked **(TDD)** MUST be written first and seen to fail before their implementation
  task begins.

**Organization**: Tasks are grouped by user story. The phases run in this order:

1. Setup and first spikes
2. Foundational
3. US1 (P1)
4. US4 (P2)
5. US5 (P2)
6. US2 (P2)
7. US3 (P3)
8. Content pipeline and AI layer (cross-story; can run in parallel from Phase 3)
9. Usage data and crash reporting (cross-cutting)
10. Polish and launch gates

**Citations**: Constraints live in [data-model.md](./data-model.md), cited as
`data-model.md Entity.field`, and in the contracts. Tasks cite them rather than repeating them.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: The task can run in parallel with others: it touches different files and has no
  dependency on unfinished tasks.
- **[Story]**: The user story the task belongs to: US1, US2, US3, US4 or US5.

## Path conventions

The project is a monorepo, per plan.md. The packages are `engine/`, `content-schema/`, `ai/`,
`backend/`, `frontend/`, `tools/` and `evals/`. Data lives in `content/`.

---

## Phase 1: Setup and first spikes

**Purpose**: initialise the workspace and CI, and run the two spikes the rest of the plan depends
on (plan.md Phasing step 0).

**Repository state** (checked 2026-11-28):
- The git repository exists, with `origin` at `github.com/SodiqAdetola/soro`.
- The feature branch `001-core-learning-loop` exists, is pushed and tracks
  `origin/001-core-learning-loop`.
- All spec, plan, research and task documents are committed on it.
- All implementation work happens on this branch and merges to `main` through a pull request
  (constitution v1.1.0 Workflow).

- [x] T001 The feature branch `001-core-learning-loop` exists and is pushed to origin, with the
  `specs/001-core-learning-loop/` documents committed. Already done; nothing to do.
- [X] T002 Create the root workspace files on `001-core-learning-loop`: `package.json` (engines:
  Node 24, pnpm 9), `pnpm-workspace.yaml` (listing `engine`, `content-schema`, `ai`, `backend`,
  `frontend`, `tools`, `evals`) and `.nvmrc`. Then create `tsconfig.base.json` with `strict: true`,
  `noUncheckedIndexedAccess`, ES2022 modules and per-package project references. Create the stubs `engine/tsconfig.json`,
  `content-schema/tsconfig.json`, `ai/tsconfig.json`, `tools/tsconfig.json` and
  `evals/tsconfig.json`.
- [X] T003 [P] Configure ESLint (flat config) and Prettier in `eslint.config.js` and
  `.prettierrc`. Add `no-restricted-imports` rules from the plan's Structure decision:
  - `engine/` may import nothing outside the ECMAScript standard library and `content-schema`;
  - only `backend/` and `tools/` may import `ai/` provider adapters;
  - `frontend/` may import types only from `ai/interfaces`.
- [X] T004 [P] Create the Vitest workspace in `vitest.config.ts` (`test.projects`; Vitest 4 removed
  `vitest.workspace.ts`), with projects for `engine`,
  `content-schema`, `ai` and `tools`. Add a fast-check dev dependency to `engine/package.json`.
- [X] T005 [P] Add root scripts `typecheck`, `lint`, `test`, `a11y` and `soro` (which runs the
  `tools` CLI) in `package.json`.
- [X] T006 Create the CI workflow in `.github/workflows/ci.yml`. On every pull request it runs
  `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm a11y`. It also runs secret scanning
  (gitleaks) and sets `AI_LIVE=0`, as constitution v1.1.0 Workflow requires. The
  `pnpm soro content verify` step is added by T034, once the command exists (decided 2026-11-28:
  no stubbed safety gate).
- [X] T007 [P] Create `.github/workflows/e2e.yml` (nightly and on dispatch; a Maestro Android
  emulator job, a stub until R-10) and `.github/workflows/evals.yml` (`workflow_dispatch` only).
- [X] T008 [P] Document the branch protection for `main` (a pull request is required, all CI checks
  must pass, no direct pushes) and apply it with `gh api`. Record the settings in
  `docs/dev/branch-protection.md`.
- [X] T009 [P] Create `docs/launch/reviewers.md` to track the launch-critical recruitment of 2–3
  Standard Yoruba native-speaker reviewers (plan.md Phasing). Include the selection criteria, the
  contract, the reviewer IDs used in `content_review_events.actor_id`, and the onboarding status.
  The reviewers are needed for R-12, R-13 and all content approval.
- [X] T010 **SPIKE R-04**: create a Hermes test harness in `engine/tests/hermes/` that runs the
  engine test suite inside Hermes (an Expo dev build test runner or the `hermes` CLI). Verify
  `String.prototype.normalize` NFC/NFD for Yoruba combining sequences, for example ọ́ = ọ +
  U+0301. Record the result in `specs/001-core-learning-loop/research.md` R-04.
- [X] T011 **SPIKE R-02**: create a throwaway prototype in `spikes/r02-supabase-linking/` covering:
  - anonymous sign-in, then writing a progress row, then linking email with a one-time code, while
    keeping the same `user.id`;
  - Google and Apple `linkIdentity()`;
  - signing in to an existing account and merging anonymous progress into it.

  Record the outcome and any workaround (a server-side link Edge Function, or switching to
  Firebase) in research.md R-02. Confirm or revise the A3 backend decision.
- [X] T012 **SPIKE R-01**: create a blank Expo app in `frontend/` with the planned modules, and pin
  the Expo SDK version in `frontend/package.json`. Record the current Expo SDK's minimum OS
  versions (iOS 16.4+, Android 7+) in research.md R-01. List which planned modules run in Expo Go
  and which need an Expo development build (`expo-dev-client`), and run the app on the
  developer's iPhone 15 in Expo Go. There is no installed-size limit (FR-058).

- [X] T153 [P] Run `pnpm test:hermes` in CI only when `engine/` changes, in
  `.github/workflows/hermes.yml`. Cache the Hermes binary built by
  `engine/tests/hermes/build-hermes.sh`, keyed on the Hermes tag and the build script. On Linux
  this exercises Hermes's ICU backend, so it complements, and does not replace, the device checks
  (research R-04).

**Checkpoint**: CI runs on every pull request. Hermes NFC is confirmed. The backend choice is
confirmed (or changed) before Phase 2 backend work.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: shared schemas, the engine core, the content safety gate (pack signing and
verification), the app shell, i18n, the design system and the backend skeleton.

**⚠️ CRITICAL**: no user story work can begin until this phase is complete.

### content-schema (shared types and validation)

- [X] T013 [P] Create zod schemas and exported types for LanguageProfile in
  `content-schema/src/profile.ts`. Cover data-model.md `LanguageProfile.languageCode`,
  `.version`, `.script`, `.direction`, `.segmentation`, `.dimensions[]`, `.dimensions[].kind`,
  `.dimensions[].marks`, `.dimensions[].toneBearing`, `.inputEquivalences[]`, `.speech`,
  `.reviewBaseline` and `.screenReaderLang`. Add tests in
  `content-schema/tests/profile.test.ts`.
- [X] T014 [P] Create zod schemas for Course, Unit and Lesson in `content-schema/src/course.ts`.
  Cover data-model.md `Course.courseId`, `Unit.stage` and `Lesson.exerciseIds` (10–15 exercises).
  Add tests in `content-schema/tests/course.test.ts`.
- [X] T015 [P] Create a zod schema for Exercise in `content-schema/src/exercise.ts`. Cover
  data-model.md `Exercise.type` (14 types), `.direction`, `.modality`, `.accepted` (at least
  one), `.strictness`, `.accessibleAlternative` (required for listening), `.speech`,
  `.replacementExerciseId` (required for `listenRepeat` and `dialogueRespond`) and
  `.dependsOnItemIds`. Add tests in `content-schema/tests/exercise.test.ts`.
- [X] T016 [P] Create a zod schema for ContentItem in `content-schema/src/item.ts`. Cover
  data-model.md `ContentItem.kind`, `.text` (an NFC refinement), `.version`, `.provenance`,
  `.review` (the status enum follows the review state machine) and `.withdrawn`. Add tests in
  `content-schema/tests/item.test.ts`.
- [X] T017 [P] Create zod schemas for the pack manifest and course configuration in
  `content-schema/src/pack.ts`. Cover data-model.md `LessonPack` (the manifest fields `files[]` and
  `items[]`, where `items[].status` must be `approved`) and the speech-routing `source` enum, per
  contracts/lesson-pack.md. Add tests in `content-schema/tests/pack.test.ts`.
- [X] T018 [P] Create a zod schema for RegionalAgePolicy in `content-schema/src/policy.ts`. Cover
  data-model.md `RegionalAgePolicy.countries` and `.default`, with a test in
  `content-schema/tests/policy.test.ts`.
- [X] T019 [P] Add a JSON Schema export script in `content-schema/scripts/export-json-schema.ts`.
  It writes `content-schema/dist/schemas/*.json`.

### Language profiles (data)

- [X] T020 [P] Create the synthetic test profile `content/profiles/zz-synthetic.json`. It must
  differ from Yoruba on every axis: non-Latin script, `direction: rtl`, `segmentation: none`, and
  two invented dimensions, of kinds `length` and `custom`, with their own combining marks. It must
  validate against T013.
- [X] T021 [P] Create the Yoruba profile `content/profiles/yo.json`, following spec FR-050:
  - Latin script, LTR, space-delimited;
  - tone dimension: acute U+0301 for high, grave U+0300 for low, `unmarkedValue: "mid"`;
  - `toneBearing`: the vowels `a e ẹ i o ọ u` and the syllabic nasals `n m`;
  - underdot/letter dimension: U+0323 on ọ, ẹ and ṣ;
  - `inputEquivalences`: o→ọ, e→ẹ, s→ṣ;
  - `speech.stripDimensions: ["tone"]`;
  - `reviewBaseline: "Standard Yoruba"`;
  - `screenReaderLang: "yo"`.

  Have it reviewed by a native-speaker reviewer (T009). The engineering work is done here; the
  review itself is tracked separately as T159 (decided 2026-11-28).
- [ ] T159 **Native-speaker review of `content/profiles/yo.json`**: the tone inventory, the marks,
  the input equivalences and the review baseline. Track it in `docs/launch/reviewers.md`. It
  depends on recruiting a reviewer (T009). **Blocking**: it MUST be completed before any content
  item is approved (T131 `soro review decide` on real items, T137) and before any non-dev pack is
  built or published (`soro pack build --env prod` in T033, T133, T137).

### engine core (TDD, Principle VII)

- [X] T022 [P] **(TDD)** Write property tests in `engine/tests/property/normalize.test.ts` (with
  fast-check): NFC is idempotent; NFD input gives the same NFC output; output is unchanged for
  strings that are already NFC. Include Yoruba combining sequences and `zz-synthetic` marks.
- [X] T023 [P] **(TDD)** Write tests in `engine/tests/unit/profile.test.ts` and
  `engine/tests/synthetic/profile.test.ts`: `loadProfile` accepts `yo.json` and
  `zz-synthetic.json`, rejects invalid profiles with typed `ProfileError[]`, and makes no
  language-code literal checks.
- [X] T024 [P] **(TDD)** Write tests in `engine/tests/unit/tokenize.test.ts` and
  `engine/tests/synthetic/tokenize.test.ts`. Cover space segmentation for `yo` and `none`
  segmentation (character tokens) for `zz-synthetic`, following data-model.md
  `LanguageProfile.segmentation`. The engine must never assume spaces.
- [X] T025 Implement `normalize` in `engine/src/normalize/index.ts`, so that T022 passes.
- [X] T154 [P] **(TDD)** Write tests in `engine/tests/unit/self-check.test.ts` for the engine
  start-up self-check (research R-04):
  - `checkPlatform()` passes when known decomposed Yoruba strings normalise to their composed
    forms (for example `'o\u0323\u0301'` → `'\u1ECD\u0301'`, `'s\u0323'` → `'\u1E63'`), and
    when canonical reordering works;
  - it fails, with a typed reason, when `String.prototype.normalize` is broken. Simulate this by
    stubbing `normalize` to return its input unchanged (Hermes's Unicode-Lite behaviour) and to
    throw;
  - after a failed check, every validation entry point returns a typed `ENGINE_UNAVAILABLE` error
    and never returns a grade or classification;
  - the tests also run in the Hermes harness (`pnpm test:hermes`).
- [X] T155 Implement the self-check in `engine/src/normalize/self-check.ts` and gate the
  validation entry points on it, so that T154 passes. It depends on T025. Add the
  `ENGINE_UNAVAILABLE` result to contracts/engine-api.md. The check uses only the ECMAScript
  standard library (research A2). If the pre-release Android check (T158) finds Android
  normalisation faulty, the fallback is a pure-JS NFC implementation vendored into
  `engine/src/normalize/` as plain ECMAScript, which keeps the engine's dependency rule.
- [X] T026 Implement `loadProfile` in `engine/src/profile/index.ts`, using content-schema
  validation, so that T023 passes (contracts/engine-api.md Profiles).
- [X] T027 Implement `tokenize` in `engine/src/tokenize/index.ts`, with `space`, `none` and
  `custom` strategies selected by the profile, so that T024 passes.
- [X] T028 [P] Add a lint test in `engine/tests/unit/no-language-literals.test.ts` that fails if any
  file under `engine/src/` contains a language code literal (`"yo"`, `'yo'` or a BCP 47 pattern).
  This enforces Principle I.

### Content safety gate: pack signing and verification (TDD, Principle IV)

- [X] T029 **R-16**: decide on the Ed25519 release-key management and document it in
  `docs/dev/content-signing.md`. Cover where the key lives (a GitHub Actions secret or a KMS), its
  `releaseKeyId`, the rotation procedure, and how the app trusts more than one public key.
- [X] T030 [P] **(TDD)** Write tests in `content-schema/tests/pack-verify.test.ts` for
  `verifyPack(manifest, sig, files, trustedKeys, withdrawnItemIds)`. It must reject:
  - a bad signature;
  - an unknown key;
  - a hash mismatch;
  - any item whose `status` is not approved.

  It must also mark exercises that depend on withdrawn items
  (contracts/lesson-pack.md "Rules the device enforces", items 1–3).
- [X] T031 Implement `verifyPack` with pure-JS Ed25519 and SHA-256 in
  `content-schema/src/pack-verify.ts`, so that T030 passes.
- [X] T032 [P] **(TDD)** Write tests in `tools/tests/pack-build.test.ts` for each build-time
  failure listed in contracts/lesson-pack.md "Build-time rules":
  - an item that is not approved, or is withdrawn (data-model.md `ContentItem.review`,
    `ContentItem.withdrawn`);
  - text that is not NFC (data-model.md `ContentItem.text`);
  - an exercise count outside 10–15 (data-model.md `Lesson.exerciseIds`);
  - a listening exercise without an alternative (data-model.md `Exercise.accessibleAlternative`);
  - a pack over 3 MB, with a warning above 2.5 MB;
  - an item with no provenance (data-model.md `ContentItem.provenance`);
  - an audio-dependent speaking exercise with no replacement, or with a replacement that depends
    on audio (data-model.md `Exercise.replacementExerciseId`);
  - a unit whose exercise mix doesn't follow its stage produces a warning, not a failure
    (data-model.md `Unit.stage`; FR-004).
- [X] T033 Implement `soro pack build --course <id>` in `tools/src/commands/pack-build.ts`. It
  writes `<packId>@<version>/` with `manifest.json`, `manifest.sig` (canonical JSON, RFC 8785),
  `lesson.json` and content-addressed `media/`, plus `course-config.json` carrying the speech
  routing copied from `ai/config/routing.json` (research A11). It applies every build rule in
  contracts/lesson-pack.md, including the stage-mix warning (FR-004) and the replacement rule for
  audio-dependent speaking exercises. T032 must pass.
- [X] T034 Implement `soro content verify` in `tools/src/commands/content-verify.ts`. It re-checks
  every built pack with `verifyPack` and the size limits, and exits non-zero on failure. Add the
  blocking `pnpm soro content verify` step to `.github/workflows/ci.yml` (deferred from T006).
- [X] T035 [P] Create the CLI entry point and command router, with `--json` output and non-zero
  exits on failure, in `tools/src/cli.ts` (contracts/tools-cli.md).

### Dev fixtures (never shipped)

- [X] T036 [P] Create the dev and test fixture course in `content/fixtures/yo-from-en-dev/`. It has
  one unit with two lessons and 12 exercises each, covering every reading/writing type, marked
  `approved` by a fixture reviewer `fixture-reviewer`. Fixtures use made-up or test sentences,
  never real launch content (which lives in the private content repository, T157). State this in
  `content/fixtures/README.md`. The pack builder must refuse to publish
  fixtures to production (a guard in T033: `--env prod` rejects anything under
  `content/fixtures/`).
- [X] T037 [P] Create the matching synthetic fixture course in
  `content/fixtures/zz-synthetic-dev/`, built from `zz-synthetic.json` and used by the engine and
  e2e synthetic tests.

### Frontend shell

- [X] T038 Scaffold the Expo app in `frontend/` using the SDK pinned in T012: TypeScript strict,
  `expo-router`, the New Architecture and Hermes. Use `jest-expo` with React Native Testing
  Library (`frontend/jest.config.ts`). Keep the Expo SDK's default iOS deployment target and
  Android minSdk (iOS 16.4+, Android 7+ for SDK 58), and do not raise them (spec FR-001, FR-057).
  Add `expo-dev-client` for the native features that Expo Go cannot run (research A4).
- [X] T156 Run the engine self-check (T155) once at app start-up in
  `frontend/src/lesson/engineGuard.ts`. If it fails, the app fails closed: it refuses to validate
  answers, shows a full-screen error from locale strings (`frontend/locales/en/errors.json`) with
  a screen-reader label, and sends a crash report once crash reporting exists (T142). It must
  never grade an answer while the check is failing. Add RNTL tests in
  `frontend/tests/components/engineGuard.test.tsx` covering the passing and failing check. This
  depends on T038, T039 and T155.
- [X] T039 [P] **R-11**: evaluate i18next with ICU against FormatJS on Hermes, including
  `Intl.PluralRules` support or a polyfill and the bundle cost. Record the result in research.md
  R-11, then set up the chosen library in `frontend/src/i18n/index.ts`, with
  `frontend/locales/en/common.json`.
- [X] T040 [P] Add a locale lint in `tools/src/commands/locales-lint.ts`. It checks for missing
  keys and valid ICU syntax, and is wired into `pnpm lint`. Add an ESLint rule that bans string
  literals in JSX under `frontend/` (Principle V). Add tests in
  `tools/tests/locales-lint.test.ts` (a missing key, invalid ICU, and valid files pass).
- [X] T041 [P] Add an RTL pseudo-locale (`frontend/locales/qps-rtl/`) and a test helper in
  `frontend/tests/helpers/render-rtl.tsx`. Every screen test also renders in RTL.
- [X] T042 [P] Create design tokens (colour, type scale, spacing, radius, motion) in
  `frontend/src/ui/tokens.ts`. Add a WCAG 2.2 AA contrast check script,
  `tools/src/commands/a11y-contrast.ts`, wired into `pnpm a11y` (Principle X). Add tests in
  `tools/tests/a11y-contrast.test.ts` (failing and passing token pairs at AA thresholds).
- [X] T043 [P] Create shared UI components in `frontend/src/ui/`:
  - `Button` (at least 44×44 pt);
  - `Text` (supports dynamic type);
  - `TargetText`, which sets the accessibility language from data-model.md
    `LanguageProfile.screenReaderLang` and never strips diacritics (FR-011, FR-030);
  - `StatusBadge`, which shows state as text and an icon, never colour alone (FR-031);
  - `ProgressBar`.

  Add component tests in `frontend/tests/components/ui.test.tsx`, including role and label
  checks.
- [X] T044 [P] Add `eslint-plugin-react-native-a11y` to the ESLint config for `frontend/`, and an
  RNTL helper `expectAccessible(screen)` in `frontend/tests/helpers/a11y.ts`. The helper asserts
  that every pressable element has a role and a label.
- [X] T045 **Depends on T046** (the SQLite `settings` table). Create the settings screen shell in
  `frontend/app/settings/index.tsx`. It has a
  section registry that later tasks extend (downloads, account, listening, speaking, learning
  events, privacy), and reads and writes the data-model.md device table `settings`. Copy lives in
  `frontend/locales/en/settings.json`. Add a test in
  `frontend/tests/components/settings.test.tsx` (sections render, values persist, RTL, a11y).
- [X] T046 Create the local SQLite database and migrations runner in `frontend/src/db/index.ts`
  and `frontend/src/db/migrations/001_init.sql`. Cover the data-model.md device tables
  `identity`, `age_screen`, `completions`, `unlocks`, `attempts`, `settings`, `sync_outbox`,
  `event_outbox`, `packs`, `withdrawn_items` and `content_cursor`. Add tests in
  `frontend/tests/db/migrations.test.ts`.
- [X] T047 [P] Create a pack reader in `frontend/src/packs/reader.ts`. It loads an installed pack
  through `verifyPack` (T031), refuses any pack that fails verification, and exposes the lesson,
  exercises and items. The app ships with trusted public keys in
  `frontend/src/packs/trusted-keys.ts`. Add tests in `frontend/tests/packs/reader.test.ts`.

### Backend skeleton

- [X] T048 Initialise the Supabase project in `backend/supabase/` (`config.toml` with the London
  or EU region noted; Supabase CLI 3.4 generates `config.jsonc`, which is used instead). Create the first migration
  `backend/supabase/migrations/0001_roles.sql`, with a role helper `auth_role()` that reads
  `app_metadata.role` (learner, reviewer, admin) and an RLS convention.
- [X] T049 [P] Set up the pgTAP test harness in `backend/tests/pgtap/`, run by
  `pnpm --filter backend test` against `supabase start`. Also set up the Deno test harness for
  Edge Functions in `backend/tests/functions/`.
- [X] T050 [P] Create a shared Edge Function module in `backend/supabase/functions/_shared/`
  containing:
  - the error model `{error:{code, messageKey}}`, with codes per contracts/backend-api.md "Error
    model";
  - JWT and role extraction;
  - zod input validation.

  Add tests in `backend/tests/functions/shared.test.ts`.
- [X] T051 Create the migration `backend/supabase/migrations/0002_ai_usage.sql` for data-model.md
  tables `ai_calls` and `ai_budgets`, with admin-only RLS and no learner audio or text columns.
  Add pgTAP tests in `backend/tests/pgtap/ai-usage.test.sql`. This is created before the AI
  gateway (T121) and the review migration (T128).

**Checkpoint**: the schemas, engine core, pack gate, app shell and backend skeleton are ready.
User stories can begin.

---

## Phase 3: User Story 1 — complete a reading/writing lesson with dimension-aware feedback (Priority: P1) 🎯 MVP

**Goal**: a learner picks the Yoruba course and completes a reading/writing lesson. They get
immediate feedback broken down by dimension and by word, missed exercises reappear, and the next
lesson unlocks. Progress is local only.

**Independent Test**: load the dev fixture course (T036) and complete a lesson using only
reading/writing exercises. Check feedback for correct, accepted-with-differences and incorrect
answers, check that missed exercises reappear, and check that the next lesson unlocks
(spec User Story 1; quickstart scenarios 3–4).

### Tests for User Story 1 (engine tests are TDD and must fail first)

- [ ] T052 [P] [US1] **(TDD)** Write classification tests in
  `engine/tests/unit/validate-yo.test.ts`, covering spec User Story 1 scenarios 2–4 and the edge
  cases:
  - "omo" for "Ọmọ" under the typed lenient default gives `acceptedWithDifferences` with an
    underdot difference;
  - "ọkọ" for "ọkọ̀" with tone strict gives `incorrect`, with a tone difference only;
  - a mark on the wrong vowel counts as tone;
  - syllabic nasals carry tone;
  - an unmarked mid tone in lenient mode is accepted (the FR-017 note);
  - capitalisation and punctuation are ignored (FR-020);
  - `wordsWithDifferences` lists every affected word (FR-016);
  - an exercise with several accepted answers accepts any of them, and feedback uses the closest
    one as the correct form (data-model.md `Exercise.accepted`; FR-019).
- [ ] T053 [P] [US1] **(TDD)** Write property and synthetic tests in
  `engine/tests/property/validate.test.ts` and `engine/tests/synthetic/validate.test.ts`.
  Classification must be identical for NFC and NFD input, report only dimensions the profile
  declares, and include the `zz-synthetic` `length` and `custom` dimensions. Every
  `acceptedWithDifferences` result must carry a non-empty `differences` list
  (contracts/engine-api.md guarantees).
- [ ] T054 [P] [US1] **(TDD)** Write a strictness-defaults test in
  `engine/tests/unit/strictness-defaults.test.ts`. Typed exercise types default to `lenient` for
  tone and underdot at every stage. Tiles, choice and matching default to `strict`. An
  author-set value overrides the default (data-model.md `Exercise.strictness`, spec FR-017).
- [ ] T055 [P] [US1] **(TDD)** Write lesson session tests in `engine/tests/unit/session.test.ts`
  and `engine/tests/synthetic/session.test.ts`:
  - an incorrect answer is re-queued;
  - `acceptedWithDifferences` counts as correct (FR-021);
  - skipping because of a media failure removes the exercise (Assumptions);
  - fewer exercises than the minimum still completes (FR-029);
  - `serialize` and restore give the same state.

  The state machine is in data-model.md, "Lesson attempt state machine".

### Implementation for User Story 1

- [ ] T056 [US1] Implement `validateAnswer` (diffing per dimension and per word, lenient
  equivalences, unmarked-tone handling) in `engine/src/validate/index.ts` and
  `engine/src/classify/index.ts`, so that T052 and T053 pass.
- [ ] T057 [US1] Implement strictness resolution (the author-set value, then the FR-017 default by
  exercise type) in `engine/src/validate/strictness.ts`, so that T054 passes.
- [ ] T058 [US1] Implement `createLessonSession` and its `next`, `submit`, `skipExercise`,
  `isComplete` and `serialize` methods in `engine/src/session/index.ts`, so that T055 passes.
- [ ] T059 [P] [US1] Create the course and unit list screen in `frontend/app/course/index.tsx`.
  Units appear in order, and only the first lesson is unlocked for a new learner (FR-005). Copy
  lives in `frontend/locales/en/course.json`. Add a test in
  `frontend/tests/components/course-screen.test.tsx`.
- [ ] T060 [P] [US1] Create exercise components in `frontend/src/exercises/`: `WordBankBuild`,
  `TypeTranslation`, `TypeMissingWord`, `SelectMissingWord`, `ChooseTranslation`, `MatchPicture`
  and `MatchPairs` (FR-006). Every target text uses `TargetText`. Add component tests in
  `frontend/tests/components/exercises/*.test.tsx`, covering the RTL render and accessibility
  roles.
- [ ] T061 [US1] Create the lesson runner screen in `frontend/app/lesson/[lessonId].tsx`. It
  drives the engine session, writes `attempts` to SQLite after every answer (FR-036), and resumes
  from the saved state. Each saved answer follows the data-model.md "Answer attempt" shape:
  `input.kind` (typed, tiles, selected or spoken), `outcome`, `differences[].wordIndex` and
  `differences[].dimensionId`. The recording is never stored. Add a test in `frontend/tests/components/lesson-runner.test.tsx`.
- [ ] T062 [US1] Create the feedback panel in `frontend/src/lesson/Feedback.tsx`:
  - it shows correct, accepted-with-differences or incorrect (FR-015);
  - each dimension gets its own heading (FR-016);
  - affected words and characters are marked with an icon and text, not colour alone (FR-031);
  - the correct form is always shown (FR-018);
  - it includes a screen-reader description such as "missing high tone on the second vowel"
    (FR-030).

  Copy lives in `frontend/locales/en/feedback.json`. Add a test in
  `frontend/tests/components/feedback.test.tsx`.
- [ ] T063 [US1] Create the lesson completion screen in `frontend/app/lesson/complete.tsx`: a brief
  celebration with motion that respects reduce-motion (FR-053). It writes `completions` and
  `unlocks` to SQLite. Add a test in `frontend/tests/components/complete.test.tsx`.
- [ ] T064 [P] [US1] Create a local progress repository in `frontend/src/sync/local-progress.ts`.
  Cover data-model.md device tables `completions`, `unlocks` and `attempts`: grow-only writes, and
  replaying a completed lesson is allowed (FR-005). Add a test in
  `frontend/tests/sync/local-progress.test.ts`.
- [ ] T065 [US1] Create a dev-only pack seed in `frontend/src/packs/dev-seed.ts`. A script,
  `frontend/scripts/build-dev-seed.ts`, runs `pnpm soro pack build --course yo-from-en-dev --env
  dev` and bundles the output as dev-build assets. On first launch of a dev build, the seed
  installs the packs through the same `verifyPack` signature and approval checks as real packs
  (T031, T047). A dev signing key is trusted **only** in dev builds. The seed module and dev key
  MUST be excluded from production builds through `frontend/app.config.ts`. Add tests in
  `frontend/tests/packs/dev-seed.test.ts`, covering that a tampered seed pack is refused and that
  the production configuration contains neither the seed nor the dev key.
- [ ] T066 [US1] Write the Maestro flow `frontend/tests/e2e/us1-lesson.yaml`, following quickstart
  scenarios 3–4 against the dev fixture course installed by the dev seed (T065).

**Checkpoint**: User Story 1 works end to end on the device with local progress. This is the MVP
demo.

---

## Phase 4: User Story 4 — learn fully offline without losing progress (Priority: P2)

**Goal**: download lessons atomically and resumably, complete them offline, and never lose
progress. Corrections and withdrawals reach downloaded lessons, and learners can delete
downloads.

**Independent Test**: download a unit, switch to airplane mode, complete lessons, force-quit
mid-lesson and resume, then reconnect. Correct one item and withdraw another, and check that both
changes arrive. Delete the download and check that progress is intact (quickstart scenarios 5–8).

### Tests for User Story 4 (merge tests are TDD)

- [ ] T067 [P] [US4] **(TDD)** Write merge-law property tests in
  `engine/tests/property/sync-merge.test.ts`. The merge must be commutative, associative and
  idempotent. Completions and unlocks must never decrease. Applying the same ops more than once
  gives the same result as applying them once. In-progress attempts use HLC last-writer-wins
  with the `deviceId` tie-break. Settings use per-key last-writer-wins, and `micConsent` is never
  merged (contracts/engine-api.md "Sync merge"; data-model.md `lesson_attempts.hlc`,
  `learner_settings.key`).
- [ ] T068 [P] [US4] **(TDD)** Write HLC tests in `engine/tests/unit/hlc.test.ts`: the clock is
  monotonic under wall-clock skew and regression, and ordering is deterministic.
- [ ] T069 [P] [US4] **R-06**: build a prototype in `spikes/r06-resumable-download/` that tests
  resumable, Range-based downloads with the current `expo-file-system` against Supabase Storage,
  including killing the app at 50%. Record the result in research.md R-06.
- [ ] T070 [P] [US4] Write pack manager tests in `frontend/tests/packs/manager.test.ts`:
  - staging, then verify, then rename, then install (FR-038);
  - resume without re-fetching bytes (FR-060, SC-020);
  - a storage-full failure is clean;
  - deleting a download keeps progress (FR-039);
  - Wi-Fi-only blocks mobile-data downloads (FR-059).
- [ ] T071 [P] [US4] Write pgTAP tests in `backend/tests/pgtap/sync.test.sql` and
  `backend/tests/pgtap/content-updates.test.sql`. A learner can read and write only their own
  progress rows. `sync_push` is idempotent by `op_id` (data-model.md `sync_ops_applied.op_id`).
  `content_updates` returns revisions after a given cursor.

### Implementation for User Story 4

- [ ] T072 [US4] Implement `hlcNow`, `merge` and `applyOps` in `engine/src/sync/hlc.ts` and
  `engine/src/sync/merge.ts`, so that T067 and T068 pass.
- [ ] T073 [US4] Create the server migration `backend/supabase/migrations/0003_progress.sql`. It
  covers data-model.md tables `lesson_completions`, `lesson_unlocks`, `lesson_attempts`
  (including data-model.md `lesson_attempts.hlc` and `device_id` for last-writer-wins),
  `learner_settings` and `sync_ops_applied` (data-model.md `sync_ops_applied.op_id` as the
  UUIDv7 primary key that makes sync idempotent). RLS is limited to the owner, and a 30-day prune
  job runs for `sync_ops_applied` (`pg_cron`).
- [ ] T074 [US4] Implement the `sync_push` and `sync_pull` RPCs in
  `backend/supabase/migrations/0004_sync_rpc.sql`, following contracts/backend-api.md "Sync".
  They are idempotent by `opId` and have the same semantics as the engine merge. A Deno test in
  `backend/tests/functions/sync-parity.test.ts` checks parity with the engine merge.
- [ ] T075 [US4] Create the server migration `backend/supabase/migrations/0005_content.sql`. It
  covers data-model.md tables `packs` (with `bytes`) and `content_revisions` (with `action` limited
  to corrected or withdrawn), plus the `list_packs` and `content_updates` RPCs from
  contracts/backend-api.md "Content delivery".
- [ ] T076 [US4] Implement the `pack-download-url` Edge Function in
  `backend/supabase/functions/pack-download-url/index.ts`. It returns short-lived signed URLs for
  each file, and Range requests must be honoured. Add a test in
  `backend/tests/functions/pack-download-url.test.ts`.
- [ ] T077 [US4] Implement the pack manager in `frontend/src/packs/manager.ts`:
  - it shows `totalBytes` before download (FR-059);
  - it downloads into `packs/.staging/` with Range resume;
  - it verifies, then installs atomically (contracts/lesson-pack.md rules 1–5);
  - it fetches only changed files (FR-060);
  - it respects the data-model.md device setting `settings.wifiOnly`.

  T070 must pass.
- [ ] T078 [US4] Implement the content update client in `frontend/src/packs/updates.ts`:
  - on reconnect it calls `content_updates` from data-model.md `content_cursor.last_revision`;
  - it applies withdrawals to data-model.md `withdrawn_items` immediately, even on mobile data;
  - it queues corrected files for the next download under Wi-Fi-only (research A7; FR-013).

  Add a test in `frontend/tests/packs/updates.test.ts`.
- [ ] T079 [US4] Extend the engine session to exclude exercises whose `dependsOnItemIds` intersect
  the withdrawn items, treating them as skipped. This is in `engine/src/session/withdrawn.ts`
  (data-model.md `Exercise.dependsOnItemIds`), with a TDD test in
  `engine/tests/unit/session-withdrawn.test.ts` written first.
- [ ] T080 [US4] Implement the sync client in `frontend/src/sync/client.ts`:
  - it appends ops to data-model.md `sync_outbox` (with `op_id` as UUIDv7);
  - it pushes and pulls on reconnect, on app start, on return to the foreground, and every 60
    seconds while the app is open (no Realtime), which meets SC-014;
  - it merges with the engine;
  - it retries until acknowledged, so nothing is lost.

  Add a test in `frontend/tests/sync/client.test.ts`.
- [ ] T081 [P] [US4] Create the downloads UI in `frontend/app/downloads/index.tsx`. It shows the
  size before download, an "available offline" indicator, and a delete action. It also adds a
  Wi-Fi-only toggle to the settings shell (T045). Copy lives in `frontend/locales/en/downloads.json`. Add a test in
  `frontend/tests/components/downloads.test.tsx`.
- [ ] T082 [US4] Wire offline behaviour into the lesson runner (T061). Opening a lesson that is not
  downloaded while offline shows a "needs download" message. Resuming after a force-quit continues
  from data-model.md `attempts.state`.
- [ ] T083 [US4] Write the Maestro flows `frontend/tests/e2e/us4-offline.yaml`,
  `us4-resume-download.yaml`, `us4-withdraw-correct.yaml` and `us4-delete-download.yaml`,
  following quickstart scenarios 5–8.

**Checkpoint**: lessons work fully offline. Sync is deterministic and never loses progress.
Withdrawals and corrections reach the device.

---

## Phase 5: User Story 5 — start without signing up, then protect progress with an account (Priority: P2)

**Goal**: a neutral age screen, then an anonymous identity that syncs to Soro. Learners get
neutral account invitations and can sign up with an email code, Google or Apple, keeping their
progress. Progress syncs across devices. Learners can sign out, delete their account in the app,
or request deletion on the web.

**Independent Test**: quickstart scenarios 1, 2, 9, 10 and 12. Also run the "Independent Test" in
spec User Story 5.

### Tests for User Story 5

- [ ] T084 [P] [US5] Write age-screen tests in `frontend/tests/identity/age-screen.test.tsx`:
  - the cutoff is never rendered;
  - the date of birth is never persisted;
  - the result is stored per data-model.md `age_screen` (`admitted`, `band`, `policy_version`,
    `country`);
  - a blocked result persists across relaunch;
  - a region outside the launch markets is blocked (data-model.md
    `RegionalAgePolicy.default`).
- [ ] T085 [P] [US5] Write pgTAP tests in `backend/tests/pgtap/identity.test.sql`:
  - `learner_identities` has no date-of-birth column (data-model.md
    `learner_identities.age_band`);
  - RLS limits rows to the owner;
  - `delete_identity` cascades through progress, settings and usage events, and is transactional;
  - `deletion_requests.source` is either app or web.
- [ ] T086 [P] [US5] Write Deno tests in `backend/tests/functions/accounts.test.ts` for
  `merge_anonymous_into_account` (anonymous progress merged, nothing lost or duplicated, and the
  anonymous identity removed), `delete_my_identity`, `web_deletion_request` (code check, rate
  limiting) and `support_recover_account` (admin only).

### Implementation for User Story 5

- [ ] T087 [P] [US5] Create `content/policy/regional-age-policy.json` with GB, US and CA at 13, a
  default of not admitted, and a version (data-model.md `RegionalAgePolicy.countries`). Validate
  it against T018.
- [ ] T088 [US5] Create the age screen in `frontend/app/age-screen.tsx` and
  `frontend/src/identity/age.ts`:
  - the country comes from `expo-localization` (research A10);
  - the date of birth is held only in component state;
  - the band is computed on the device, and the result is written to `age_screen`;
  - the blocked message is neutral.

  Copy lives in `frontend/locales/en/age.json`. T084 must pass.
- [ ] T089 [US5] **R-03**: confirm the Supabase email-code length, expiry and rate limits, custom
  SMTP in the UK or EU, and `pg_cron` availability. Apply them in `backend/supabase/config.jsonc`
  (10-minute expiry, 5 attempts, 5 codes per hour, per spec Assumptions), and record the result in
  research.md R-03.
- [ ] T090 [US5] Create the migration `backend/supabase/migrations/0006_identity.sql`. It covers
  data-model.md tables `learner_identities` (`age_band`, `age_policy_version`, `country`,
  `reinstall_safe`), `deletion_requests` (data-model.md `deletion_requests.source`, limited to
  `app` or `web`) and `support_recovery_requests`, plus the
  `register_identity` RPC and the `delete_identity(id)` function, which is transactional (FR-049).
- [ ] T091 [US5] **R-07**: build a prototype of reinstall survival in `spikes/r07-reinstall/`,
  covering the iOS Keychain and Android Block Store or Auto Backup. Record the behaviour matrix in
  research.md R-07.
- [ ] T092 [US5] Implement the identity bootstrap in `frontend/src/identity/bootstrap.ts`:
  - after the age screen admits the learner, restore the credential from `expo-secure-store` (or
    from the R-07 mechanism), otherwise call `signInAnonymously`;
  - call `register_identity`;
  - set `identity.reinstall_safe` (data-model.md device table `identity`; FR-040, FR-041).

  Add a test in `frontend/tests/identity/bootstrap.test.ts`.
- [ ] T093 [US5] Implement email-code sign-up, sign-in and linking in
  `frontend/src/identity/email-code.ts`. Use the R-02 outcome: link the anonymous user with
  `updateUser({email})`, or use the workaround. There are no password fields. Rate-limit errors
  map to `RATE_LIMITED` with a retry time (FR-043). Add a test in
  `frontend/tests/identity/email-code.test.ts`.
- [ ] T094 [P] [US5] Implement Google and Apple sign-in and linking in
  `frontend/src/identity/oauth.ts`, using `linkIdentity` and `signInWithIdToken`. **First** run the
  R-02 spike's `oauth-link` step for Google, and for Apple once the Apple Developer membership
  exists, and record the results in research.md R-02 (both were untested in T011). Add a test in
  `frontend/tests/identity/oauth.test.ts`.
- [ ] T095 [US5] Implement the `merge-anonymous` Edge Function in
  `backend/supabase/functions/merge-anonymous/index.ts`. It applies the anonymous op-log with the
  engine merge, then deletes the anonymous identity (FR-045). T086 must pass for this function.
- [ ] T096 [US5] Create the account invitation component and scheduling in
  `frontend/src/identity/Invitation.tsx` and `frontend/src/identity/invitation-schedule.ts`:
  - it appears after the first completed lesson, then not until at least the next unit is
    completed;
  - it never appears mid-lesson and can always be dismissed;
  - it shows the "at risk" notice when `reinstall_safe` is false;
  - for 13–17s it uses neutral wording from `frontend/locales/en/invite.json`, keys `invite.teen.*`
    (FR-041, FR-042, FR-044).

  Add a test in `frontend/tests/identity/invitation.test.tsx`.
- [ ] T097 [US5] Create the account screens in `frontend/app/account/`: sign up, sign in (email
  code, Google, Apple), sign out with a warning about progress that has not synced and an offer to
  sync first (FR-047), delete account with explicit confirmation (FR-048), and a link to contact
  support for recovery (FR-043). Add an Account section to the settings shell (T045) as the
  entry point. Add a test in `frontend/tests/components/account.test.tsx`.
- [ ] T098 [US5] Implement the `delete-identity` Edge Function in
  `backend/supabase/functions/delete-identity/index.ts`. It calls `delete_identity`, deletes the
  `auth.users` row, and records `deletion_requests`. If the learner is offline, the client shows
  the `OFFLINE_REQUIRED` message (FR-049).
- [ ] T099 [US5] **R-17**: build the web deletion page in `backend/deletion-page/index.html`
  (static, with no tracking) and the `web-deletion` Edge Function in
  `backend/supabase/functions/web-deletion/index.ts`. It verifies ownership with an email code,
  then runs the same deletion path, and is rate-limited (FR-049, SC-018). Record the hosting
  decision in research.md R-17.
- [ ] T100 [US5] Implement the `support-recover` Edge Function, admin role only, in
  `backend/supabase/functions/support-recover/index.ts`. It records the request in
  `support_recovery_requests`. Add the `soro support recover` command in
  `tools/src/commands/support-recover.ts` (contracts/tools-cli.md).
- [ ] T101 [US5] Extend the sync client (T080) for cross-device settings sync. Settings use
  per-key last-writer-wins, and `micConsent` stays on the device (data-model.md
  `learner_settings.key`; FR-046). Sign-out removes the account's data from the device.
- [ ] T102 [US5] Write the Maestro flows `frontend/tests/e2e/us5-age-screen.yaml`,
  `us5-account.yaml` (with an email code captured from Mailpit), `us5-second-device.yaml` and
  `us5-delete.yaml`, following quickstart scenarios 1, 2, 9, 10 and 12.
  - `us5-age-screen.yaml` asserts that the first exercise appears within 60 seconds of first
    launch (SC-012).
  - `us5-second-device.yaml` times how long a completion takes to appear on the second device,
    and asserts it is within 1 minute (SC-014).

**Checkpoint**: identity, accounts, sync across devices, and deletion in the app and on the web
all work. The spec's privacy rules hold.

---

## Phase 6: User Story 2 — learn by listening (Priority: P2)

**Goal**: listening exercises with unlimited replay at normal and slow speed, "can't listen now",
a listening off switch, and accessible alternatives.

**Independent Test**: spec User Story 2, "Independent Test".

### Tests for User Story 2

- [ ] T103 [P] [US2] **(TDD)** Write session tests for listening in
  `engine/tests/unit/session-listening.test.ts`. `skipModality('listening')` removes the remaining
  listening exercises without recording errors. Listening turned off excludes them.
  Audio-dependent speaking exercises (`listenRepeat`, `dialogueRespond`) are presented as their
  replacement in both cases (data-model.md `Exercise.replacementExerciseId`; FR-032). Completion is
  unaffected (FR-027, FR-028, FR-029).
- [ ] T104 [P] [US2] Write component tests in
  `frontend/tests/components/exercises/listening.test.tsx`. Replay is unlimited. Slow playback is
  available. The screen-reader alternative is offered (data-model.md
  `Exercise.accessibleAlternative`; FR-032).

### Implementation for User Story 2

- [ ] T105 [US2] **R-08**: confirm that `expo-audio` supports playback rate with pitch correction
  on both platforms. Run a native-speaker listening test of AAC-LC 48 kbps mono at 0.7×, and
  measure a real lesson's size. Record the results in research.md R-08. If pitch correction is
  unavailable, add pre-rendered slow files to `tools/src/commands/pack-build.ts`.
- [ ] T106 [US2] Implement `skipModality`, including replacing audio-dependent speaking exercises,
  in `engine/src/session/index.ts`, so that T103 passes.
- [ ] T107 [P] [US2] Create an audio player service in `frontend/src/lesson/audio.ts`. It plays
  normal and slow audio with unlimited replay, and treats a load failure as a media failure, so
  the exercise is skipped without penalty. Add a test in `frontend/tests/lesson/audio.test.ts`.
- [ ] T108 [US2] Create listening exercise components in `frontend/src/exercises/`:
  `TypeWhatYouHear`, `ChooseWhatYouHear` and `BuildWhatYouHear` (FR-007). Each has an accessible
  alternative and passes T104.
- [ ] T109 [US2] Add a "can't listen now" action to the lesson runner, and add a listening on/off
  section to the settings shell (T045), using the data-model.md device table `settings`. Copy
  lives in `frontend/locales/en/settings.json`. Extend `frontend/tests/components/settings.test.tsx`
  and add `frontend/tests/components/cant-listen.test.tsx`.
- [ ] T110 [US2] Write the Maestro flow `frontend/tests/e2e/us2-listening.yaml`: replay, slow
  playback, "can't listen now", and listening turned off.

**Checkpoint**: listening works. Lessons still complete when listening is skipped or turned off.

---

## Phase 7: User Story 3 — practise speaking (Priority: P3)

**Goal**: speaking checked word by word, with the source chosen per language in configuration.
Skipping or replacement happens whenever speech checking is unavailable. Recordings are never
kept or played back. Learners can choose "can't speak now" and turn speaking off.

**Independent Test**: spec User Story 3, "Independent Test", including turning the speech source
off in configuration.

**Gate**: the scorer, the `SpeechSource` interface, skipping and replacement, and the
configuration switch ship **regardless**. Each source adapter (T120–T122) is built only once R-05
(T119) selects it. If nothing passes, set `speech.yo.source = "none"`.

### Tests for User Story 3 (scorer tests are TDD)

- [ ] T111 [P] [US3] **(TDD)** Write tests in `engine/tests/unit/speech-score.test.ts` for
  `scoreSpeechCandidates`:
  - every word recognised gives `correct`;
  - 3 of 4 words recognised, with the 60% default threshold, gives `acceptedWithDifferences`, with
    the unrecognised word listed;
  - clearly different words give `incorrect`;
  - tone differences are tolerated;
  - lenient input equivalences apply;
  - with several candidates and several expected phrases, the best pairing is used
    (contracts/engine-api.md "Per-word speech scoring"; data-model.md `LanguageProfile.speech`,
    `Exercise.speech`).
- [ ] T112 [P] [US3] **(TDD)** Write tests in `engine/tests/unit/speech-verify.test.ts` and
  `engine/tests/synthetic/speech.test.ts` for `scoreVerifiedWords`. Mismatched word indexes are
  rejected. The `zz-synthetic` profile (`segmentation: none`) scores per character token.
- [ ] T113 [P] [US3] **(TDD)** Write session tests in
  `engine/tests/unit/session-speaking.test.ts`:
  - `speechSource: "none"`, or speaking turned off, means no speaking exercises are presented;
  - `speechUnavailable()` replaces exercises with a non-speaking `replacementExerciseId`, or skips
    them when the replacement is itself a speaking exercise or is missing (data-model.md
    `Exercise.replacementExerciseId`; FR-025, FR-032);
  - completion is unaffected.
- [ ] T114 [P] [US3] Write frontend tests in `frontend/tests/speech/availability.test.ts` and
  `frontend/tests/components/exercises/speaking.test.tsx`:
  - the consent gate appears before the first recording;
  - a denied or revoked microphone permission means the exercise is skipped or replaced;
  - word states use an icon and text, and are announced by screen readers (FR-023);
  - there is no replay control and no self-assessment control;
  - the recording file is deleted after scoring (FR-026).

### Implementation for User Story 3

- [ ] T115 [US3] Implement `scoreSpeechCandidates` and `scoreVerifiedWords` (Needleman–Wunsch
  token alignment, the per-word edit-distance ratio, and the threshold) in
  `engine/src/speech/index.ts`, so that T111 and T112 pass (research A11). Results follow the
  data-model.md "Answer attempt" shape: `words[].status` (recognised or not recognised) and
  `recognisedShare`, with `outcome` from contracts/engine-api.md.
- [ ] T116 [US3] Extend the engine session with `speechSource` handling and `speechUnavailable()`
  in `engine/src/session/speaking.ts`, so that T113 passes.
- [ ] T117 [US3] **Depends on T125**, which creates `ai/src/interfaces.ts`. Add the `SpeechSource`
  interface (`isAvailable()`, `capture()`, and `check()`, which returns candidates or verified
  words) to `ai/src/interfaces.ts`, following
  contracts/ai-interface.md `SpeechToText.transcribe` and `.verify`. Read the speech routing from
  the signed `course-config.json` in `frontend/src/speech/routing.ts` (data-model.md "Speech
  routing").
- [ ] T118 [US3] Create the speaking exercise components in `frontend/src/exercises/`:
  `ListenRepeat`, `ReadAloud`, `SpeakTranslation` and `DialogueRespond` (FR-008). Add the
  speak-instead-of-typing option to typed exercises; it is hidden when speech checking is
  unavailable or the source is `none` (FR-009, FR-025). Build the `WordResults` view with icons,
  text and screen-reader announcements. Add the microphone consent screen, with copy in
  `frontend/locales/en/speaking.json`, plus "can't speak now" and the speaking setting.
- [ ] T119 [US3] **SPIKE R-05** (runs alongside T111–T118): build the evaluation in
  `evals/speech/yo/`. The test set has about 150 learner-style recordings labelled per word, plus
  native-speaker recordings of clearly different phrases and mispronounced words. Evaluate in the
  order R-05a (platform recognisers, on-device-only mode, on the developer's iPhone 15; Android recognisers are evaluated in
  the pre-release Android check, T158), then R-05b
  (gateway speech-to-text models), then R-05c (verification mode). Score per-word accuracy,
  acceptance and rejection rates, latency, cost and privacy (zero retention). Calibrate
  `defaultAcceptThreshold` and `maxWordEditRatio` in `content/profiles/yo.json`. Record the
  selection in research.md R-05, and set `speech.yo` in `ai/config/routing.json`.
- [ ] T120 [US3] *(only if R-05 selects `platform`)* Implement the platform `SpeechSource` in
  `frontend/src/speech/platform.ts`, using the Expo module R-05a chose, in on-device-only mode.
  Add a test in `frontend/tests/speech/platform.test.ts`.
- [ ] T121 [US3] *(only if R-05 selects `gatewayTranscribe` or `gatewayVerify`)* Implement the
  gateway `SpeechSource` in `frontend/src/speech/gateway.ts`. Implement the
  `ai-gateway/speech-check` Edge Function in `backend/supabase/functions/ai-gateway/index.ts`.
  **Depends on T051** (the `ai_calls` and `ai_budgets` tables) and on T125 (the `ai/` router and
  budget guard). The function must meet these rules:
  - it streams audio to the provider and never stores it;
  - it refuses a provider entry without `zeroRetention: true`;
  - it logs cost to `ai_calls`;
  - the budget guard returns `unavailable` when the budget is exceeded.

  Add tests in `backend/tests/functions/ai-gateway.test.ts` (with fixtures).
- [ ] T122 [US3] *(only if R-05 selects a gateway mode)* Implement the provider adapter that R-05
  selects in `ai/src/providers/<name>/speech.ts`. Add fixture tests in
  `ai/tests/providers/<name>.speech.test.ts`.
- [ ] T123 [US3] Write the Maestro flows `frontend/tests/e2e/us3-speaking-unavailable.yaml`
  (microphone denied, airplane mode with a gateway source, quickstart scenario 11) and
  `us3-speech-off.yaml` (`speech.yo.source = "none"`: no speaking exercises, and lessons
  complete; SC-007).

**Checkpoint**: speaking works with the selected source, or is cleanly turned off. The rest of the
loop never depends on speaking.

---

## Phase 8: Content pipeline and AI layer (cross-story; can start after Phase 2, alongside Phase 3)

**Purpose**: AI drafting, automated pre-review checks, the native-speaker review workflow,
corrections and withdrawals, provenance, cost limits and evals (Principle IV). All of it is
exposed through role-checked backend functions that spec 002 can reuse.

- [ ] T124 [P] **(TDD)** Write tests in `ai/tests/router.test.ts`, `ai/tests/budget.test.ts` and
  `ai/tests/tasks.test.ts`, covering contracts/ai-interface.md "Rules":
  - routing is resolved from configuration;
  - the budget guard fails closed with `BUDGET_EXCEEDED`;
  - the task registry refuses a task that is both `learnerFacing` and `producesTargetLanguage`;
  - every result carries provenance;
  - a network guard fails any live call when `AI_LIVE=0`.
- [ ] T125 Implement the `ai/` core. This task is the only one that creates `ai/src/interfaces.ts`
  (T117 later adds `SpeechSource` to it). The other files are `ai/src/router.ts`,
  `ai/src/budget.ts`, `ai/src/provenance.ts` and `ai/src/tasks.ts`, with
  `ai/config/routing.json`. T124 must pass.
- [ ] T126 [P] Create the prompt template format, with frontmatter (`task`, `version`,
  `outputSchema`, `languageCodes`, `changelog`), in `ai/prompts/README.md`. Add the first prompts:
  - `ai/prompts/draft.sentence/1.md`
  - `ai/prompts/draft.distractors/1.md`
  - `ai/prompts/draft.alternatives/1.md`
  - `ai/prompts/check.toneDiacritics/1.md`

  Add a test in `ai/tests/prompts.test.ts` that fails if a prompt version that has been used is
  edited (immutable versions).
- [ ] T127 **(TDD)** Write pgTAP tests in `backend/tests/pgtap/review.test.sql` for the review
  state machine (data-model.md "Review state machine"; `content_items`, `content_review_events`):
  - only an assigned reviewer can approve, and only for their language;
  - automated checks can never set `approved`;
  - every transition writes a `content_review_events` row;
  - `content_correct` creates version v+1 in `in_review`;
  - `content_withdraw` appends a `withdrawn` revision.
- [ ] T128 Create the migration `backend/supabase/migrations/0007_review.sql`. It covers
  data-model.md tables `content_items` and `content_review_events` (`ai_calls` and `ai_budgets`
  are already created in T051), and
  the functions `content_submit_drafts`, `content_record_checks`, `content_assign_review`,
  `content_review_decision`, `content_correct`, `content_withdraw` and `content_audit`, following
  contracts/backend-api.md "Content review and administration". T127 must pass.
- [ ] T129 [P] Implement `soro draft` in `tools/src/commands/draft.ts`. It drafts through `ai/`,
  validates against content-schema, writes to `content/drafts/` with provenance (data-model.md
  `ContentItem.provenance`), then calls `content_submit_drafts`. Add a fixture test in
  `tools/tests/draft.test.ts`.
- [ ] T130 [P] Implement `soro check` in `tools/src/commands/check.ts`:
  - the AI tone and diacritic check;
  - NFC;
  - a lexicon cross-check against approved items;
  - schema validation;
  - checks for missing profile dimension marks.

  It records flags with `content_record_checks`, and only ever flags items. Add a test in
  `tools/tests/check.test.ts`.
- [ ] T131 [P] **Blocked by T159 for real items** (no real content item may be approved before
  the yo.json review). Implement `soro review assign` and `soro review decide` in
  `tools/src/commands/review.ts`, calling the backend functions (contracts/tools-cli.md). Add a
  test in `tools/tests/review.test.ts`.
- [ ] T132 [P] Implement `soro content correct` and `soro content withdraw` in
  `tools/src/commands/content-lifecycle.ts`, calling `content_correct` and `content_withdraw` with
  a reason. Add a test in `tools/tests/content-lifecycle.test.ts`.
- [ ] T133 **Blocked by T159** for any non-dev publish. Implement `soro pack publish` in
  `tools/src/commands/pack-publish.ts`. It requires
  `content verify` to pass, uploads to Storage, and updates `packs`. Add tests in
  `tools/tests/pack-publish.test.ts` (it refuses when verify fails, it refuses fixtures with
  `--env prod`, and it uploads and updates `packs` against the local Supabase stack).
- [ ] T134 **SPIKE R-12**: build the Yoruba text eval in `evals/text/yo/`. The eval set has about
  300 items verified by native speakers. Score each provider on tone-mark accuracy, underdot
  accuracy, grammaticality, structured-output validity and cost, using `soro eval run
  yoruba-text-drafting`. Record a provider for each task in research.md R-12, and set it in
  `ai/config/routing.json`. Then implement the chosen text adapter in
  `ai/src/providers/<name>/text.ts`, with fixture tests.
- [ ] T135 **SPIKE R-13**: build the Yoruba text-to-speech eval in `evals/tts/yo/`. About 100 clips
  per candidate get a blind review by at least 2 native speakers for tone, naturalness and
  slow-speed intelligibility, compared with native-speaker recordings. Record the decision (AI
  audio, native recordings, or a mix) in research.md R-13. If AI audio is chosen, implement the
  TTS adapter in `ai/src/providers/<name>/tts.ts`. Otherwise document the native recording
  workflow in `docs/content/audio-recording.md`.
- [ ] T136 Implement `soro eval run <suite>` in `tools/src/commands/eval.ts`. It requires
  `AI_LIVE=1`, runs only on demand, and is wired into `.github/workflows/evals.yml`.
- [ ] T157 Before any approved course content is committed, move approved course content into a
  separate **private** repository (for example `soro-content`), because this repository is
  public:
  - `content/courses/<course>/` holds only approved items, and lives in the private repository;
  - this repository keeps `content/drafts/`, `content/profiles/` (including `zz-synthetic.json`),
    `content/policy/`, `content/fixtures/` (dev and test fixtures, never shipped), and all
    schemas in `content-schema/`;
  - CI checks out the private repository for pack builds and `content verify`, using a read-only
    deploy key or fine-grained token stored as an Actions secret, never in the repository;
  - the pack builder and `content verify` take the content root as a parameter, and pull-request
    CI from forks (which cannot read secrets) skips the private-content steps rather than failing;
  - document the layout and access in `docs/dev/content-repository.md`.

  This depends on T033 and T034, and blocks T137.
- [ ] T137 **Blocked by T159.** Produce the launch content for at least one unit (5–8 lessons) of `yo-from-en` in
  the private content repository (T157), under `content/courses/yo-from-en/`: draft, then check,
  then native-speaker review, then approve. Then build packs with `soro pack build --env prod`
  and `soro content verify`. This depends on T009, T134, T135 and T157.

**Checkpoint**: content can be drafted, checked, reviewed, approved, corrected, withdrawn, packed
and published. Every step is auditable, and no unapproved item can ship.

---

## Phase 9: Usage data and crash reporting (cross-cutting; FR-054 to FR-056)

- [ ] T138 [P] Write pgTAP tests in `backend/tests/pgtap/usage-events.test.sql`:
  - ingest rejects every event for a 13–17 identity that has not opted in;
  - `props` is validated against the allow-list per event name (data-model.md
    `usage_events.props`);
  - events are deleted with the identity;
  - the 13-month retention job deletes older rows.
- [ ] T139 Create the migration `backend/supabase/migrations/0008_usage_events.sql`
  (`usage_events`, with `pg_cron` 13-month retention). Ingest validates data-model.md
  `usage_events.props` against the per-event allow-list from T140. Implement the `usage-events-ingest` Edge
  Function in `backend/supabase/functions/usage-events-ingest/index.ts`. T138 must pass.
- [ ] T140 [P] Create the event allow-list schema in `content-schema/src/events.ts`. Event names:
  lesson started, lesson completed, exercise outcome with error dimension, and skip used. Fields
  for answer text, recordings, names, email addresses or precise location must be impossible to
  add. Add tests in `content-schema/tests/events.test.ts`.
- [ ] T141 Implement the telemetry client in `frontend/src/telemetry/events.ts`. It writes to the
  data-model.md `event_outbox`. The default is off for 13–17s and on for adults, with a settings
  toggle. Turning it off purges the outbox (FR-055). Add a test in
  `frontend/tests/telemetry/events.test.ts`.
- [ ] T142 **R-09**: confirm Sentry with the EU region, PII scrubbing, no session replay, no IP
  storage, breadcrumbs limited to route names, and the app-size delta. Then integrate it in
  `frontend/src/telemetry/crash.ts`, on by default for all ages, with 90-day retention configured
  in Sentry. Record the configuration in research.md R-09 and `docs/privacy/crash-reports.md`. Add
  tests in `frontend/tests/telemetry/crash.test.ts`: PII scrubbing removes answer text, emails and
  IP addresses, breadcrumbs contain route names only, and session replay is off.

---

## Phase 10: Polish and launch gates

- [ ] T143 [P] **R-18**: on the developer's iPhone 15, test VoiceOver on Yoruba-tagged text
  (TalkBack is tested in the pre-release Android check, T158). Is a Yoruba voice available? What happens without one? Are tone marks read
  sensibly? Record the behaviour matrix in research.md R-18. Implement the chosen fallback (for
  example a spoken description from locale strings, plus a "play native audio" button) in
  `frontend/src/ui/TargetText.tsx`. SC-009 depends on this.
- [ ] T144 Run the full screen-reader pass: complete one lesson with VoiceOver on the developer's
  iPhone 15, and fix any issues. The TalkBack pass is part of T158. Record the results in
  `docs/launch/a11y-audit.md` (SC-009, and the quickstart manual checks).
- [ ] T145 [P] **R-10**: get Maestro with Expo dev builds running in GitHub Actions, with airplane
  mode toggled on the Android emulator, and finalise `.github/workflows/e2e.yml`. Write the
  accessibility checks that stay manual into `docs/launch/a11y-manual-checklist.md`.
- [ ] T146 Do the performance pass on the developer's iPhone 15 (Android is covered by T158):
  - 95% of frames during exercise transitions render in under 32 ms (SC-019);
  - feedback appears in at most 0.5 s;
  - 95% of packs are at most 3 MB.

  Record the results in `docs/launch/device-checks.md` (SC-002, SC-019, FR-057, FR-058).
- [ ] T147 [P] Smoke-test the app on iPad in iPhone compatibility mode (FR-001), and record the
  result in `docs/launch/device-checks.md`.
- [ ] T158 **Pre-release Android check** (before any Android store release; iOS launches first):
  - set up an Android emulator locally, matching the CI emulator (T145);
  - on a borrowed real Android device, run a short check: one full lesson, the engine self-check
    (T155), the R-04 harness bundles inside the app (the Android half of R-04), TalkBack on
    Yoruba-tagged text (R-18), the R-05a Android recogniser if speaking is enabled, and the SC-019
    frame-time and feedback targets;
  - if Android normalisation is faulty, switch to the vendored pure-JS NFC fallback (T155) and
    re-run the check;
  - record the results in `docs/launch/device-checks.md` and research.md R-04 and R-18.
- [ ] T148 [P] **R-15 (LEGAL)**: get a legal check of the age screen, the teen defaults, the
  invitation wording, and country determination from the device region (UK AADC, COPPA, PIPEDA).
  Record the sign-off or the required changes in `docs/privacy/legal-review.md`.
- [ ] T149 [P] Write the privacy notice, which states the retention periods, processors, regions
  and zero-retention speech processing, in `docs/privacy/privacy-notice.md`. Link it from
  `frontend/app/settings/privacy.tsx`.
- [ ] T150 [P] Write the release checklist in `docs/launch/release-checklist.md`. It covers:
  - every CI gate;
  - `content verify`;
  - the R-15 sign-off;
  - the R-18 fallback;
  - the device checks (T146 on iOS; T158 before any Android release);
  - storefront availability limited to the UK, US and Canada (not Nigeria);
  - the Google Play account-deletion URL (T099).

  It also records R-14 as a gate only for a future Nigeria launch.
- [ ] T151 Run a usability study with recruited target learners, both heritage and non-heritage
  speakers. It measures the time from first launch to finishing the first lesson (SC-001: under 7
  minutes), and whether at least 80% of participants describe the experience as modern or polished
  (SC-010). Record the method, participants (no personal data beyond what consent allows) and
  results in `docs/launch/usability.md`.
- [ ] T152 Validate the whole of quickstart.md: run every automated gate, every end-to-end
  scenario from 1 to 13, and the manual checks. Record the results in `docs/launch/quickstart-run.md`.

---

## Dependencies and execution order

### Phase dependencies

- **Phase 1 (Setup and spikes)**: no dependencies. T010 (R-04) and T011 (R-02) run first. The
  backend migrations in Phase 2 and later wait for T011's backend decision.
- **Phase 2 (Foundational)**: depends on Phase 1. It blocks every user story. The engine
  self-check runs T154 → T155 (after T025) → T156 (after T038 and T039). The settings shell
  (T045) is extended by T081, T097, T109 and T141. Backend migrations are numbered in creation
  order: 0001 roles, 0002 AI usage (T051), 0003–0005 (US4), 0006 (US5), 0007 (review), 0008
  (usage events).
- **Phase 3 (US1, MVP)**: depends on Phase 2 only.
- **Phase 4 (US4)**: depends on Phase 2. It reuses the US1 lesson runner (T061) for offline
  wiring (T082), and can otherwise run in parallel with US1.
- **Phase 5 (US5)**: depends on Phase 2 and on the US4 sync client (T080) for cross-device sync
  (T101). The age screen and identity work (T084–T094) can start in parallel with US4.
- **Phase 6 (US2)**: depends on Phase 2 and the US1 lesson runner.
- **Phase 7 (US3)**: depends on Phase 2 and the US1 lesson runner. T117 depends on T125 (Phase 8).
  T121 depends on T051 and T125. The source adapters (T120–T122) depend on R-05 (T119).
- **Phase 8 (Content pipeline)**: depends on Phase 2. It can run in parallel with Phases 3–7.
  T137 (launch content) depends on T009, T134, T135 and T159.
- **T159** (native-speaker review of `yo.json`) blocks every approval of a real content item and
  every non-dev pack build or publish (T131 on real items, T133, T137, `pack build --env prod`).
- **Phase 9 (Usage data)**: depends on US5 for the age band (T090).
- **Phase 10 (Polish and launch gates)**: depends on every story that is in launch scope.

### Within each story

- Tests marked (TDD) come first and must fail. Then come engine implementations, then
  backend migrations and functions, then frontend screens, then e2e flows.
- Engine work is always pure and has no frontend dependencies.

### Story completion order

```text
Setup ─▶ Foundational ─▶ US1 (MVP) ─▶ US4 ─▶ US5 ─▶ US2 ─▶ US3
                      └──▶ Content pipeline (parallel) ──▶ launch content (T137)
                                          US5 ─▶ Usage data
All in-scope stories ─▶ Polish & launch gates
```

## Parallel examples

**Phase 2**:

```text
T013 T014 T015 T016 T017 T018   # content-schema files, all [P]
T020 T021                       # profiles
T022 T023 T024                  # engine TDD tests, written together and failing
T039 T040 T041 T042 T043 T044   # frontend i18n, a11y, design system
```

**US1**:

```text
T052 T053 T054 T055             # engine TDD tests
T059 T060 T064                  # course screen, exercise components, local progress
```

**US4**: `T067 T068 T069 T070 T071` (merge and HLC tests, download spike, pack manager tests,
pgTAP tests).

**US5**: `T084 T085 T086` (tests), then `T087` and `T094` in parallel with `T090`.

**US3**: `T111 T112 T113 T114` (tests), with `T119` (the R-05 spike) running alongside.

**Phase 8**: `T126 T129 T130 T131 T132` once T125 and T128 are done.

## Implementation strategy

### MVP first (User Story 1 only)

1. Phase 1, including the R-04 and R-02 spikes.
2. Phase 2.
3. Phase 3 (US1).
4. **Stop and validate** with quickstart scenarios 3–4 on a real device, using the dev fixture
   course.

### Incremental delivery

1. Add US4 (offline), then US5 (identity and accounts). Together these complete the spec's
   "progress is never lost" promise.
2. Add US2 (listening) once R-08 and R-13 have decided the audio.
3. Add US3 (speaking). It is either live with the source R-05 selected, or shipped turned off
   with `speech.yo.source = "none"`.
4. Run the content pipeline in parallel throughout. Launch content (T137) gates release.
5. Finish with Phase 9 and the Phase 10 launch gates, then release in the UK, US and Canada.

### Research task coverage

R-01 is T012. R-02 is T011. R-03 is T089. R-04 is T010 (iOS backend) and T158 (Android). R-05 is T119. R-06 is T069. R-07 is T091.
R-08 is T105. R-09 is T142. R-10 is T145. R-11 is T039. R-12 is T134. R-13 is T135. R-15 is T148.
R-16 is T029. R-17 is T099. R-18 is T143.

**Devices** (2026-11-28): all manual testing uses the developer's iPhone 15 (Expo Go first, then a
development build, which needs a paid Apple Developer Program membership). Android is covered by
CI emulator runs and the pre-release Android check (T158), which must pass before any Android
store release. iOS launches first.

**R-14** (Nigeria) is deliberately not a task in this feature. It gates only a future Nigeria
launch, and is recorded in the release checklist (T150).
