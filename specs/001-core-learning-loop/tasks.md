---

description: "Task list for the Core Learning Loop (Yoruba for English Speakers)"
---

# Tasks: Core Learning Loop (Yoruba for English Speakers)

**Input**: Design documents from `specs/001-core-learning-loop/`. These are [plan.md](./plan.md),
[spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/](./contracts/) and [quickstart.md](./quickstart.md).

**Tests**: Tests are **required**.

- Constitution Principle VII makes strict test-first development (TDD) mandatory for the core
  engine. That covers profile and bundle loading, answer validation and classification, NFC, the
  AI safety gate (including approval-policy evaluation and automatic reversion), and offline sync
  and merge. These tests MUST also run against the synthetic
  test language.
- All other production code MUST ship with tests.
- Test tasks marked **(TDD)** MUST be written first and seen to fail before their implementation
  task begins.

**Organization**: Tasks are grouped by user story. The phases run in this order:

1. Setup and first spikes
2. Foundational
3. US1 (P1)
3A. Curriculum structure (extends US1; FR-069 to FR-074)
3B. Design system, themes and safe areas (FR-075 to FR-078)
4. US4 (P2)
5. US5 (P2)
6. US2 (P2)
7. US3 (P3)
7A. Audio for all target-language text (follow-up to Phases 6 and 7; FR-079 to FR-084)
8. Content pipeline and AI layer (cross-story; can run in parallel from Phase 3). Its parts run
   8a, 8b, 8b follow-up, 8c, then 8e, with 8d alongside (amended 2026-11-30)
9. Usage data and crash reporting (cross-cutting)
10. Polish and launch gates

**Citations**: Constraints live in [data-model.md](./data-model.md), cited as
`data-model.md Entity.field`, and in the contracts. Tasks cite them rather than repeating them.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: The task can run in parallel with others: it touches different files and has no
  dependency on unfinished tasks.
- **[Story]**: The user story the task belongs to: US1, US2, US3, US4 or US5.

## Design system (applies to every UI task)

Every task that adds or changes UI builds it from the design system in `docs/design/`
(constitution Principle X, v2.1.0; spec FR-077): semantic tokens from `useTheme()` only, never
primitives or raw colour values; shared components from `frontend/src/ui/` matching
`docs/design/README.md` and `bundle.css`; target-language text in `TargetText` with a `target-*`
style; the `Screen` wrapper for safe areas (FR-076); and a render in both themes in its tests.
Layouts follow `docs/design/screens.md` where it has one. It is a non-binding reference: if the
built layout differs, the same task updates `screens.md` (FR-078). A token or component the
design system lacks is added to `docs/design/` first. Phase 3B provides all of this.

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
  `content-schema/tests/profile.test.ts`. *(The `.review` field of T016 becomes `.approval` in
  T171.)*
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

- [X] T020 [P] Create the synthetic test profile `content/profiles/zz-synthetic.json` (moved to
  `content/languages/zz-synthetic/profile.json` by T164). It must
  differ from Yoruba on every axis: non-Latin script, `direction: rtl`, `segmentation: none`, and
  two invented dimensions, of kinds `length` and `custom`, with their own combining marks. It must
  validate against T013.
- [X] T021 [P] Create the Yoruba profile `content/profiles/yo.json` (moved to
  `content/languages/yo/profile.json` by T164), following spec FR-050:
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
- [X] T159 **Native-speaker review of the Yoruba profile** (`content/languages/yo/profile.json`
  after T164): the tone inventory, the marks,
  the input equivalences and the review baseline. Track it in `docs/launch/reviewers.md`. The
  reviewer is `rev-yo-01`, the project owner (decided 2026-11-29); no separate recruitment is
  needed. A second fluent reader, when available, spot-checks the profile once (non-blocking;
  docs/launch/reviewers.md "Second-reviewer spot check"). **Blocking**: it MUST be completed before any content
  item is approved (T131 `soro review decide` on real items, T137) and before any non-dev pack is
  built or published (`soro pack build --env prod` in T033, T133, T137).
  **Done 2026-12-04** by `rev-yo-01`, researched first (docs/languages/profile-research.md;
  results and answers in docs/languages/yo/profile-review.md). Profile 1.0.0 → 1.1.0: the macron
  (U+0304) for mid tone on syllabic nasals (a correction), `sh` for `ṣ` and the vertical line below
  (U+0329) accepted in typed answers, and the baseline "Standard Yoruba (Nigerian standard
  orthography)". Typed answers never require marks: typed exercises resolve to `ignore` and refuse
  `strictness` (constitution v3.0.0 Principle III; FR-017). The research sources are recorded in
  `resources.json` (new resource kind `reference`) and docs/languages/yo/licence-audit.md.
- [X] T293 **(TDD)** Show an accepted typed answer as a teaching note, never as a mistake (FR-017,
  FR-018; constitution v3.0.0 Principle III; decided 2026-12-04 in T159). In
  `frontend/src/lesson/Feedback.tsx` and `frontend/src/ui/StatusBadge.tsx`, an answer accepted with
  mark differences shows as correct (the check icon and correct colours, not the alert), and the fully
  marked form appears under a gentle note (for example "Written with its marks:") in place of
  "Correct, but check the marks". The differences are still listed and announced for screen
  readers (FR-030). Add the locale copy, keep the design system's feedback sheet (docs/design/),
  and update the tests in `frontend/tests/components/`.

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
  - an item that is not approved, or is withdrawn (data-model.md `ContentItem.approval`,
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

- [X] T052 [P] [US1] **(TDD)** Write classification tests in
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
- [X] T053 [P] [US1] **(TDD)** Write property and synthetic tests in
  `engine/tests/property/validate.test.ts` and `engine/tests/synthetic/validate.test.ts`.
  Classification must be identical for NFC and NFD input, report only dimensions the profile
  declares, and include the `zz-synthetic` `length` and `custom` dimensions. Every
  `acceptedWithDifferences` result must carry a non-empty `differences` list
  (contracts/engine-api.md guarantees).
- [X] T054 [P] [US1] **(TDD)** Write a strictness-defaults test in
  `engine/tests/unit/strictness-defaults.test.ts`. Typed exercise types default to `lenient` for
  tone and underdot at every stage. Tiles, choice and matching default to `strict`. An
  author-set value overrides the default (data-model.md `Exercise.strictness`, spec FR-017).
  *Amended 2026-12-04 (T159; constitution v3.0.0)*: typed types always resolve to `ignore`, with no
  override; the override applies only where the marks are shown.
- [X] T055 [P] [US1] **(TDD)** Write lesson session tests in `engine/tests/unit/session.test.ts`
  and `engine/tests/synthetic/session.test.ts`:
  - an incorrect answer is re-queued;
  - `acceptedWithDifferences` counts as correct (FR-021);
  - skipping because of a media failure removes the exercise (Assumptions);
  - fewer exercises than the minimum still completes (FR-029);
  - `serialize` and restore give the same state.

  The state machine is in data-model.md, "Lesson attempt state machine".

### Implementation for User Story 1

- [X] T056 [US1] Implement `validateAnswer` (diffing per dimension and per word, lenient
  equivalences, unmarked-tone handling) in `engine/src/validate/index.ts` and
  `engine/src/classify/index.ts`, so that T052 and T053 pass.
- [X] T057 [US1] Implement strictness resolution (the author-set value, then the FR-017 default by
  exercise type) in `engine/src/validate/strictness.ts`, so that T054 passes.
- [X] T058 [US1] Implement `createLessonSession` and its `next`, `submit`, `skipExercise`,
  `isComplete` and `serialize` methods in `engine/src/session/index.ts`, so that T055 passes.
- [X] T059 [P] [US1] Create the course and unit list screen in `frontend/app/course/index.tsx`.
  Units appear in order, and only the first lesson is unlocked for a new learner (FR-005). Copy
  lives in `frontend/locales/en/course.json`. Add a test in
  `frontend/tests/components/course-screen.test.tsx`.
- [X] T060 [P] [US1] Create exercise components in `frontend/src/exercises/`: `WordBankBuild`,
  `TypeTranslation`, `TypeMissingWord`, `SelectMissingWord`, `ChooseTranslation`, `MatchPicture`
  and `MatchPairs` (FR-006). Every target text uses `TargetText`. Add component tests in
  `frontend/tests/components/exercises/*.test.tsx`, covering the RTL render and accessibility
  roles.
- [X] T061 [US1] Create the lesson runner screen in `frontend/app/lesson/[lessonId].tsx`. It
  drives the engine session, writes `attempts` to SQLite after every answer (FR-036), and resumes
  from the saved state. Each saved answer follows the data-model.md "Answer attempt" shape:
  `input.kind` (typed, tiles, selected or spoken), `outcome`, `differences[].wordIndex` and
  `differences[].dimensionId`. The recording is never stored. Add a test in `frontend/tests/components/lesson-runner.test.tsx`.
- [X] T062 [US1] Create the feedback panel in `frontend/src/lesson/Feedback.tsx`:
  - it shows correct, accepted-with-differences or incorrect (FR-015);
  - each dimension gets its own heading (FR-016);
  - affected words and characters are marked with an icon and text, not colour alone (FR-031);
  - the correct form is always shown (FR-018);
  - it includes a screen-reader description such as "missing high tone on the second vowel"
    (FR-030).

  Copy lives in `frontend/locales/en/feedback.json`. Add a test in
  `frontend/tests/components/feedback.test.tsx`.
- [X] T063 [US1] Create the lesson completion screen in `frontend/app/lesson/complete.tsx`: a brief
  celebration with motion that respects reduce-motion (FR-053). It writes `completions` and
  `unlocks` to SQLite. Add a test in `frontend/tests/components/complete.test.tsx`.
- [X] T064 [P] [US1] Create a local progress repository in `frontend/src/sync/local-progress.ts`.
  Cover data-model.md device tables `completions`, `unlocks` and `attempts`: grow-only writes, and
  replaying a completed lesson is allowed (FR-005). Add a test in
  `frontend/tests/sync/local-progress.test.ts`.
- [X] T065 [US1] Create a dev-only pack seed in `frontend/src/packs/dev-seed.ts`. A script,
  `frontend/scripts/build-dev-seed.ts`, runs `pnpm soro pack build --course yo-from-en-dev --env
  dev` and bundles the output as dev-build assets. On first launch of a dev build, the seed
  installs the packs through the same `verifyPack` signature and approval checks as real packs
  (T031, T047). A dev signing key is trusted **only** in dev builds. The seed module and dev key
  MUST be excluded from production builds through `frontend/app.config.ts`. Add tests in
  `frontend/tests/packs/dev-seed.test.ts`, covering that a tampered seed pack is refused and that
  the production configuration contains neither the seed nor the dev key.
- [X] T066 [US1] Write the Maestro flow `frontend/tests/e2e/us1-lesson.yaml`, following quickstart
  scenarios 3–4 against the dev fixture course installed by the dev seed (T065).
- [X] T235 [US1] *(added 2026-11-29)* "Missed earlier" marker (FR-021, FR-031). The session reports
  whether the current exercise is being retried after an incorrect answer
  (`Session.missedEarlier(exerciseId)`, saved in the attempt state; test-first in
  `engine/tests/unit/session.test.ts`). The lesson runner shows a small marker above it: an icon
  and "Missed earlier" from `frontend/locales/en/lesson.json`, announced by screen readers. Add the
  `RetryMarker` component to `docs/design/` first, build it with the design system, record it in
  `docs/design/screens.md`, and test it in both themes in
  `frontend/tests/components/lesson-runner.test.tsx`.
  *(2026-11-30: T237–T241 done. The lesson's audio is one provider, `frontend/src/lesson/
  item-audio.tsx` (one clip at a time; a listen card registers its own stop), and word hints are
  `frontend/src/lesson/word-hints.tsx` with `frontend/src/ui/WordHint.tsx`. Decided in
  implementation: a listening exercise's listen card autoplays its own clip (so a clip that fails
  to load is still that exercise's media failure); autoplay waits for a Tip sheet over the first
  exercise to close; a word gets no hint when its form or its meaning is an accepted answer; the
  hint opens under the sentence with its pointer at the word (not floating), so it never covers
  the options; "I can't use audio" leaves a listening exercise's own Play buttons as they were in
  Phase 6 (its "Show as text" is the way through). Tests: `tests/components/settings.test.tsx`,
  `tests/lesson/autoplay.test.tsx`, `tests/components/tap-to-hear.test.tsx`,
  `tests/components/word-hint.test.tsx` (yo and zz-synthetic), `cant-listen.test.tsx` and
  `lesson-runner.test.tsx`, in both themes and the RTL pseudo-locale.)*

**Checkpoint**: User Story 1 works end to end on the device with local progress. This is the MVP
demo.

---

## Phase 3A: Curriculum structure (extends US1; FR-069 to FR-074; added 2026-11-29)

**Goal**: courses follow a coherent path from essential to advanced. Course → Section (CEFR
level) → Unit (can-do goal) → Lesson → Exercise, with learning items, prerequisites and Tips, all
as content data. The pack builder rejects any lesson that tests an item before teaching it, every
answer records per-item outcomes, and the course screen shows levels, can-do goals and Tips.
Nothing here may name a language (Principle I).

**Independent Test**: build the updated dev fixtures (T199) and confirm that a fixture lesson
that uses an item before its introduction is rejected, for the Yoruba fixture and for
`zz-synthetic` (SC-024). Then, on the device, see the A1 section and can-do goal on the course
screen, see the unit-start Tip, see the "new" marker and meaning on the introducing exercise, and
check that each saved answer carries per-item outcomes (SC-025).

**Order**: T193 → T194, T195 → T196, T197 → T198 and T199 land in one pull request, because the
stricter schema rejects the old fixtures. T200 and T201 → T202. Then T203 → T204, T205, T206 →
T207. The server side of the per-item history is T208 → T209 in Phase 4.

### Tests for the curriculum structure (TDD: content gate and engine, Principle VII)

- [X] T193 [P] **(TDD)** Write schema tests, seen to fail first:
  - `content-schema/tests/course.test.ts`: `Course.sections` (data-model.md "Course, Section,
    Unit and Lesson"): `cefrLevel` limited to A1–C2; unique section `order`; unit `order` unique
    within its section; `unitId` and lesson IDs unique across the course; `canDoItemId`
    required; `tipIds` defaults to empty; `cefrRef` optional.
  - `content-schema/tests/learning-item.test.ts`: data-model.md `LearningItem` (`kind`,
    `unitId`, `formItemIds`, required `meaningItemId`, `prerequisites`; no self-prerequisite).
  - `content-schema/tests/tip.test.ts`: data-model.md `Tip` (1–6 blocks; `explanation` and
    `example` kinds; optional `audioItemId` on examples only).
  - `content-schema/tests/exercise.test.ts`: `practises` and `introduces` (`introduces` ⊆
    `practises`); `demandOf(type)` returns the data-model.md "Exercise demand" for all 14 types.
  - `content-schema/tests/pack.test.ts`: the outline carries sections and each unit's `canDo`;
    `lesson.json` carries `learningItems` and `tips` (contracts/lesson-pack.md).
- [X] T195 [P] **(TDD)** Write tests in `content-schema/tests/curriculum.test.ts` for
  `checkCurriculum` (data-model.md "Teach-before-test check"), seen to fail first:
  - one failing case per violation code, each reporting the lesson, exercise and learning item;
  - a conforming course passes with no violations (SC-024: no false rejections);
  - a replacement exercise is checked at the position of the exercise it replaces;
  - an introduction in a listening, speaking or recall exercise is rejected;
  - prerequisites across units (allowed when earlier, rejected when later) and cycles;
  - the same cases run over a Yoruba-shaped fixture and over `zz-synthetic` data, with identical
    results (FR-051);
  - a fast-check property: for any generated conforming course, moving any exercise that
    practises an item ahead of that item's introduction yields `USED_BEFORE_INTRODUCTION`.
- [X] T197 **(TDD)** Extend `tools/tests/pack-build.test.ts`, `tools/tests/content-verify.test.ts`
  and `content-schema/tests/pack-verify.test.ts`, seen to fail first
  (contracts/lesson-pack.md "Build-time rules" and "Rules the device enforces"):
  - the build fails on every `checkCurriculum` violation, naming the code, lesson, exercise and
    learning item, for the Yoruba fixture and for `zz-synthetic`;
  - the build fails when a unit's can-do item, a learning item's meaning, or any Tip item is
    missing, unapproved or withdrawn, and when a Tip breaks the block limits (400 grapheme
    clusters per explanation);
  - a built pack's outline carries sections and `canDo` text, `lesson.json` carries the
    lesson's learning items and its unit's Tips, and every item they reference is in the manifest;
  - the FR-004 stage-mix warning uses `demandOf`;
  - `verifyPack` returns `LESSON_INVALID` when an exercise references a learning item or Tip that
    `lesson.json` lacks, and `COURSE_CONFIG_INVALID` when a `canDo` item is not in the manifest.
- [X] T200 [P] **(TDD)** Write tests in `engine/tests/unit/item-outcomes.test.ts`,
  `engine/tests/property/item-outcomes.test.ts` and `engine/tests/synthetic/item-outcomes.test.ts`
  for `attributeItemOutcomes`, covering every guarantee in contracts/engine-api.md "Per-item
  outcomes": one entry per practised item; attribution to the item whose form holds the
  difference; the fall-back to the exercise outcome; `skipped`; identical results for NFC and NFD
  input; a `segmentation: none` profile; not-recognised speech words; and no answer text in the
  result.
- [X] T201 [P] **(TDD)** Extend `engine/tests/unit/session.test.ts` and
  `engine/tests/synthetic/session.test.ts` for `session.newItems` and the `seenLearningItemIds`
  option (contracts/engine-api.md "Lesson runner"): an introducing exercise reports its
  `introduces`; when the introduction was skipped (media failure or withdrawal), the next exercise
  that practises the item reports it as new; items already seen report nothing; `serialize` and
  restore keep this.

### Implementation for the curriculum structure

- [X] T194 Implement the schemas so that T193 passes: sections, units with `canDoItemId`,
  `cefrRef` and `tipIds` in `content-schema/src/course.ts`; `content-schema/src/learning-item.ts`;
  `content-schema/src/tip.ts`; `practises`, `introduces` and `demandOf` in
  `content-schema/src/exercise.ts`; the outline and `lesson.json` shapes in
  `content-schema/src/pack.ts`. Add the new schemas to the JSON Schema export (T019). Lands with
  T198 and T199.
- [X] T196 Implement `checkCurriculum` in `content-schema/src/curriculum.ts`, so that T195 passes.
  It is pure and reads no language code or profile.
- [X] T198 Implement T197 in `tools/src/commands/pack-build.ts`, `tools/src/commands/content-verify.ts`
  and `content-schema/src/pack-verify.ts`. The build reads `learning-items.json` and `tips.json`,
  runs `checkCurriculum`, copies can-do text into the outline, and adds learning items and Tips
  to `lesson.json`. Grapheme limits are counted with `Intl.Segmenter` in `tools/` only, never on
  the device. Replace `isRecognition` in the stage-mix warning with `demandOf`.
- [X] T199 Update the dev fixtures to the new structure, in the same pull request as T194 and
  T198, so CI stays green:
  - `content/fixtures/yo-from-en-dev/`: one `A1` section; its unit gets a can-do item (made-up
    fixture text, approved by `fixture-reviewer`), `learning-items.json` covering every word the
    exercises use (with meanings, and at least one item with a prerequisite), `practises` on
    every exercise and `introduces` on recognition exercises placed before any recall use, and
    `tips.json` with one unit-start Tip and one on-demand Tip (an explanation block and a
    target-language example);
  - `content/fixtures/zz-synthetic-dev/`: the same structure over synthetic text;
  - update `content/fixtures/README.md`, rebuild the dev seed (T065), and keep `pack-versions.json`
    consistent.

  Fixtures still use made-up or test sentences, never real launch content (T036).
- [X] T202 Implement `attributeItemOutcomes` in `engine/src/session/item-outcomes.ts`, and
  `newItems` with the `seenLearningItemIds` option in `engine/src/session/index.ts`, so that T200
  and T201 pass. Export them from the engine entry point, and update every consumer in the same
  pull request (contracts/engine-api.md stability rule).
- [X] T203 Add device tables `item_outcomes` and `tips_seen` (data-model.md device data) as a new
  migration in `frontend/src/db/`, and a repository in `frontend/src/sync/item-outcomes.ts`. It
  appends item outcomes in the same transaction as the `attempts` write (FR-036), never stores
  answer text, and returns `seenLearningItemIds` for a course. Add tests in
  `frontend/tests/sync/item-outcomes.test.ts` (atomic with the attempt, append-only, no text
  columns, the seen-items query).
- [X] T204 Extend the lesson runner (T061) in `frontend/app/lesson/[lessonId].tsx`. On every
  submit and skip it computes `items` with `attributeItemOutcomes` and saves the full data-model.md
  "Answer attempt" shape, with a UUIDv7 `attemptId` (FR-073). It passes `seenLearningItemIds` to
  the session, and for each `session.newItems` entry it shows a "new" marker and the item's
  meaning through a shared `NewItem` component in `frontend/src/ui/` (FR-071). The marker uses
  text or an icon, not colour alone, and has a screen-reader label (FR-031, FR-030). Copy in
  `frontend/locales/en/lesson.json`. Extend `frontend/tests/components/lesson-runner.test.tsx`. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T205 [P] Extend the course screen (T059) in `frontend/app/course/index.tsx`: sections in
  order with their level label (locale keys such as `course.level.A1`, FR-052), units with their
  can-do goal from the outline, and a Tips action on units that have Tips (FR-074). Where no
  lesson of the unit is installed, the action says the Tips need downloading. Unlocking follows
  course order across sections (FR-005). Can-do text is base-language content, labelled with the
  base language for screen readers. Extend `frontend/tests/components/course-screen.test.tsx`,
  including the RTL render and accessibility roles. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T206 Create the Tip sheet in `frontend/src/lesson/Tips.tsx` (FR-072): a title, explanation
  blocks, and target-language examples in `TargetText`, with a play button when an example has
  audio (wired to the audio service once T107 exists). It is shown:
  - before the first exercise, the first time the learner starts any lesson of a unit with a
    `showAtUnitStart` Tip not in `tips_seen`;
  - from a Tips button in the lesson runner header (one tap away), and from the course screen
    (T205).

  It is dismissible in one tap, never blocks or interrupts an exercise, respects reduce-motion,
  and hides any Tip whose item is withdrawn. Copy in `frontend/locales/en/tips.json`. Add tests
  in `frontend/tests/components/tips.test.tsx` (unit-start display once, header access, withdrawn
  Tip hidden, accessibility labels, RTL render). Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T207 Extend the Maestro flow `frontend/tests/e2e/us1-lesson.yaml` (T066): the course screen
  shows the A1 section and the unit's can-do goal; the unit-start Tip appears and is dismissed; the
  introducing exercise shows the "new" marker and meaning; the Tips button opens the Tip sheet
  mid-lesson.
- [X] T210 [P] **R-19, language-independent part**: confirm the CEFR Companion Volume's terms of
  use (quoting or adapting level names and can-do descriptors in a commercial app, and the
  attribution required) from the Council of Europe's own pages, and record the result in
  `docs/curriculum/licence-audit.md` (research A20). Until it is cleared, `Unit.cefrRef` may name
  a scale but no descriptor text is copied. FSRS and Duolingo's half-life regression are audited
  by the future spaced-repetition spec, not here.
- [X] T211 [P] Write `docs/curriculum/authoring.md`: how to author sections, units and can-do
  statements, learning items and prerequisites, introductions and Tips, with the teach-before-test
  rules and each `checkCurriculum` code. Link it from `docs/languages/adding-a-language.md` (T167).

**Checkpoint**: the dev course follows the curriculum structure, the pack builder enforces teach
before test for Yoruba and `zz-synthetic`, and per-item outcomes are recorded on the device.

---

## Phase 3B: Design system, themes and safe areas (FR-075 to FR-078; constitution v2.1.0; added 2026-11-29)

**Goal**: the design system in `docs/design/` becomes a permanent part of the app. A typed theme
module is generated from `tokens.json` (semantic tokens only), provided by a `ThemeProvider` and
read through `useTheme()`. Light and dark themes follow the device, with a System, Light or Dark
setting. The fonts are bundled, every screen respects the safe area, raw colours are banned by
lint, the existing screens and components match the design system, and contrast is checked in
both themes (research A21).

**Independent Test**: in CI, `soro theme generate --check`, the `soro/no-raw-colors` lint rule and
`soro a11y contrast` pass, and every screen test renders in both themes at iPhone 15 safe-area
metrics (SC-026, SC-027, SC-028). On the iPhone 15, switch between System, Light and Dark
mid-lesson and with the device appearance, and check safe areas and stacked marks offline
(T225; spec User Story 1 scenarios 11–14).

**Order**: T212 → T213. T214 → T215, which is switched on in the same pull request as T222. T216
→ T217 → T218. T219 and T220 after T217. T221 after T217 and T219. T222 after T218, T220 and
T221. T223 any time after T213. T224 after T222. T225 last. Phase 3B does not depend on Phase 3A;
Phase 3A's UI tasks (T204–T206) build on it if it lands first.

### Tests and implementation (test-first where it touches logic)

- [X] T212 [P] **(test-first)** Write tests in `tools/tests/theme-generate.test.ts` for the theme
  generator (research A21), seen to fail first:
  - every semantic token resolves to a hex value for every theme in `color.themes`, through its
    `{primitive}` alias;
  - the output contains no primitive names and no token without a theme map;
  - an alias to an unknown primitive, a semantic token missing a declared theme, and a semantic
    token aliasing another semantic token are rejected with the token name;
  - names become camelCase (`surface-sunken` → `surfaceSunken`, `display-xl` → `displayXl`);
    `px` values become numbers; `letterSpacing` in `em` becomes points;
  - each type style maps its family and weight to a registered font name, and a weight with no
    bundled font is rejected;
  - the output is deterministic, and `--check` fails when the file on disk differs.
- [X] T213 Implement `tools/src/commands/theme-generate.ts` and `pnpm soro theme generate
  [--check]`, so that T212 passes. It writes `frontend/src/ui/theme.generated.ts` (typed
  `themes`, `type`, `space`, `radius`, `size`, `shadow` and `motion` exports). Commit the output.
  Add `soro theme generate --check` to `pnpm lint`, and add `prestart`, `preios`, `preandroid`
  and `pretest` scripts in `frontend/package.json` that regenerate it.
- [X] T214 [P] **(test-first)** Write tests in `tools/tests/lint-no-raw-colors.test.ts` for the
  `soro/no-raw-colors` ESLint rule: hex, `rgb()`, `rgba()`, `hsl()`, `hsla()` and named colour
  strings in `frontend/app/**` and `frontend/src/**` are errors, in JSX props, style objects and
  template literals; `transparent` and non-colour strings are allowed; the generated module is
  exempt; importing `docs/design/tokens.json` or `frontend/src/ui/tokens.ts` from the frontend is
  an error (SC-027).
- [X] T215 Implement the rule in `eslint-rules/no-raw-colors.js` and register it for `frontend/`
  in `eslint.config.js`, so that T214 passes. Switch it on in the same pull request as T222, so
  `pnpm lint` stays green.
- [X] T216 [P] **(test-first)** Write tests in `frontend/tests/components/theme.test.tsx`, seen to
  fail first:
  - `resolveScheme(preference, deviceScheme)`: `system` follows the device (and an unknown
    device scheme reads as light), `light` and `dark` override it;
  - `ThemeProvider` with `useTheme()` gives the generated values for the resolved scheme;
  - changing the device scheme while on `system` restyles in place: a stateful child keeps its
    state (SC-028);
  - an unknown stored preference reads as `system`.
- [X] T217 Implement `frontend/src/ui/theme.tsx` (`ThemeProvider`, `useTheme`, `resolveScheme`)
  so that T216 passes. Mount it in `frontend/app/_layout.tsx` and set the status bar style from
  the resolved scheme.
- [X] T218 Add the theme setting (FR-075), test-first: tests in
  `frontend/tests/components/settings-appearance.test.tsx` cover the Appearance section in the
  settings shell (T045) with a System / Light / Dark segmented control (radio roles, selected
  state, labels from `frontend/locales/en/settings.json`), writing `theme` to the device
  `settings` table (data-model.md), restoring it on start, and applying it immediately. Then
  implement `frontend/src/settings/Appearance.tsx`, a shared `SegmentedControl` in
  `frontend/src/ui/`, and the store wiring. Syncing `theme` with the other learner settings is
  part of T101.
- [X] T219 Bundle the fonts (FR-077): add `expo-font`, `expo-splash-screen` and the
  `@expo-google-fonts/noto-serif-display`, `@expo-google-fonts/instrument-sans` and
  `@expo-google-fonts/noto-sans` packages; register each weight the generated type styles use
  in `frontend/src/ui/fonts.ts`; load them in `frontend/app/_layout.tsx` with the splash screen
  held until they load (the app continues on system fonts if loading fails, so a lesson is never
  blocked). Copy the OFL texts to `frontend/assets/fonts/LICENSES/`. Add tests in
  `frontend/tests/components/fonts.test.tsx`: every type style's font is registered; every
  `target-*` style uses the target or display family; every registered font is a bundled module,
  never a URL. `tools/tests/font-coverage.test.ts` checks that every target font covers every
  letter and mark of every production language profile (research A21).
- [X] T220 Safe areas at the root (FR-076): `SafeAreaProvider` in `frontend/app/_layout.tsx`, a
  shared `Screen` component in `frontend/src/ui/Screen.tsx` that paints `bg` and pads the insets
  per edge, and bottom sheets and bars (the feedback panel, the lesson bottom bar) that run their
  background under the home indicator and pad their content by the inset. Add the test helper
  `frontend/tests/helpers/safe-area.tsx` (iPhone 15 metrics) and tests in
  `frontend/tests/components/safe-area.test.tsx`: `Screen` pads each edge it owns, and every
  screen and gate in `frontend/app/` and `frontend/src/{db,lesson}` keeps its content inside the
  insets (SC-027).
- [X] T221 Restyle the shared components in `frontend/src/ui/` to match `docs/design/bundle.css`,
  reading only `useTheme()`:
  - `Button`: primary, secondary and ghost; `size-touch` height; the solid bottom edge that
    compresses on press; the disabled state;
  - `Text` with the interface and display styles, and `TargetText` with the `target-*` styles;
  - `StatusBadge` with Lucide icons beside the words (adds `lucide-react-native` and
    `react-native-svg`);
  - `ProgressBar` (`accent` fill on `surface-sunken`, `size-progress`, with the count label);
  - new `WordTile`, `ChoiceOption`, `AnswerField`, `IconButton` and `Icon`, used by T222.

  Delete `frontend/src/ui/tokens.ts`. Extend `frontend/tests/components/ui.test.tsx`: each
  component renders in both themes with that theme's values, keeps its role, label and minimum
  size, and exposes its selected and disabled states to screen readers.
- [X] T222 Restyle the existing screens to the design system, using `docs/design/screens.md` as
  the starting layout: the course screen (unit card on `brand-field`, lesson nodes for
  completed, current, unlocked and locked); the lesson runner (header with close button, progress
  and count; bottom bar with the primary action); the seven exercise types in
  `frontend/src/exercises/` (`WordBankBuild`, `TypeTranslation`, `TypeMissingWord`,
  `SelectMissingWord`, `ChooseTranslation`, `MatchPicture`, `MatchPairs`) on `WordTile`,
  `ChoiceOption` and `AnswerField`; the feedback panel as a sheet per outcome (verdict with icon,
  label, the correct form in a `target-*` style, one line per dimension); the completion screen
  (medallion, `display-xl`); the settings screen; and the database and engine gates. Features
  that do not exist yet (tab bar, course switcher, downloads, stats) are not built. Every
  existing screen test also renders in the dark theme and at iPhone 15 metrics, and RTL renders
  still pass. Switch on T215 in the same pull request.
- [X] T223 [P] Contrast in every theme (SC-026), test-first: rewrite
  `tools/tests/a11y-contrast.test.ts` (a pair failing only in dark is reported with its theme; a
  theme added to `tokens.json` is checked with no code change; the shipped tokens pass), then
  rewrite `tools/src/commands/a11y-contrast.ts` to read `docs/design/tokens.json` and check the
  research A21 pair list in every theme. `pnpm a11y` runs it in CI.
- [X] T224 Update `docs/design/screens.md` so it describes the screens as built in T222, noting
  what is still to come (FR-078).
- [ ] T225 Manual check on the developer's iPhone 15: Light, Dark and System (including changing
  the device appearance mid-lesson and with the feedback panel open); safe areas on every screen;
  Yoruba stacked marks in the bundled fonts in airplane mode; and the largest Dynamic Type size.
  Record the results in `docs/launch/device-checks.md`. The Android half is part of T158.

### Follow-up: navigation, settings and the cool dark theme (design update 2026-11-29)

The design system in `docs/design/` was updated after testing on the iPhone 15. The dark-theme
neutrals are now a cool slate with a faint indigo cast; the light-theme control border is darker;
README "Navigation" adds `TabBar`, `ScreenHeader` and `SettingsGroup`; calls to action in settings
sit on `surface`, never `brand-field`; and destructive actions are text buttons. This block brings
the app in line before Phase 6. **Order**: T227 → T228 → T229 → T230 → T231 → T232; T225 (the manual
check) runs after them.

- [X] T227 Regenerate `frontend/src/ui/theme.generated.ts` from `docs/design/tokens.json`
  (`pnpm soro theme generate`), and confirm `soro a11y contrast` passes in both themes.
  Test-first in `tools/tests/a11y-contrast.test.ts`: `border-strong` is checked on every surface,
  including `surface-sunken` (the TextField and AnswerField ground), and `incorrect` text on `bg`
  and `surface` (destructive text buttons and field errors).
- [X] T228 **(test-first)** Build `TabBar`, `ScreenHeader` and `SettingsGroup` (with
  `SettingsRow`, `SettingsCallout` and `SettingsContent`) in `frontend/src/ui/`, and a
  `destructive` Button variant, to match README "Navigation" and `bundle.css`. Tests in
  `frontend/tests/components/navigation-ui.test.tsx`: roles (tablist and tab with its selected
  state, the back button, header, row buttons), labels, `size-touch` and 64 pt row minimums, the
  home-indicator inset, each value from the theme in both themes, and RTL. Lucide icons added:
  book-open (Learn) and chevron-right (rows), mirrored in right-to-left layouts with the back
  chevron. New locale namespace `frontend/locales/en/nav.json`.
- [X] T229 **(test-first)** Apply the navigation rules: Learn (the course) and Settings move into
  `frontend/app/(tabs)/` with the TabBar (`expo-router/js-tabs`); Downloads and the account
  screens are pushed on the root native stack with a ScreenHeader and Back (the iOS swipe-back
  gesture and Android back button stay on); lessons and the completion screen open as
  full-screen modals with no gesture and only the close button, which returns to the tabs beneath
  (`dismissTo`). Every route file is classified in `frontend/src/navigation/routes.ts`, which also
  sets the stack options. Tests in `frontend/tests/components/navigation.test.tsx`: every file in
  `frontend/app/` is classified; every pushed route renders a back control that goes back
  (anonymous and signed in), falling back to the course with nothing beneath; tab screens have
  none; modal and pushed stack options. The course screen loses its Settings button (the tab bar
  replaces it); tab screens leave the bottom inset to the tab bar (safe-area test).
- [X] T230 **(test-first)** Restyle the Settings and Account screens with SettingsGroup per
  `docs/design/screens.md` 7: each registered section renders its own group, and a section's
  footer sits below all the groups. Appearance; Lessons (a Downloads row with a chevron, then the
  Wi-Fi only switch; the listening and speaking switches join it in T109 and T118); Account: for
  anonymous learners the call to action on `surface` with a `primary` "Create an account" button
  and "Delete my data" as a destructive text button below the groups; for signed-in learners a row
  with their email that pushes a new Account screen (`frontend/app/account/manage.tsx`: the
  email, a Sign out row, and "Delete account" as a destructive text button). Tests in
  `settings.test.tsx`, `account.test.tsx` and `downloads.test.tsx`.
- [X] T231 Update `docs/design/screens.md` "Built" notes for the tab bar, headers, Settings,
  Account and Downloads. Restore the repository-added notes the design re-export dropped
  (README "Added in the repository": NewItem, TipSheet, SectionHeader, the unit card's Tips
  action, the lesson node badge, TextField and InfoCard; `bundle.css` styles; screens.md sections
  10 and 11), and record where the app deviates from `bundle.css` because no token matches.
- [X] T232 **(test-first)** Decisions after review (2026-11-29). Signed-in learners delete only
  through "Delete account" on the Account screen; Settings never shows them "Delete my data"
  (`docs/design/screens.md` 7 says so explicitly). The lesson-complete account invitation
  (`frontend/src/identity/Invitation.tsx`) moves onto `surface` with a `primary` button and a
  "Not now" text button, like the settings call to action, so the medallion is the only
  `brand-field` element on that screen. InfoCard loses its `brand` variant. README "Colour" now
  says calls to action never use `brand-field` on any screen. Tests in
  `frontend/tests/identity/invitation.test.tsx`: the card's colours in both themes, and the
  medallion as the only `brand-field` element on the completion screen.

**Checkpoint**: every existing screen follows the design system in both themes, inside the safe
area, with bundled fonts; CI blocks raw colours, theme drift and contrast failures.

---

## Phase 4: User Story 4 — learn fully offline without losing progress (Priority: P2)

**Goal**: download lessons atomically and resumably, complete them offline, and never lose
progress. Corrections and withdrawals reach downloaded lessons, and learners can delete
downloads.

**Independent Test**: download a unit, switch to airplane mode, complete lessons, force-quit
mid-lesson and resume, then reconnect. Correct one item and withdraw another, and check that both
changes arrive. Delete the download and check that progress is intact (quickstart scenarios 5–8).

### Tests for User Story 4 (merge tests are TDD)

- [X] T067 [P] [US4] **(TDD)** Write merge-law property tests in
  `engine/tests/property/sync-merge.test.ts`. The merge must be commutative, associative and
  idempotent. Completions and unlocks must never decrease. Applying the same ops more than once
  gives the same result as applying them once. In-progress attempts use HLC last-writer-wins
  with the `deviceId` tie-break. Settings use per-key last-writer-wins, and `micConsent` is never
  merged (contracts/engine-api.md "Sync merge"; data-model.md `lesson_attempts.hlc`,
  `learner_settings.key`).
- [X] T068 [P] [US4] **(TDD)** Write HLC tests in `engine/tests/unit/hlc.test.ts`: the clock is
  monotonic under wall-clock skew and regression, and ordering is deterministic.
- [X] T069 [P] [US4] **R-06**: build a prototype in `spikes/r06-resumable-download/` that tests
  resumable, Range-based downloads with the current `expo-file-system` against Supabase Storage,
  including killing the app at 50%. Record the result in research.md R-06.
- [X] T070 [P] [US4] Write pack manager tests in `frontend/tests/packs/manager.test.ts`:
  - staging, then verify, then rename, then install (FR-038);
  - resume without re-fetching bytes (FR-060, SC-020);
  - a storage-full failure is clean;
  - deleting a download keeps progress (FR-039);
  - Wi-Fi-only blocks mobile-data downloads (FR-059).
- [X] T071 [P] [US4] Write pgTAP tests in `backend/tests/pgtap/sync.test.sql` and
  `backend/tests/pgtap/content-updates.test.sql`. A learner can read and write only their own
  progress rows. `sync_push` is idempotent by `op_id` (data-model.md `sync_ops_applied.op_id`).
  `content_updates` returns revisions after a given cursor.

### Implementation for User Story 4

- [X] T072 [US4] Implement `hlcNow`, `merge` and `applyOps` in `engine/src/sync/hlc.ts` and
  `engine/src/sync/merge.ts`, so that T067 and T068 pass.
- [X] T073 [US4] Create the server migration `backend/supabase/migrations/0003_progress.sql`. It
  covers data-model.md tables `lesson_completions`, `lesson_unlocks`, `lesson_attempts`
  (including data-model.md `lesson_attempts.hlc` and `device_id` for last-writer-wins),
  `learner_settings` and `sync_ops_applied` (data-model.md `sync_ops_applied.op_id` as the
  UUIDv7 primary key that makes sync idempotent). RLS is limited to the owner, and a 30-day prune
  job runs for `sync_ops_applied` (`pg_cron`).
- [X] T074 [US4] Implement the `sync_push` and `sync_pull` RPCs in
  `backend/supabase/migrations/0004_sync_rpc.sql`, following contracts/backend-api.md "Sync".
  They are idempotent by `opId` and have the same semantics as the engine merge. A Deno test in
  `backend/tests/functions/sync-parity.test.ts` checks parity with the engine merge.
- [X] T075 [US4] Create the server migration `backend/supabase/migrations/0005_content.sql`. It
  covers data-model.md tables `packs` (with `bytes`) and `content_revisions` (with `action` limited
  to corrected or withdrawn), plus the `list_packs` and `content_updates` RPCs from
  contracts/backend-api.md "Content delivery".
- [X] T076 [US4] Implement the `pack-download-url` Edge Function in
  `backend/supabase/functions/pack-download-url/index.ts`. It returns short-lived signed URLs for
  each file, and Range requests must be honoured. Add a test in
  `backend/tests/functions/pack-download-url.test.ts`.
- [X] T077 [US4] Implement the pack manager in `frontend/src/packs/manager.ts`:
  - it shows `totalBytes` before download (FR-059);
  - it downloads into `packs/.staging/` with Range resume;
  - it verifies, then installs atomically (contracts/lesson-pack.md rules 1–5);
  - it fetches only changed files (FR-060);
  - it respects the data-model.md device setting `settings.wifiOnly`.

  T070 must pass.
- [X] T078 [US4] Implement the content update client in `frontend/src/packs/updates.ts`:
  - on reconnect it calls `content_updates` from data-model.md `content_cursor.last_revision`;
  - it applies withdrawals to data-model.md `withdrawn_items` immediately, even on mobile data;
  - it queues corrected files for the next download under Wi-Fi-only (research A7; FR-013).

  Add a test in `frontend/tests/packs/updates.test.ts`.
- [X] T190 [US4] Fetch the latest course outline when online (decided 2026-11-28). The outline
  (sections with their levels, units with their order, stage and can-do text, and lesson IDs in
  order; amended 2026-11-29 for Phase 3A) becomes its own small signed file per
  course, published with the packs and verified with the same release keys. When online, the app
  fetches it and uses the newest version available, either that file or the `outline` inside any
  installed pack's `course-config.json`, so learners see newly added lessons without first
  downloading a newer lesson. The outline inside packs remains the offline fallback (Phase 3,
  T059). Cover it in `contracts/lesson-pack.md` and `contracts/backend-api.md`, with tests in
  `frontend/tests/packs/outline.test.ts` (a newer fetched outline wins, a tampered one is refused,
  offline falls back to the pack outline).
- [X] T079 [US4] Extend the engine session to exclude exercises whose `dependsOnItemIds` intersect
  the withdrawn items, treating them as skipped. This is in `engine/src/session/withdrawn.ts`
  (data-model.md `Exercise.dependsOnItemIds`), with a TDD test in
  `engine/tests/unit/session-withdrawn.test.ts` written first.
- [X] T080 [US4] Implement the sync client in `frontend/src/sync/client.ts`:
  - it appends ops to data-model.md `sync_outbox` (with `op_id` as UUIDv7);
  - it pushes and pulls on reconnect, on app start, on return to the foreground, and every 60
    seconds while the app is open (no Realtime), which meets SC-014;
  - it merges with the engine;
  - it retries until acknowledged, so nothing is lost.

  Add a test in `frontend/tests/sync/client.test.ts`.
- [X] T208 [US4] **(TDD)** Per-item history sync (FR-073), written first. Extend the merge-law
  property tests (T067) for `recordItemOutcomes`: union by `outcomeId`, idempotent, commutative,
  never decreasing. Extend the pgTAP tests (T071): owner-only RLS on `learning_item_outcomes`, no
  update or delete by the learner, a payload with any text field is rejected, duplicate
  `outcomeId`s are ignored, and `delete_identity` removes every row.
- [X] T209 [US4] Implement T208: add `learning_item_outcomes` (data-model.md server data) to
  `backend/supabase/migrations/0003_progress.sql` (T073), the `recordItemOutcomes` op to
  `sync_push` and `itemOutcomes` to `sync_pull` (T074; contracts/backend-api.md "Sync"), and in
  the sync client (T080) queue one op per answer attempt from `item_outcomes` rows not yet synced,
  marking them synced on acknowledgement. Pulled rows are added to `item_outcomes`, so a second
  device sees the same history.
- [X] T081 [P] [US4] Create the downloads UI in `frontend/app/downloads/index.tsx`. It shows the
  size before download, an "available offline" indicator, and a delete action. It also adds a
  Wi-Fi-only toggle to the settings shell (T045). Copy lives in `frontend/locales/en/downloads.json`. Add a test in
  `frontend/tests/components/downloads.test.tsx`. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T082 [US4] Wire offline behaviour into the lesson runner (T061). Opening a lesson that is not
  downloaded while offline shows a "needs download" message. Resuming after a force-quit continues
  from data-model.md `attempts.state`.
- [X] T083 [US4] Write the Maestro flows `frontend/tests/e2e/us4-offline.yaml`,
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

- [X] T084 [P] [US5] Write age-screen tests in `frontend/tests/identity/age-screen.test.tsx`:
  - the cutoff is never rendered;
  - the date of birth is never persisted;
  - the result is stored per data-model.md `age_screen` (`admitted`, `band`, `policy_version`,
    `country`);
  - a blocked result persists across relaunch;
  - a region outside the launch markets is blocked (data-model.md
    `RegionalAgePolicy.default`).
- [X] T085 [P] [US5] Write pgTAP tests in `backend/tests/pgtap/identity.test.sql`:
  - `learner_identities` has no date-of-birth column (data-model.md
    `learner_identities.age_band`);
  - RLS limits rows to the owner;
  - `delete_identity` cascades through progress, settings and usage events, and is transactional;
  - `deletion_requests.source` is either app or web.
- [X] T086 [P] [US5] Write Deno tests in `backend/tests/functions/accounts.test.ts` for
  `merge_anonymous_into_account` (anonymous progress merged, nothing lost or duplicated, and the
  anonymous identity removed), `delete_my_identity`, `web_deletion_request` (code check, rate
  limiting) and `support_recover_account` (admin only).

### Implementation for User Story 5

- [X] T087 [P] [US5] Create `content/policy/regional-age-policy.json` with GB, US and CA at 13, a
  default of not admitted, and a version (data-model.md `RegionalAgePolicy.countries`). Validate
  it against T018.
- [X] T088 [US5] Create the age screen in `frontend/app/age-screen.tsx` and
  `frontend/src/identity/age.ts`:
  - the country comes from `expo-localization` (research A10);
  - the date of birth is held only in component state;
  - the band is computed on the device, and the result is written to `age_screen`;
  - the blocked message is neutral.

  Copy lives in `frontend/locales/en/age.json`. T084 must pass. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T089 [US5] **R-03**: confirm the Supabase email-code length, expiry and rate limits, custom
  SMTP in the UK or EU, and `pg_cron` availability. Apply them in `backend/supabase/config.jsonc`
  (10-minute expiry, 5 attempts, 5 codes per hour, per spec Assumptions), and record the result in
  research.md R-03.
- [X] T090 [US5] Create the migration `backend/supabase/migrations/0006_identity.sql`. It covers
  data-model.md tables `learner_identities` (`age_band`, `age_policy_version`, `country`,
  `reinstall_safe`), `deletion_requests` (data-model.md `deletion_requests.source`, limited to
  `app` or `web`) and `support_recovery_requests`, plus the
  `register_identity` RPC and the `delete_identity(id)` function, which is transactional (FR-049).
  Repoint the `identity_id` foreign keys of the Phase 4 tables (`lesson_completions`,
  `lesson_unlocks`, `lesson_attempts`, `learner_settings`, `learning_item_outcomes`,
  `sync_ops_applied`, `sync_clocks`; 0003_progress.sql, which references `auth.users` until
  then) to `learner_identities(id) on delete cascade`, and extend `sync.test.sql` (T208) so that
  `delete_identity` itself removes every row. Reuse `sync_state.device_id` on the device as
  `identity.device_id` (added 2026-11-29, Phase 4).
- [X] T091 [US5] **R-07**: build a prototype of reinstall survival in `spikes/r07-reinstall/`,
  covering the iOS Keychain and Android Block Store or Auto Backup. Record the behaviour matrix in
  research.md R-07.
  *(2026-11-29: matrix recorded from documentation; decided iOS reinstall-safe, Android not at
  launch, Block Store revisited at T158. The probe still needs running on the iPhone 15, and on a
  Soro build once the Apple Developer membership exists.)*
- [X] T092 [US5] Implement the identity bootstrap in `frontend/src/identity/bootstrap.ts`:
  - after the age screen admits the learner, restore the credential from `expo-secure-store` (or
    from the R-07 mechanism), otherwise call `signInAnonymously`;
  - call `register_identity`;
  - set `identity.reinstall_safe` (data-model.md device table `identity`; FR-040, FR-041).

  Add a test in `frontend/tests/identity/bootstrap.test.ts`.
- [X] T093 [US5] Implement email-code sign-up, sign-in and linking in
  `frontend/src/identity/email-code.ts`. Use the R-02 outcome: link the anonymous user with
  `updateUser({email})`, or use the workaround. There are no password fields. Rate-limit errors
  map to `RATE_LIMITED` with a retry time (FR-043). Add a test in
  `frontend/tests/identity/email-code.test.ts`.
- [ ] T094 [P] [US5] Implement Google and Apple sign-in and linking in
  `frontend/src/identity/oauth.ts`, using `linkIdentity` and `signInWithIdToken`. **First** run the
  R-02 spike's `oauth-link` step for Google, and for Apple once the Apple Developer membership
  exists, and record the results in research.md R-02 (both were untested in T011). Add a test in
  `frontend/tests/identity/oauth.test.ts`.
  *(2026-11-29: built and tested against mocks; providers hidden until checked
  (`SORO_OAUTH_PROVIDERS`). Left open until the `oauth-link` step passes; free Google setup steps
  are in research.md "R-02 additions".)*
- [X] T095 [US5] Implement the `merge-anonymous` Edge Function in
  `backend/supabase/functions/merge-anonymous/index.ts`. It applies the anonymous op-log with the
  engine merge, then deletes the anonymous identity (FR-045). T086 must pass for this function.
- [X] T096 [US5] Create the account invitation component and scheduling in
  `frontend/src/identity/Invitation.tsx` and `frontend/src/identity/invitation-schedule.ts`:
  - it appears after the first completed lesson, then not until at least the next unit is
    completed;
  - it never appears mid-lesson and can always be dismissed;
  - it shows the "at risk" notice when `reinstall_safe` is false;
  - for 13–17s it uses neutral wording from `frontend/locales/en/invite.json`, keys `invite.teen.*`
    (FR-041, FR-042, FR-044).

  Add a test in `frontend/tests/identity/invitation.test.tsx`. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T097 [US5] Create the account screens in `frontend/app/account/`: sign up, sign in (email
  code, Google, Apple), sign out with a warning about progress that has not synced and an offer to
  sync first (FR-047), delete account with explicit confirmation (FR-048), and a link to contact
  support for recovery (FR-043). Add an Account section to the settings shell (T045) as the
  entry point. Add a test in `frontend/tests/components/account.test.tsx`. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T098 [US5] Implement the `delete-identity` Edge Function in
  `backend/supabase/functions/delete-identity/index.ts`. It calls `delete_identity`, deletes the
  `auth.users` row, and records `deletion_requests`. If the learner is offline, the client shows
  the `OFFLINE_REQUIRED` message (FR-049).
- [X] T099 [US5] **R-17**: build the web deletion page in `backend/deletion-page/index.html`
  (static, with no tracking) and the `web-deletion` Edge Function in
  `backend/supabase/functions/web-deletion/index.ts`. It verifies ownership with an email code,
  then runs the same deletion path, and is rate-limited (FR-049, SC-018). Record the hosting
  decision in research.md R-17.
- [X] T100 [US5] Implement the `support-recover` Edge Function, admin role only, in
  `backend/supabase/functions/support-recover/index.ts`. It records the request in
  `support_recovery_requests`. Add the `soro support recover` command in
  `tools/src/commands/support-recover.ts` (contracts/tools-cli.md).
- [X] T101 [US5] Extend the sync client (T080) for cross-device settings sync, including `theme`
  (T218, FR-075). Settings use per-key last-writer-wins, and `micConsent` stays on the device (data-model.md
  `learner_settings.key`; FR-046). Sign-out removes the account's data from the device.
- [X] T102 [US5] Write the Maestro flows `frontend/tests/e2e/us5-age-screen.yaml`,
  `us5-account.yaml` (with an email code captured from Mailpit), `us5-second-device.yaml` and
  `us5-delete.yaml`, following quickstart scenarios 1, 2, 9, 10 and 12.
  - `us5-age-screen.yaml` asserts that the first exercise appears within 60 seconds of first
    launch (SC-012).
  - `us5-second-device.yaml` times how long a completion takes to appear on the second device,
    and asserts it is within 1 minute (SC-014).

  *(2026-11-29: written, not yet run; Maestro runs once R-10 (T145) sets it up. The US1 and US4
  flows now pass the age screen first with `_admit.yaml`.)*

**Checkpoint**: identity, accounts, sync across devices, and deletion in the app and on the web
all work. The spec's privacy rules hold.

---

## Phase 6: User Story 2 — learn by listening (Priority: P2)

**Goal**: listening exercises with unlimited replay at normal and slow speed, "can't listen now",
a listening off switch, and accessible alternatives.

**Independent Test**: spec User Story 2, "Independent Test".

### Tests for User Story 2

- [X] T103 [P] [US2] **(TDD)** Write session tests for listening in
  `engine/tests/unit/session-listening.test.ts`. `skipModality('listening')` removes the remaining
  listening exercises without recording errors. Listening turned off excludes them.
  Audio-dependent speaking exercises (`listenRepeat`, `dialogueRespond`) are presented as their
  replacement in both cases (data-model.md `Exercise.replacementExerciseId`; FR-032). Completion is
  unaffected (FR-027, FR-028, FR-029).
- [X] T104 [P] [US2] Write component tests in
  `frontend/tests/components/exercises/listening.test.tsx`. Replay is unlimited. Slow playback is
  available. The screen-reader alternative is offered (data-model.md
  `Exercise.accessibleAlternative`; FR-032).

### Implementation for User Story 2

- [ ] T105 [US2] **R-08**: confirm that `expo-audio` supports playback rate with pitch correction
  on both platforms. Run a native-speaker listening test of AAC-LC 48 kbps mono at 0.7×, and
  measure a real lesson's size. Record the results in research.md R-08. If pitch correction is
  unavailable, add pre-rendered slow files to `tools/src/commands/pack-build.ts`.
  *(2026-11-29: pitch correction is confirmed from the module source on both platforms, and a
  local clip has been measured (research.md "R-08 results"). Kept open until approved Yoruba
  audio exists (R-13; AI-generated only), for the native-speaker listening test and a real
  lesson's size.)*
- [X] T106 [US2] Implement `skipModality`, including replacing audio-dependent speaking exercises,
  in `engine/src/session/index.ts`, so that T103 passes.
- [X] T107 [P] [US2] Create an audio player service in `frontend/src/lesson/audio.ts`. It plays
  normal and slow audio with unlimited replay, and treats a load failure as a media failure, so
  the exercise is skipped without penalty. Add a test in `frontend/tests/lesson/audio.test.ts`.
- [X] T108 [US2] Create listening exercise components in `frontend/src/exercises/`:
  `TypeWhatYouHear`, `ChooseWhatYouHear` and `BuildWhatYouHear` (FR-007). Each has an accessible
  alternative and passes T104. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T109 [US2] Add a "can't listen now" action to the lesson runner, and add a listening on/off
  switch to the Lessons group of the settings screen (`frontend/src/settings/Lessons.tsx`,
  T230), using the data-model.md device table `settings`. Copy
  lives in `frontend/locales/en/settings.json`. Extend `frontend/tests/components/settings.test.tsx`
  and add `frontend/tests/components/cant-listen.test.tsx`. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T110 [US2] Write the Maestro flow `frontend/tests/e2e/us2-listening.yaml`: replay, slow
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
(T119) selects it. If nothing passes, set `source: "none"` in `content/languages/yo/speech.json`.

### Tests for User Story 3 (scorer tests are TDD)

- [X] T111 [P] [US3] **(TDD)** Write tests in `engine/tests/unit/speech-score.test.ts` for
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
- [X] T112 [P] [US3] **(TDD)** Write tests in `engine/tests/unit/speech-verify.test.ts` and
  `engine/tests/synthetic/speech.test.ts` for `scoreVerifiedWords`. Mismatched word indexes are
  rejected. The `zz-synthetic` profile (`segmentation: none`) scores per character token.
- [X] T113 [P] [US3] **(TDD)** Write session tests in
  `engine/tests/unit/session-speaking.test.ts`:
  - `speechSource: "none"`, or speaking turned off, means no speaking exercises are presented;
  - `speechUnavailable()` replaces exercises with a non-speaking `replacementExerciseId`, or skips
    them when the replacement is itself a speaking exercise or is missing (data-model.md
    `Exercise.replacementExerciseId`; FR-025, FR-032);
  - completion is unaffected.
- [X] T114 [P] [US3] Write frontend tests in `frontend/tests/speech/availability.test.ts` and
  `frontend/tests/components/exercises/speaking.test.tsx`:
  - the consent gate appears before the first recording;
  - a denied or revoked microphone permission means the exercise is skipped or replaced;
  - word states use an icon and text, and are announced by screen readers (FR-023);
  - there is no replay control and no self-assessment control;
  - the recording file is deleted after scoring (FR-026).

### Implementation for User Story 3

- [X] T115 [US3] Implement `scoreSpeechCandidates` and `scoreVerifiedWords` (Needleman–Wunsch
  token alignment, the per-word edit-distance ratio, and the threshold) in
  `engine/src/speech/index.ts`, so that T111 and T112 pass (research A11). Results follow the
  data-model.md "Answer attempt" shape: `words[].status` (recognised or not recognised) and
  `recognisedShare`, with `outcome` from contracts/engine-api.md.
- [X] T116 [US3] Extend the engine session with `speechSource` handling and `speechUnavailable()`
  in `engine/src/session/speaking.ts`, so that T113 passes.
- [X] T117 [US3] **Depends on T125**, which creates `ai/src/interfaces.ts`. Add the `SpeechSource`
  interface (`isAvailable()`, `capture()`, and `check()`, which returns candidates or verified
  words) to `ai/src/interfaces.ts`, following
  contracts/ai-interface.md `SpeechToText.transcribe` and `.verify`. Read the speech routing from
  the signed `course-config.json` (`language.speech`, from the bundle, T173) in
  `frontend/src/speech/routing.ts` (data-model.md "Speech routing").
  *(2026-11-29: done ahead of T125 and T173, as decided by the maintainer: `ai/src/interfaces.ts`
  was created with the speech types only, exported as `@soro/ai/interfaces`, and T125 now extends
  it. The routing reads `language.speech` from the course configuration the current pack builder
  already signs; T173 changes only where the builder gets it from. `SPEECH_ADAPTERS` is empty
  until T120–T122, so every route behaves as `none`.)*
- [X] T118 [US3] Create the speaking exercise components in `frontend/src/exercises/`:
  `ListenRepeat`, `ReadAloud`, `SpeakTranslation` and `DialogueRespond` (FR-008). Add the
  speak-instead-of-typing option to typed exercises; it is hidden when speech checking is
  unavailable or the source is `none` (FR-009, FR-025). Build the `WordResults` view with icons,
  text and screen-reader announcements. Add the microphone consent screen, with copy in
  `frontend/locales/en/speaking.json`, plus "can't speak now" and the speaking setting (a switch in the Lessons group
  of the settings screen, T230). Built with the design system (see "Design system" above; FR-077, FR-078).
  *(2026-11-29, confirmed by the maintainer: "Speak instead" is offered only for answers in the
  target language, because the speech source is the target language's, and whenever a source is
  usable and speaking is on. Tapping it without consent shows the consent card, as a
  learner-initiated action; "Not now" returns to typing. The mockup's live per-word
  status is not built: sources return results only when checked, so word states show in the
  feedback sheet (screens.md 4, 14).)*
- [ ] T119 [US3] **SPIKE R-05** *(open 2026-11-29: needs the ~150 labelled learner recordings, native
  speakers and the iPhone 15; until it selects a source, Yoruba stays on `source: "none"` and T120–T122
  are not started)* (runs alongside T111–T118): build the evaluation in
  `evals/speech/yo/`. The test set has about 150 learner-style recordings labelled per word, plus
  native-speaker recordings of clearly different phrases and mispronounced words. Evaluate in the
  order R-05a (platform recognisers, on-device-only mode, on the developer's iPhone 15; Android recognisers are evaluated in
  the pre-release Android check, T158), then R-05b
  (gateway speech-to-text models), then R-05c (verification mode). Score per-word accuracy,
  acceptance and rejection rates, latency, cost and privacy (zero retention). Calibrate
  `defaultAcceptThreshold` and `maxWordEditRatio` in `content/languages/yo/profile.json`. Record
  the selection in research.md R-05, and set the source in `content/languages/yo/speech.json`
  (T164). Any speech corpus used for the evaluation (for example ÌròyìnSpeech) must first be
  cleared by R-19 (T179). **Blocked by T148** for the consent terms: no one is recorded until the
  legal review signs them off. The recordings of learners and native speakers are test data, never
  shipped (decided 2026-11-29): store them outside this public repository (private content
  repository, T157, or private storage), get written consent from each speaker first, and
  follow `evals/speech/README.md` for the consent terms, storage and manifest.
  **Note (added 2026-12-04, T159):** speech matching must also accept "sh" as "ṣ": a recogniser
  that writes "she" must match "ṣe". Today `engine/src/speech/index.ts` folds each canonical form to
  one typed form, and `ṣ` folds to `s` (the first equivalence), so "she" does not match. Fix it with
  a test in `engine/tests/unit/speech-score.test.ts` before calibrating the thresholds.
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
- [X] T123 [US3] Write the Maestro flows `frontend/tests/e2e/us3-speaking-unavailable.yaml`
  (microphone denied, airplane mode with a gateway source, quickstart scenario 11) and
  `us3-speech-off.yaml` (`source: "none"` in the bundle's `speech.json`: no speaking exercises, and lessons
  complete; SC-007).
  *(2026-11-29: both written; dev lesson `l3` gained a speaking exercise, `l3.e11`, for them.
  `us3-speech-off.yaml` runs against the dev course as it is. `us3-speaking-unavailable.yaml` is
  pending a built speech source (T119–T121); see `frontend/tests/e2e/_prereqs.md`. Neither has
  run yet: Maestro in CI waits on R-10, T145.)*

**Checkpoint**: speaking works with the selected source, or is cleanly turned off. The rest of the
loop never depends on speaking.

---

## Phase 7A: Audio for all target-language text (FR-079 to FR-084, FR-107; added 2026-11-29)

**Goal**: every target-language word and sentence the learner sees can be heard. The prompt
autoplays (never over a screen reader), tiles and target-language options play when tapped, and
a tapped word in a sentence shows its meaning and plays. One approved clip per learning-item form,
reused, and one per sentence. Autoplay respects "Autoplay audio", "I can't use audio", listening
off and "can't listen now".

**Independent Test**: on the dev course, a word-bank exercise autoplays its prompt, a tile plays
when tapped and is still placed, a tapped sentence word shows its meaning; with VoiceOver on there
is no autoplay; with "Autoplay audio" off, listening off or after "can't listen now" there is no
autoplay but tap-to-hear works; with "I can't use audio" on, nothing plays and nothing offers to.

**Order**: T236 → T237 → T238 → (T239, T240, T241 in parallel) → T242. T243 belongs to the content
pipeline and depends on T233. Live clips for Yoruba wait on R-13 (T135); until then the dev
fixture's placeholder clips are used.

- [X] T236 **(TDD)** Audio coverage in content-schema and the pack builder (FR-082;
  data-model.md `ContentItem.audioItemId`). Add `audioItemId` to text content items; the referenced
  item must be an approved `audio` item whose `text` equals the text item's. The pack build fails
  (`AUDIO_MISSING`) when a learning-item form, or a target-language sentence shown as a prompt,
  option, tile or Tip example, has no approved clip, and fails (`AUDIO_DUPLICATE`) when one form
  has two different clips; it does not apply to a language whose `tts.json` has
  `provider: "none"` (T234). Pack verification on the device applies the same rule. Tests in
  `content-schema/tests/audio-coverage.test.ts`, `tools/tests/pack-build.test.ts` and the synthetic
  language. Update both dev fixtures with placeholder clips (as in `content/fixtures/README.md`
  "Audio") for every form and sentence, and update `content/fixtures/README.md`.
  *(2026-11-30: done. A prompt sentence with a blank (`___`) needs no clip, since playing it
  would give the answer away (accepted by the maintainer 2026-11-30). Until T234 adds `tts.json`, the rule applies
  to every language. The pack builder packs each text item's clip with it; `verifyPack` applies
  the same rule as rule 3's audio coverage, so `content verify` and the device both enforce it.
  The test helpers in `tools/tests/helpers/course.ts` and `content-schema/tests/pack-helpers.ts`
  add a clip per target text item unless a test opts out.)*
- [X] T237 Add the "Autoplay audio" switch (`autoplayAudio`, on by default, synced) to the Lessons
  group in `frontend/src/settings/Lessons.tsx`, with copy in `frontend/locales/en/settings.json`.
  Extend `frontend/tests/components/settings.test.tsx`. Built with the design system (see "Design
  system" above; FR-077, FR-078).
- [X] T238 Prompt autoplay (FR-079, FR-083) in `frontend/src/lesson/audio.ts` and the exercise
  frame. When an exercise appears, its prompt's clip plays once, unless a screen reader is running,
  "Autoplay audio" is off, "I can't use audio" is on, listening is turned off, or listening was
  skipped in this attempt ("can't listen now"); it stops when the exercise changes or the lesson
  closes. Every exercise with a target-language prompt gets a play control (the existing
  SpeakerButton), which works in all those cases except "I can't use audio". A clip that fails to
  load does not skip a reading/writing exercise (only an audio-only exercise is skipped, as now).
  Tests in `frontend/tests/lesson/autoplay.test.tsx`, covering every suppression case, and in both
  themes.
- [X] T239 [P] Tap-to-hear on word-bank tiles and target-language options (FR-080, FR-083). First
  add the affordance to `docs/design/` (README "WordTile" and "ChoiceOption": a small speaker icon
  on target-language tiles and options; the tap that selects also plays). Then update
  `frontend/src/ui/WordTile.tsx` and `frontend/src/ui/ChoiceOption.tsx`: a tap plays the item's
  clip and selects, places or removes it as before; nothing plays with "I can't use audio" on.
  Screen readers hear the label and the action as now, and the clip plays on activation. Tests in
  `frontend/tests/components/ui.test.tsx` and the exercise tests, both themes and RTL.
- [X] T240 [P] Word hints in sentences (FR-081). Add a `WordHint` component to `docs/design/`
  first (a small `surface` popover under the word with its meaning in `body`, pointing at the
  word; dismissed by tapping elsewhere or the close control), then build it in
  `frontend/src/ui/WordHint.tsx`. Target-language prompt sentences (`ItemText`, `BlankSentence`,
  the listening text version) make each word that is a learning-item form tappable, matched with
  the profile's tokenizer (never spaces); a tap shows the meaning from the learning item and plays
  the form's clip. No hint for a word that is the tested answer. Screen readers get each word as a
  button "word, meaning". Record it in `docs/design/screens.md`. Tests in
  `frontend/tests/components/word-hint.test.tsx`, both themes and RTL, plus the synthetic language
  (`segmentation: none`).
- [X] T241 [P] Pass the audio settings into the runner: autoplay is suppressed while
  `skippedModalities` includes `listening`, and tap-to-hear is hidden only by "I can't use audio"
  (FR-083). Extend `frontend/tests/components/cant-listen.test.tsx` and
  `frontend/tests/components/lesson-runner.test.tsx`.
- [X] T242 Write the Maestro flow `frontend/tests/e2e/us2-audio-everywhere.yaml` for the
  Independent Test above, and update `docs/design/screens.md` for every exercise screen's play
  control.
  *(2026-11-30: done; screens.md section 15. Maestro cannot hear, and on iOS cannot see the
  speaker icons, which are hidden from screen readers, so the flow checks the play controls, word
  hints and that tapping still selects; the flow ends with a by-ear checklist for the iPhone 15,
  including VoiceOver. It runs in CI once R-10 (T145) sets up Maestro.)*
- [ ] T243 **(TDD)** Pronunciation input for text-to-speech (FR-084). Add an optional `g2p` entry
  (`{ adapter, format }`) to the bundle's `tts.json` (contracts/language-bundle.md; T234), resolved
  as a registered adapter like validators, never by language name. `soro content synthesize`
  (T233) generates from the marked text by default; `--input phonemes` regenerates a rejected clip
  from the adapter's tone-marked transcription (IPA or the provider's phoneme format, as R-13
  found the provider accepts). The clip's provenance records `speechInput`
  (data-model.md `ContentItem.provenance`); its displayed text never changes, and the pack builder
  leaves `speechInput.value` out of packs. A provider that does not accept phoneme input refuses
  `--input phonemes` with a clear error. Implement the yoruba-g2p adapter in
  `tools/src/adapters/g2p/yoruba-g2p.ts` **only once R-19 (T179) clears yoruba-g2p**. Tests in
  `tools/tests/synthesize.test.ts` and `tools/tests/g2p.test.ts`, with a synthetic-language test
  adapter. Depends on T233, T234 and T135.
- [X] T304 Playback speed for target-language audio (FR-107; added 2026-12-28). An "Audio speed"
  control in the Lessons group of Settings (`frontend/src/settings/PlaybackSpeed.tsx`): 0.75×, 0.9×
  (the default, slightly slower than recorded) or 1×, with spoken labels in words. Stored as
  `playbackSpeed` (data-model.md `settings`), so it works offline and syncs like the other learner
  settings; restored on start and applied as soon as it is pulled. `frontend/src/lesson/audio.ts`
  plays every clip at it, pitch preserved, in every language, from the next play; slow play is about
  0.7 of it, never below 0.6× (0.6×, 0.65×, 0.7×; research.md R-08). Tests in
  `frontend/tests/components/playback-speed.test.tsx` and `frontend/tests/lesson/audio.test.ts`.
  How the slower rates sound, tones included, is part of T105's listening test.

**Checkpoint**: every target-language text the learner sees can be heard, autoplay never talks
over a screen reader and respects every audio setting, and packs stay under 3 MB.

---

## Phase 8: Content pipeline and AI layer (cross-story; can start after Phase 2, alongside Phase 3)

**Purpose**: language bundles, approval policies with Shadow Mode, AI drafting, automated
validation, the review and audit workflow, corrections and withdrawals, provenance, cost limits
and evals (Principle IV, v2.0.0). All of it is exposed through role-checked backend functions that
spec 002 can reuse.

**Four stages** (FR-085, 2026-11-30): design (8c.1, by the maintainer), raw content (drafting, checks
and review: 8b, 8b follow-up, 8c.2), exercise creation (8b follow-up), and personalisation (the
existing FR-021 re-queue, and the review node in 8e).

**Order**: 8a first, because pack build, the engine test helpers and the review functions read
bundles and approval records. 8b and 8c can then run in parallel. Every task that integrates an
external Yoruba resource waits for R-19 (T179). Tests use recorded fixtures only, and CI makes no
network calls.

### 8a. Language bundles and the approval-policy gate (TDD, Principles I, II, IV and VII)

- [X] T160 [P] **(TDD)** Write tests in `content-schema/tests/bundle.test.ts` for the bundle part
  schemas in contracts/language-bundle.md: `approval-policy.json`, `policy-changelog.json`,
  `validators.json`, `resources.json`, `speech.json` and `ai-routing.json`. They must reject:
  - a mode other than `human`, `shadow` or `auto_with_audit` (there is no `auto`);
  - `auto_with_audit` without `auditRate` in (0, 1];
  - a content-type key that does not match `^(text|audio|image)(\.[a-z][a-zA-Z0-9]*)*$`;
  - a policy without an entry for a content type its items use;
  - a change-log entry without a `changeId`;

  It must also accept a policy with `text`, `text.word` and `text.sentence` entries, using only
  data, as an example of finer content types;
  - a resource with `allowedUses` while its audit is not `cleared`;
  - a `cleared` resource with `unknown` licence terms;
  - `draftingContext` on a resource that is non-commercial or share-alike;
  - a change-log entry moving to `auto_with_audit` without `evidence`;
  - a `languageCode` that differs between parts.

  Cases cover `yo`, `en` (approval files only) and `zz-synthetic`.
- [X] T161 Implement the schemas in `content-schema/src/bundle.ts`, and add them to the JSON Schema
  export (T019), so that T160 passes.
- [X] T162 [P] **(TDD)** Write tests in `tools/tests/bundle-loader.test.ts` for
  `loadBundle(contentRoot, languageCode)`:
  - it loads every part, and returns the defaults for absent optional parts (no validators,
    `source: "none"`, no routing overrides) (FR-066);
  - it fails closed, with typed errors, when `approval-policy.json` is missing, when a target
    language has no profile, when the directory name differs from `languageCode`, when a
    validator names an unregistered adapter, and when `auto_with_audit` is declared for a kind
    that has no validators;
  - it reconstructs the policy history from the change log;
  - it contains no language-code literal. The tests run against temporary bundles named
    `zz-alpha` and `zz-beta`.
- [X] T163 Implement `loadBundle` in `tools/src/lib/bundle.ts`, so that T162 passes. It depends on
  T161.
- [X] T164 Migrate the existing per-language files into bundles, keeping every existing test
  green:
  - move `content/profiles/yo.json` to `content/languages/yo/profile.json`,
    `content/profiles/zz-synthetic.json` to `content/languages/zz-synthetic/profile.json`, and
    `content/profiles/en.json` (the base-language profile added in Phase 3, 2026-11-28) to
    `content/languages/en/profile.json`;
  - move any `speech` routing out of `ai/config/routing.json` into each bundle's `speech.json`;
  - create `approval-policy.json` and `policy-changelog.json` (`shadow` for every kind, with a
    `created` entry) for `yo`, `zz-synthetic` and `en`;
  - create `content/languages/yo/resources.json` listing the research A19 candidates (Yankari,
    each ÌròyìnSpeech release, yotext, yoruba-g2p, the diacritic-restoration model and
    Wiktionary), all `pending`, with empty `allowedUses`;
  - give `yo` an empty `validators.json` until T178;
  - update every reference: `engine/tests/helpers/profiles.ts`, `engine/tests/tsconfig.json`,
    `content-schema/tests/profiles-data.test.ts`, the `tools/tests` helpers (`profilesDir`
    becomes the bundle root), `tools/src/lib/paths.ts` (`readRouting`), `tools/src/commands/pack-build.ts`,
    `.github/workflows/hermes.yml` path filters, `content/fixtures/README.md` and
    `docs/launch/reviewers.md`.

  Delete `content/profiles/` once nothing references it. It depends on T163.
  *(2026-11-29: done. The `created` entries are dated 2026-11-28T00:00:00Z, the constitution v2.0.0
  date, so the existing fixture approvals (2026-11-28T12:00Z) fall under the launch policy. The
  pack builder now reads profiles and speech through `loadBundle`; `ai/config/routing.json` is `{}`.)*
- [X] T165 [P] **(TDD)** Extend the language-literal lint (T028) into
  `tools/tests/no-language-literals.test.ts`, covering `content-schema/src`, `tools/src`,
  `ai/src`, `frontend/src` and `backend/supabase/functions` as well as `engine/src`. Generated
  files and bundle data are excluded. It fails first on the current `routing.json` reader if that
  still keys speech by a literal. Fix any hits.
  *(2026-11-29: done. The engine-only copy (`engine/tests/unit/no-language-literals.test.ts`) is
  folded into this test. The only real hits were UI-locale codes; as decided by the maintainer,
  the reference and pseudo-locales are now data in `frontend/locales/locales.json`. 2026-11-30:
  the file also lists every `supported` locale, as decided
  (`{ "reference", "supported", "pseudoRtl" }`); the app's supported locales come from it, and
  `soro locales lint` fails on a locale directory not listed (`LOCALE_NOT_SUPPORTED`) or a listed
  locale with no directory (`LOCALE_MISSING`). Keeping `pseudoRtl` in the file was accepted by
  the maintainer on 2026-11-30.)*
- [X] T166 [P] **(TDD)** Write tests in `tools/tests/language-add.test.ts` for
  `soro language add <code>` (contracts/tools-cli.md):
  - it scaffolds every bundle part with safe defaults: `shadow` for every kind (constitution
    v2.0.0), a `created` change-log entry, no validators, no resources, `source: "none"` and no
    routing overrides;
  - the scaffolded profile is a template that `loadBundle` rejects until it is filled in, so a
    half-made language can never be packed;
  - it refuses an existing code or an invalid BCP 47 tag, and `zz-*` without `--synthetic`;
  - it writes `docs/languages/<code>/licence-audit.md` from a template.
- [X] T167 Implement `soro language add` in `tools/src/commands/language-add.ts`, so that T166
  passes. Write `docs/languages/adding-a-language.md`, a checklist covering: the profile and its
  native-speaker review; the review baseline; the R-19 licence audit for every resource; choosing
  validators and their adapters; the R-05 speech research for the language; reviewer recruitment;
  the Shadow Mode baseline; and the evidence needed before any move to `auto_with_audit`. Link
  `docs/curriculum/authoring.md` from it (T211 wrote that guide before this file existed).
  Implement `soro language export` (with `--check`, added to `ci.yml`) in the same command file.
- [X] T168 [P] **(TDD)** Write tests in `content-schema/tests/approval-policy.test.ts` for the pure
  policy functions in research A18:
  - `policyInForce(history, language, kind, at)`;
  - `automatedVerdict(validation, policyVersion)`: `approve` only when no check is `fail` or
    `error` and the score is at or above the threshold; informational checks never change the
    verdict;
  - `policyEntryFor(item, policy)`: an exact content-type match; no inheritance from `text` to
    `text.word`; `UNDECLARED_CONTENT_TYPE` for a missing or mistyped type; and an item without
    `contentType` uses its `kind`;
  - `isApprovalValid(record, history)`:
    - a human approval is valid under every mode;
    - an automated approval is valid only under an `auto_with_audit` version in force at
      `approvedAt`, with an `approve` verdict;
    - an approval made before a policy change stays valid after it;
    - a record without approver, policy or validation is invalid;
  - `canEnableAutoWithAudit(report, bar, bundle)`: it refuses when the sample is below
    `minSample`, agreement is below `minAgreement`, false-approve is above `maxFalseApprove`, the
    evidence is from a different threshold or from before a reversion, a kind has no validators,
    a validator is `testOnly`, or a referenced resource is not `cleared`;
  - `shouldRevert(audits, bar)`: over the last `auditWindow` audits.

  Cases run for `yo` and `zz-synthetic`, and property tests (fast-check) check that
  `shouldRevert` is monotonic in disagreements.
- [X] T169 Implement `content-schema/src/approval-policy.ts`, so that T168 passes.
- [X] T170 [P] **(TDD)** Update `content-schema/tests/item.test.ts` and
  `content-schema/tests/pack.test.ts` for the ApprovalRecord (data-model.md
  `ContentItem.approval`):
  - `approved` requires `approver`, `policy`, `approvedAt` and `validation`;
  - a human approver requires `reviewerId`, and an automated approver requires `policyId` and
    `policyVersion`;
  - `validation.checks[]` holds per-check results;
  - `contentType` is optional (defaulting to `kind`), its first segment must equal `kind`, and it
    is part of the item version (the same `version` with a different `contentType` is refused);
  - `agreement` and `audit` have the documented shapes;
  - manifest `items[]` require `policy`;
  - the state machine allows `auto_checked → approved` only for an automated approver, and
    `content correct` returns the item to `drafted`.
- [X] T171 Implement the ApprovalRecord in `content-schema/src/item.ts` (renaming `review` to
  `approval`) and the manifest `items[].policy` in `content-schema/src/pack.ts`, so that T170
  passes. Migrate the fixtures (`content/fixtures/*/items.json`, `content-schema/tests/fixtures.ts`,
  the `tools/tests` and `frontend/tests` helpers, `engine/tests/hermes/pack-verify.test.ts`).
  Fixture items become human approvals by `fixture-reviewer` under each bundle's `shadow`
  policy, with core-check validation results.
- [X] T172 **(TDD)** Write tests in `tools/tests/pack-build-policy.test.ts` and extend
  `content-schema/tests/pack-verify.test.ts`:
  - pack build fails for an approved item with no approval record, for an automated approval
    whose policy version in force was not `auto_with_audit`, and for an automated approval whose
    verdict was not `approve`;
  - a human approval under `shadow` packs;
  - an item approved under policy v1 still packs after v2 changes the mode, and after an
    automatic reversion;
  - the same lesson built once with human approvals and once with valid automated approvals gives
    identical `lesson.json` content and exercise output, apart from the approval records. This
    proves the builder never branches on approver kind;
  - `verifyPack` rejects a manifest item without `policy` (`APPROVAL_RECORD_MISSING`), and accepts
    both approver kinds alike;
  - `--env prod` refuses `zz-*` languages, `testOnly` validators, and validators using resources
    that are not `cleared`;
  - `course-config.json` carries the bundle's profile and speech setting. *(Brought forward in
    Phase 3, 2026-11-28: the build already embeds the target and base profiles and the speech
    route as `{ language: { profile, speech }, baseLanguage: { profile } }`, `verifyPack` checks
    the target profile against `manifest.profile`, and the frontend reader uses it. T172/T173
    switch the source to `loadBundle`.)*
- [X] T173 Implement T172 in `tools/src/commands/pack-build.ts`, `tools/src/commands/content-verify.ts`
  and `content-schema/src/pack-verify.ts`, reading bundles through `loadBundle`. This adjusts the
  completed T033 and T034; their existing build rules, signing, and release blocking are unchanged.
  Update the frontend pack reader to take the profile from `course-config.json`
  (contracts/lesson-pack.md). T172 must pass.
- [X] T174 **(TDD)** Write tests in `tools/tests/policy.test.ts` for
  `soro policy show|set|publish|sync|lint` (contracts/tools-cli.md). Backend calls use recorded
  fixtures:
  - `set --mode auto_with_audit` is refused without an agreement report that meets the bar, and
    is refused when the kind has no validators, a validator is `testOnly`, or a resource is not
    `cleared`;
  - an accepted move writes a new policy version and a change-log entry with date, rationale and
    the report as evidence;
  - moves to `human` or `shadow` need only a rationale;
  - `set` towards more oversight publishes immediately, and a move to `auto_with_audit` is
    published only by `publish` after merge;
  - `sync` appends backend `autoRevert` rows by `changeId` and bumps the version;
  - `lint` runs with **no network and no credentials** (a guard fails the test on any network
    call). It fails on: an edited or removed change-log entry (compared with a fixture merge
    base); a version mismatch; an `auto_with_audit` entry whose recorded evidence misses the
    bar, uses another threshold, or predates the last `autoRevert`; a `testOnly` validator or
    uncleared resource under `auto_with_audit`; and an item using an undeclared content type.
- [X] T175 Implement `tools/src/commands/policy.ts`, so that T174 passes. Add `soro policy lint`
  to `.github/workflows/ci.yml`. CI MUST NOT be given any backend credential for this or any
  other step (contracts/backend-api.md). Backend drift detection is T188 and T189.
  *(2026-11-29: done. The backend functions do not exist yet (8b), so the recorded fixtures in
  `tools/tests/fixtures/backend/` follow the request and response shapes documented in
  `policy.ts`; re-record them from the real functions. CI passes `--base` (the PR base or the
  previous push) with a full checkout.)*
- [X] T191 [P] **(TDD)** Base-language spelling variants (decided 2026-11-28). Typed
  base-language answers accept both British and American spellings (for example colour/color,
  organise/organize). The variants are **data** in the `en` bundle (for example a `variants` list
  in `content/languages/en/`, validated by a content-schema schema), never hard-coded, and the
  engine applies whatever variants a profile or bundle declares, with no language literals. A
  variant match is `correct`, and feedback shows the accepted answer as authored. Tests first, in
  `engine/tests/unit/validate-variants.test.ts` and against `zz-synthetic` (a synthetic variant
  list). Do it after T164, which moves `en` into a bundle. Have the project owner review the
  variant list (docs/launch/reviewers.md).
- [X] T192 [P] **(TDD)** Typo tolerance for base-language answers (decided 2026-11-28; constitution
  "teach strictly, accept leniently"). A small, configurable edit-distance allowance (for example
  one character for words of at least a configured length), declared as data in the base
  language's profile or bundle. A typo within the allowance gives `acceptedWithDifferences` with a
  `typo` note, and the correct form is shown. It MUST NEVER apply to target-language answers,
  where one letter can change the meaning: the engine enables it only when the profile is used as
  a base language, and a test proves a target-language profile with the same setting is
  unaffected. Tests first, in `engine/tests/unit/validate-typo.test.ts`, including
  `zz-synthetic`. Update contracts/engine-api.md (a `typo` difference kind, or an equivalent
  field) and the feedback copy (T062). Depends on T191 for the bundle field placement.

**Checkpoint (8a)**: every language is a bundle; nothing can be packed without an approval record
that is valid under the policy in force when it was approved; `auto_with_audit` cannot be enabled
without recorded evidence.

### 8b. AI layer, drafting, review and release


- [X] T124 [P] **(TDD)** Write tests in `ai/tests/router.test.ts`, `ai/tests/budget.test.ts` and
  `ai/tests/tasks.test.ts`, covering contracts/ai-interface.md "Rules":
  - routing is resolved from configuration;
  - the budget guard fails closed with `BUDGET_EXCEEDED`;
  - the task registry refuses a task that is both `learnerFacing` and `producesTargetLanguage`;
  - every result carries provenance;
  - a network guard fails any live call when `AI_LIVE=0`.
- [X] T125 Implement the `ai/` core. `ai/src/interfaces.ts` already exists with the speech types
  (`SpeechToText`, `SpeechSource`, `AiResult`; created early by T117, decided 2026-11-29): this
  task extends it with `TextGenerator` and `TextToSpeech`, and no other task creates it. The other files are `ai/src/router.ts`,
  `ai/src/budget.ts`, `ai/src/provenance.ts` and `ai/src/tasks.ts`, with
  `ai/config/routing.json` holding the default task routing only. The router merges a bundle's
  `ai-routing.json` overrides for the request's language (contracts/ai-interface.md). T124 must
  pass, including a case for per-language overrides. The budget configuration includes the
  text-to-speech cap decided 2026-11-30: `tts.synthesize` at most $5 per calendar month (UTC),
  failing closed with `BUDGET_EXCEEDED` before the call is made; add a test for it.
- [X] T126 [P] Create the prompt template format, with frontmatter (`task`, `version`,
  `outputSchema`, `languageCodes`, `changelog`), in `ai/prompts/README.md`. Add the first prompts:
  - `ai/prompts/draft.sentence/1.md`
  - `ai/prompts/draft.distractors/1.md`
  - `ai/prompts/draft.alternatives/1.md`
  - `ai/prompts/check.toneDiacritics/1.md`

  Add a test in `ai/tests/prompts.test.ts` that fails if a prompt version that has been used is
  edited (immutable versions).
- [X] T127 **(TDD)** Write pgTAP tests in `backend/tests/pgtap/review.test.sql` for the approval
  state machine (data-model.md "Approval state machine"; `content_items`, `content_review_events`):
  - only an assigned reviewer can make a human approval, and only for their language;
  - `content_record_checks` never sets `approved`. It stores the validation result (score,
    verdict and per-check results) in the item's approval record and in a `validation` event;
  - `content_review_decision` records the human approver and the policy version in force. When a
    validation result exists, it records `automated_verdict`, `human_decision` and `agreed`;
  - every transition writes a `content_review_events` row with `actor_kind`, the actor and the
    policy;
  - `content_correct` creates version v+1 in `drafted`;
  - `content_withdraw` appends a `withdrawn` revision.

  Automatic approval, audit and reversion are covered by T181.
- [X] T128 Create the migration `backend/supabase/migrations/0007_review.sql`. It covers
  data-model.md tables `content_items` (with `approval_status` and `approval jsonb`) and
  `content_review_events` (with the actor kind, policy, validation and agreement columns), with
  `ai_calls` and `ai_budgets` already created in T051. It also covers
  the functions `content_submit_drafts`, `content_record_checks`, `content_assign_review`,
  `content_review_decision`, `content_correct`, `content_withdraw` and `content_audit`, following
  contracts/backend-api.md "Content review and administration". T127 must pass.
- [X] T129 [P] Implement `soro draft` in `tools/src/commands/draft.ts`. It drafts through `ai/`,
  validates against content-schema, writes to `content/drafts/` with provenance (data-model.md
  `ContentItem.provenance`), then calls `content_submit_drafts`. Add a fixture test in
  `tools/tests/draft.test.ts`.
- [X] T130 [P] Implement `soro check` in `tools/src/commands/check.ts`. It runs every draft
  through the validator registry (T177): the core checks (NFC, schema, profile dimension marks
  and the lexicon cross-check against approved items) plus the validators in the item's bundle
  (the AI tone and diacritic check becomes the `ai-tone-diacritics` adapter). It records each
  ValidationResult with `content_record_checks`. Only when the **effective** policy is
  `auto_with_audit` and the verdict is `approve` does it call `content_auto_approve` (T182).
  Under `human` and `shadow` it never requests approval. Add a test in
  `tools/tests/check.test.ts` covering all three modes with recorded fixtures. It depends on T177.
  - *Done (2026-12-04, with 8c.2, since T185 and T260 need it)*: `tools/src/commands/check.ts`. Core
    checks weigh 1 each; bundle validators use their configured weight; the threshold is the policy
    entry's for the item's exact content type; the seed for audit sampling is the run ID.
- [X] T131 [P] **Blocked by T159 for real items** (no real content item may be approved before
  the Yoruba profile review). Implement `soro review assign` and `soro review decide` in
  `tools/src/commands/review.ts`, calling the backend functions (contracts/tools-cli.md). The
  reviewer sees the validation result next to the item. The decision records the policy in force,
  and the backend records agreement (T127). Add a test in `tools/tests/review.test.ts`.
- [X] T132 [P] Implement `soro content correct` and `soro content withdraw` in
  `tools/src/commands/content-lifecycle.ts`, calling `content_correct` and `content_withdraw` with
  a reason. Add a test in `tools/tests/content-lifecycle.test.ts`.
- [X] T133 **Blocked by T159** for any non-dev publish. Implement `soro pack publish` in
  `tools/src/commands/pack-publish.ts`. It requires
  `content verify` to pass, uploads to Storage, and updates `packs`. Add tests in
  `tools/tests/pack-publish.test.ts` (it refuses when verify fails, it refuses fixtures with
  `--env prod`, and it uploads and updates `packs` against the local Supabase stack).
- [x] T134 **SPIKE R-12**: build the Yoruba text eval in `evals/text/yo/`. The eval set has about
  300 items verified by `rev-yo-01` (decided 2026-11-29), with about 10% spot-checked by a second
  fluent reader when one is available. Score each provider on tone-mark accuracy, underdot
  accuracy, grammaticality, structured-output validity and cost, using `soro eval run
  yoruba-text-drafting`. Record a provider for each task in research.md R-12, and set it in
  `content/languages/yo/ai-routing.json`, or in `ai/config/routing.json` if it is the default for
  every language. Then implement the chosen text adapter in
  `ai/src/providers/<name>/text.ts`, with fixture tests.
  - *Progress (2026-11-30)*: harness built and fixture-tested (`tools/src/eval-harness/text.ts`, `soro eval run`, `evals/text/`; synthetic proof suite `synthetic-text-drafting`). Open: the candidate providers (a cost decision), the ~300-item set verified by `rev-yo-01`, the live runs, recording R-12 and the chosen adapter.
  - *Progress (2026-12-26)*: the maintainer chose Google for text drafting (Gemini API key `soro-gemini-api-key`, paid tier); candidates `gemini-3.8-flash` and `gemini-4-neon`. The eval set is reduced to about 40 items from units u01–u02 (rev-yo-01: 23 words and phrases, 13 sentences, 2 free-sentence calls), kept in soro-content `evals/text/yo/` because it is built from course content. Awaiting verification by `rev-yo-01` before any live run.
  - **Done (2026-12-26)**: live run of `gemini-3.8-flash` and `gemini-4-neon` on the 40-item
    rev-yo-01 set, **$2.053379** in total (80 calls). **`rev-yo-01` chose `gemini-4-neon`** for
    Yoruba drafting: Flash mixed registers in one sentence, mislabelled *ẹ ǹlẹ́ o* and skipped a
    planned recycled item; Neon kept one register, used every planned item, and gave useful
    alternatives. Routed in `content/languages/yo/ai-routing.json`; adapter
    `ai/src/providers/google/text.ts` (fixture-tested). Follow-ups done the same day: the scorer
    reports missing words apart from wrong marks; `draft.alternatives` 3 accepts untaught words and
    contractions; approved personal names (`personalNames`, `draft.sentence` 4); the drafting cap
    is $15 for January 2027 only, $5 a month otherwise. The pre-review check
    (`check.toneDiacritics`) was not evaluated and stays unrouted. Results: research.md
    "R-12 results".
  - *Deferred until after Phase 8c (decided 2026-11-30)*: the text providers and the drafting
    budget are chosen once the approved Yoruba syllabus gives real items to test with, and the
    eval set is built from that syllabus. **Drafting stays blocked until then**: no provider is
    routed (`ai/config/routing.json`) and no drafting task has a budget (`ai/config/budgets.json`),
    so every drafting call fails closed.
- [ ] T135 **SPIKE R-13**: the Yoruba text-to-speech eval in `evals/tts/yo/`. Soro does not use
  native-speaker recordings (decided 2026-11-29), so this compares **AI text-to-speech providers
  only**.
  - **Informal pass (done 2026-11-29, by `rev-yo-01`)**: Google text-to-speech (Gemini-TTS: an
    English voice given fully marked Yoruba text, with a style instruction for a Yoruba accent)
    produced correct tones and vowels, including ọkọ / ọkọ̀ / ọkọ́, e/ẹ and o/ọ, and costs less
    than ElevenLabs. It is recorded in research.md "R-13 results". **Google is the primary
    Yoruba candidate and ElevenLabs Eleven v3 the fallback** (ElevenLabs lists Yoruba only on
    v3). Each candidate's full settings are recorded as data in `evals/tts/yo/candidates.json`,
    in the `tts.json` shape (T244), so either can be made the bundle's provider by copying it.
  - **Formal blind check (required before any launch content is approved)**: a short check of
    sampled clips from each candidate, with provider and voice hidden (the clip files are renamed
    and shuffled by `soro eval run tts-blind`; the key is kept outside the rater's view), rated
    by `rev-yo-01`, plus a second listener when one is available. Rate tone accuracy, vowel
    (underdot) accuracy, naturalness and clarity at slow speed (0.7×). Set the pass bar in
    `evals/tts/yo/README.md` before rating starts.
  - **Hard gate**: the test set MUST include tone minimal pairs and triples (for example ọkọ /
    ọkọ̀ / ọkọ́, igbá / igba / ìgbà) and underdot pairs (e/ẹ, o/ọ, s/ṣ), as isolated words and in
    sentences (FR-082). A voice that gets any minimal pair wrong fails, however natural it
    sounds.
  - **Phonetic input (FR-084)**: record which candidates accept phoneme or IPA input, and in which
    format. For those, rate the same items generated from the marked text and from the g2p
    adapter's tone-marked transcription (the g2p adapter only once R-19 clears it, T179).
  - **Cost decision (2026-11-30, the maintainer)**: Google text-to-speech is **approved for real
    use, starting with this spike**, within a **$5 a month cap** enforced by the AI layer's budget
    guard (`ai_budgets`, and the `tools/` budget configuration, for the `tts.synthesize` task),
    which fails closed when the cap would be exceeded (T125, T250). **ElevenLabs is not
    subscribed**: its adapter (T246) is built and fixture-tested only, as a fallback. **Stop
    before the first paid Google call and tell the maintainer**, who confirms the price in the
    Google Cloud console first.
  - **Cost and terms**: the pricing, free allowance and commercial terms checked on 2026-11-29 are
    in research.md "R-13 results". Both candidates are paid for any real use (Google Gemini-TTS
    has no free allowance; ElevenLabs needs a paid plan for commercial use). **No live call to
    either provider is made until the maintainer approves the cost** (CLAUDE.md "Budget"), and
    each provider's licence and output terms are cleared through R-19 (T179) first.
  - Record the ratings and the selection in research.md R-13, and set the selected candidate in
    `content/languages/yo/tts.json` (T244). The adapters are T245 and T246. If no candidate
    passes, set `provider: "none"` (T234): Yoruba then ships with audio-dependent exercises
    turned off until a provider passes.
  - *Progress (2026-11-30)*: blind-check tooling built and fixture-tested (`tools/src/eval-harness/tts-blind.ts`, `soro eval run|score tts-blind`); `evals/tts/yo/` has the candidates (voice names to confirm), an unverified starter test set and the pass bar. Open: the test set, generating clips (needs T244–T247 and the first paid Google call), rating and recording R-13.
  - *Decided 2026-11-30*: the pass bar is **fixed** (`evals/tts/yo/bar.json`): tone and vowel
    accuracy ≥ 0.95, naturalness ≥ 3.5, clarity at 0.7× ≥ 4.0, plus the minimal-pair hard gate.
    The test set is built from the approved syllabus **after Phase 8c**, not now. **TODO
    (maintainer)**: supply the voice names (`voiceName` is `TO_CONFIRM` for both candidates).
  - *Decided 2026-12-05 (the maintainer)*: the voices are three **designed voices** on the Gemini
    API (`gemini-3.8-flash-tts`): Tola (`voice_hnw6tcazuaqa`), Kẹ́mi (`voice_wmcmaeay74ry`) and
    Bísí (`voice_zhc5qgocq71n`), each a character (FR-106; docs/audio/voice-characters.md). All three
    passed the maintainer's informal tone test (ọkọ / ọkọ̀ / ọkọ́ against oko), which **counts as
    the candidate selection**; the TO_CONFIRM TODO is closed for Google. The **formal blind check
    stays**, on the real clips before release, with the fixed pass bar: sampled clips of all three
    voices, with the voice hidden, and any voice that fails a minimal pair fails (its items are
    then reassigned and regenerated). Price confirmed on Google's pricing page 2026-12-05
    (research.md "R-13 voices and the Gemini API").
- [X] T136 Implement `soro eval run <suite>` in `tools/src/commands/eval.ts`. It requires
  `AI_LIVE=1`, runs only on demand, and is wired into `.github/workflows/evals.yml`.
- [X] T157 Before any approved course content is committed, move approved course content into a
  separate **private** repository (for example `soro-content`), because this repository is
  public:
  - `content/courses/<course>/` holds only approved items, and lives in the private repository;
  - this repository keeps `content/languages/` (every bundle, including
    `zz-synthetic`),
    `content/policy/`, `content/fixtures/` (dev and test fixtures, never shipped), and all
    schemas in `content-schema/`; drafts are private too and live in the private repository
    (`content/drafts/` is git-ignored here; T290, amended 2026-12-04);
  - CI checks out the private repository for pack builds and `content verify`, using a read-only
    deploy key or fine-grained token stored as an Actions secret, never in the repository;
  - the pack builder and `content verify` take the content root as a parameter, and pull-request
    CI from forks (which cannot read secrets) skips the private-content steps rather than failing;
  - document the layout and access in `docs/dev/content-repository.md`.
  - *Progress (2026-11-30)*: code, CI and docs done (`--courses`/`SORO_COURSES_ROOT`, CI checkout gated on `SORO_CONTENT_DEPLOY_KEY`, `docs/dev/content-repository.md`, `content/courses/` ignored and tested).
  - *Progress (2026-12-04)*: the maintainer created the private `SodiqAdetola/soro-content`
    repository, added the read-only deploy key, and set the `SORO_CONTENT_DEPLOY_KEY` and
    `SORO_CONTENT_REPO` Actions secrets. Open: set up the local clone beside this repository (so
    `--courses`, `--spine` and `--drafts` resolve; contracts/tools-cli.md "Private content"), give it
    the `courses/`, `spine/` and `drafts/` directories, and confirm on a pull request that CI checks it
    out.
  - *Progress (2026-12-04, later)*: the local clone is at `~/soro-content` (beside `~/soro`), with
    `content/courses/`, `content/spine/`, `content/drafts/` and `evals/speech/` pushed to its `main`;
    `docs/dev/content-repository.md` describes the clone and `SORO_COURSES_ROOT`. **Open**: the key
    in `~/.ssh/soro_content_deploy` is not registered on GitHub (`soro-content` lists no deploy key,
    and SSH with it is refused), so CI's private checkout cannot work yet. The maintainer adds the
    public half as a read-only deploy key and, if unsure which private key the secret holds, sets the
    secret again from the same pair; then CI is confirmed on a pull request.
  - *Done (2026-12-04)*: the maintainer made a new read-only deploy key for `soro-content` and set
    the `SORO_CONTENT_DEPLOY_KEY` secret from it. On pull request #1 the rerun of CI run
    47378240280 checked the private repository out and ran "private content verify", both green.

  This depends on T033 and T034, and blocks T137.
- [ ] T137 **Blocked by T159 and T269.** Produce the launch content of `yo-from-en`: its **first two
  sections, both short and both A1, of about 4–6 units each** (decided 2026-11-30), each unit with 4–6
  core lessons and a review node, each section ending in a section review node, with planned
  recycling of earlier units in every unit after the first (FR-103, FR-104; 2026-12-04), plus the
  jump-ahead test at the start of section 2. It lives in the
  private content repository (T157), under `courses/yo-from-en/`. For each unit: draft items and
  sentences from the approved plan section (T259; drafts stay private, T290), then check
  (validation), then native-speaker review and approval under the `shadow` policy in **two passes**,
  text parts first and then clips (T257; data-model.md `ContentItem.approval`), then `soro content
  pull`, `soro course generate` and a recorded spot check covering the unit's items, sentences and
  clips (T278; data-model.md `SpotCheck`). Then build packs with `soro pack build --env prod` and
  `soro content verify`. The reviewer is `rev-yo-01`, who may also record the spot checks until a
  second fluent speaker is found (T291); the record then shows that checker and approver are the same
  person (FR-097). This depends on T134, T135, T157, T173 and T182. If drafting uses any corpus, it
  also depends on T179 (R-19). The first 100 drafts produced here may double as the T186 baseline.
  The content follows the curriculum structure (Phase 3A): A1 sections, a can-do goal per unit,
  learning items with meanings and prerequisites, introductions before recall, and Tips only where
  exposure alone would not teach the rule (FR-069 to FR-072). It also depends on T198 and T211, and
  (2026-11-30) on T256 to T260, T263, T271, T272, T278 and T290, and, because the launch includes a
  jump-ahead test, on T287. It also depends on T297 (2026-12-05: bringing approved drafted learning
  items, sentences and accepted answers into the course files).

### 8b follow-up: audio settings, and drafting and generation by stage (added 2026-11-30)

**Purpose**: fix the attempt sync (T270), finish the 8b tasks that were waiting on text-to-speech
settings (T244 and T247, moved here from 8d, then T233 and T234), and change what 8b built so that AI
drafts **items and sentences** (stage 2, FR-090) and the engine **generates the exercises** (stage 3,
FR-092).

**Order** (amended 2026-12-04): **T270 first, alone** (moved here from 8e: it fixes a sync fault that
already affects every attempt). Then T244 → T247 → T233 → T234; T252 → (T253, T254 in parallel) →
T255 → T256; T257 and T258 any time after T252; T290 before T259; (T258, T259) → T297, before T137. T255 and T256 also need the spine
and plan schemas and the course-data changes (T261, T262, T263), T259 needs T262, and T260 needs
T177, so those finish during 8c. No task here calls a live provider.

- [X] T270 **(TDD)** Fix attempt sync since T235. The engine saves `missed` in every attempt state, but
  `sync_valid_op` (migration 0004) does not list it, so `putAttempt` ops are refused as `VALIDATION`
  and their whole batch with them (found by reading the code, 2026-11-30; not reproduced yet). Write
  the failing pgTAP and parity cases first, using `Session.serialize()` output, then allow `missed`
  (a list of IDs) in a new migration, and add a test that keeps the server's key list equal to the
  engine's `AttemptState` (data-model.md `lesson_attempts.state`, `attempts.state`). **Done first and
  alone**, in its own pull request, before any other task in this section starts.
  - *Done (2026-12-04)*: reproduced first (pgTAP: the engine's serialized state with `missed` was
    refused as `VALIDATION` and the rest of its batch lost; the Deno parity test failed the same
    way). Fixed in `0011_attempt_missed.sql` (0008 to 0010 are reserved by T139, T182 and T248),
    which allows `missed` as a list of IDs. `backend/tests/fixtures/attempt-state.json` is real
    `Session.serialize()` output; `tools/tests/attempt-state-sync.test.ts` keeps the fixture, the
    pgTAP case and the server's key list equal to the engine's `AttemptState`. Committed on
    `001-core-learning-loop` (draft PR #1), as the maintainer asked, not in a pull request of its own.

- [X] T244 **(TDD)** Text-to-speech settings as bundle data (contracts/language-bundle.md
  "`tts.json`"). Add the `tts.json` schema to `content-schema/src/bundle.ts` and `loadBundle`:
  `provider` (a registered adapter name, or `"none"`), `model`, `voiceName`, `voiceLocale`,
  `styleInstruction` (or null), `speakingRate`, `pitch`, `sampleRateHz`, `phoneticInput`
  (`{ supported, formats[] }`) and the optional `g2p` (T243). Tests in
  `content-schema/tests/bundle.test.ts` and `tools/tests/bundle-loader.test.ts`. Write
  `content/languages/yo/tts.json` from the primary R-13 candidate (Google), and
  `evals/tts/yo/candidates.json` with both candidates (T135).
  **Synthetic-language proof** in `tools/tests/tts-swap.test.ts`: switching `zz-synthetic`'s
  `tts.json` from the Google adapter to the ElevenLabs adapter (and changing its voice) changes
  only the bundle file, routes the next synthesis to the other recorded-fixture adapter, gives
  every clip a new fingerprint, and needs no code change (the test asserts that only files under
  the temporary content root changed).
  **Voice names (TODO, maintainer; 2026-11-30)**: `voiceName` is written as `TO_CONFIRM`. The schema
  accepts it, and synthesis refuses it (`VOICE_NOT_CONFIRMED`) before any provider call; add a test.
  - *Done (2026-12-04)*: `ttsConfigSchema` (with `ttsVoiceOf`), `loadBundle` reads `tts.json`
    (default `provider: "none"`; an unregistered provider is `UNKNOWN_TTS_PROVIDER`, against
    `TTS_PROVIDERS` in `ai/src/tts-providers.ts`), `tools/src/lib/tts.ts` routes synthesis by the
    bundle, and `createFixtureTts` is the recorded-fixture provider. `content/languages/yo/tts.json`
    is the primary candidate (voice still `TO_CONFIRM`, refused) and `zz-synthetic/tts.json` names
    fixture voices. The swap proof is `tools/tests/tts-swap.test.ts`. Voice names remain the
    maintainer's TODO.
  - *Amended 2026-12-05 (FR-106)*: `tts.json` holds a list of `voices` (`key`, `character`, `role`,
    `voiceId`, `design`, `style`) in place of `voiceName`, `voiceLocale` and `styleInstruction`;
    `speakingRate` and `pitch` become optional. `content/languages/yo/tts.json` lists Tola, Kẹ́mi
    and Bísí with `gemini-3.8-flash-tts`, replacing TO_CONFIRM. Tests updated in the same files.
- [X] T247 **(TDD)** The audio generation cache in `tools/src/lib/audio-cache.ts`. A clip's
  **fingerprint** is the SHA-256 of a canonical JSON of: the displayed text (NFC), the
  `speechInput` (FR-084), the provider, model, voice name, voice locale and every other setting in
  `tts.json`. `synthesize` reuses any existing clip with the same fingerprint, and calls a provider
  only for a new fingerprint. There is one clip per learning-item form, reused across lessons and
  units (FR-082). `soro pack build` never calls a provider: it only reads existing clips. Tests in
  `tools/tests/audio-cache.test.ts` with a recorded-fixture provider that counts calls: the same
  item twice makes one call; a second lesson using the same form makes none; a changed setting,
  voice, provider or `speechInput` makes a new fingerprint; a whitespace or NFC-only difference
  in the displayed text does not; a full pack rebuild makes zero calls.
  - *Amended 2026-12-05 (FR-106)*: the fingerprint covers the item's **assigned voice** only
    (`voiceId`, `style`) with the language, provider, model and shared settings, so adding a
    voice or editing a character's name, role or design reference regenerates no other clip.
- [X] T233 **(TDD)** Audio provenance (data-model.md `ContentItem.provenance`; FR-010, FR-012).
  Add the `aiSynthesized` origin to `provenanceSchema` in `content-schema/src/item.ts`, with
  `provider`, `model`, `voiceId`, `settings`, `speechInput` (`{ kind: "text" }` by default;
  phoneme input is added by T243) and the source text item and version. An `audio` item
  must have `origin: aiSynthesized`; `humanAuthored` audio is rejected. Generated clips go through
  the same validation, review and approval as text, under the policy in force (`shadow` at
  launch). Add `soro content synthesize` in `tools/src/commands/synthesize.ts`: it generates a clip
  from an approved text item through `TextToSpeech.synthesize` with the voice settings in the
  language's `tts.json` (T244), **through the generation cache (T247)**, records the provenance
  (including the clip's fingerprint), and queues the clip for review. A rejected clip is regenerated as a new version with adjusted text,
  settings or voice; there is no command or workflow for recording audio. Tests in
  `content-schema/tests/provenance.test.ts` and `tools/tests/synthesize.test.ts`. Depends on T125,
  T244 and T247; live clips also wait on T135.
  - *Progress (2026-11-30)*: the `aiSynthesized` provenance and the audio-must-be-synthesised rule are done (`content-schema/tests/provenance.test.ts`; fixtures and helpers migrated). Open: `soro content synthesize`, which needs T244 (`tts.json`) and T247 (the generation cache), now just above.
  - *Done (2026-12-04)*: `soro content synthesize --course <id> --items …` in
    `tools/src/commands/synthesize.ts`: approved, spoken, target-language text items only; clips
    through the cache and the `tts.synthesize` budget (checked before each provider call, every call
    logged with its fingerprint); a drafted `audio` item per clip (the next version of the text's
    current clip, else `<itemId>.audio`) with its master beside the run file, submitted with
    `content_submit_drafts`; an unchanged fingerprint is skipped. No adapter is registered until
    T245, so nothing can be called live; `--input phonemes` is refused until T243. Masters stay in
    the local clip cache until T248.
- [X] T234 **(TDD)** A language with no text-to-speech provider (FR-010, FR-028, FR-032).
  `content/languages/<code>/tts.json` is defined by T244 (contracts/language-bundle.md
  "`tts.json`"); `soro language add` scaffolds `provider: "none"`. With
  `"none"`, the pack builder refuses listening exercises and audio items, and requires every
  audio-dependent speaking exercise to have a replacement; the signed `course-config.json` carries
  the flag, and the lesson runner starts every session with listening skipped
  (`listeningEnabled: false`), so audio-dependent speaking exercises are presented as their
  replacements by the existing modality rules, and the listening setting is hidden. `soro course
  generate` (T256) passes `audio: false` to the generator (T253, T255), so no `listenAndType`
  exercise is made, and the pack builder's audio-coverage rule exempts the language. Tests in
  `tools/tests/pack-build.test.ts`, `tools/tests/course-generate.test.ts`,
  `frontend/tests/components/lesson-runner.test.tsx` and the synthetic language (a `zz-synthetic`
  copy with `provider: "none"` generates a course with no listening exercise that builds and plays).
  - *Not started (2026-11-30)*: `tts.json` is defined by T244; this follows it.
  - *Done (2026-12-04)*: `soro language add` scaffolds `provider: "none"`; with `"none"` the pack
    builder refuses listening exercises (`LISTENING_WITHOUT_TTS`) and audio items
    (`AUDIO_WITHOUT_TTS`), skips the audio-coverage rule, still requires replacements, and signs
    `language.audio: false` into `course-config.json` (absent reads as true); the lesson runner
    starts with listening skipped for such a course, and the listening switch is hidden when every
    installed course has no audio. The parts that need generation are owned by the tasks that
    build it: `audio: false` in the generator is T253, and `soro course generate` passing it, with
    the generated synthetic course that builds and plays, is T256 (both already say so).
- [X] T252 **(TDD)** Sentences, accepted meanings and templates as data (data-model.md `Sentence`,
  "Exercise templates", `LearningItem.acceptedMeaningItemIds`, `Exercise.generated`; FR-090 to
  FR-092). Add `content-schema/src/sentence.ts` and `content-schema/src/template.ts`, extend
  `learning-item.ts` and `exercise.ts`, add them to the JSON Schema export, and create
  `content/templates/templates.json` (empty until T255 is approved). Tests in
  `content-schema/tests/sentence.test.ts`, `template.test.ts`, `learning-item.test.ts` and
  `exercise.test.ts`: references only (no text fields); tiles join to the sentence text
  (case and punctuation aside) with the profile's `joinWords`, including `segmentation: none`
  (data-model.md `Sentence.targetTileItemIds`, `Sentence.baseTileItemIds`); generated exercise IDs
  have the form `<lessonId>.<templateId>.<hash>` with 16 hex digits and stay within 128 characters
  (data-model.md `Exercise.generated`). Existing courses with no `sentences.json` still load.
  - *Done (2026-12-04)*: `sentence.ts` (`sentenceSchema`, `sentencesFileSchema`, `checkSentenceTiles`
    with the join passed in, so content-schema does not depend on the engine; the engine test
    `engine/tests/unit/sentence-tiles.test.ts` runs it with the real `joinWords`), `template.ts`
    (`TEMPLATE_IDS`, `TEMPLATE_EXERCISE_TYPES`, `templatesFileSchema`, `isTemplateApproved`),
    `LearningItem.acceptedMeaningItemIds` (optional, so existing packs are unchanged),
    `Exercise.generated` with `isGeneratedExerciseId`, the JSON Schema export, and an empty
    `content/templates/templates.json`. `soro pack build` validates `sentences.json` when present.
- [X] T253 **(TDD)** The exercise generator in `engine/src/generate/` (contracts/engine-api.md
  "Exercise generation"; FR-092). One pure function per template: translate both ways, word bank
  both ways, listen and type, speak, match pairs, choose both ways. Tests first, in
  `engine/tests/unit/generate.test.ts`, `property/generate.test.ts` and `synthetic/generate.test.ts`:
  every guarantee in the contract; byte-identical output for shuffled inputs (SC-029); only approved,
  non-withdrawn items are used (an unapproved one is an error, never a gap); distractors are never
  an accepted answer and share no accepted meaning; `listenAndType` carries a text alternative and
  `speak` a non-speaking replacement (FR-032, FR-096); a template version not passed in is refused;
  a right-to-left and a `segmentation: none` profile; no language literal (T165 lint). Also, from the
  contract (2026-12-04):
  - **IDs** (data-model.md `Exercise.generated`): the hash covers the source IDs in order and the
    use count of that template in the lesson, so two exercises from one sentence and template differ;
    a forced collision fails with `ID_COLLISION`;
  - **`matchPairs` sources**: groups of 4–5 of the lesson's items in teaching order, as the contract
    defines; a lesson with under 4 items gets none;
  - **word banks** need at least 3 tiles on the side being built (data-model.md "Exercise
    templates"); with fewer, the `choose` template in the same direction is used instead;
  - **the `audio` flag**: with `audio: false` no `listenAndType` exercise is made (FR-010, T234).
  - *Done (2026-12-04)*: `engine/src/generate/` (`generateExercises`, a 64-bit FNV-1a in
    `hash.ts` with no BigInt, so it matches in Hermes). Decided in the code and the contract:
    the generator also takes `clips` (text item → approved audio item), since `listenAndType`
    prompts with the clip; `sources` is teaching order (matchPairs and output follow it) while
    every other input may be in any order; `choose` has three options; a word bank adds at most two
    extra tiles; a sentence's distractors are the lesson's other sentences; a grammar item with no
    form makes no exercise on its own. The speak replacement is `typeTranslation` to target.
- [X] T254 **(TDD)** Accepted answers in generation: an exercise's `accepted` list is the sentence's
  or item's approved answers for its direction (data-model.md `Sentence.acceptedTargetItemIds`,
  `Sentence.acceptedMeaningItemIds`, `LearningItem.acceptedMeaningItemIds`,
  forms and meanings), de-duplicated after normalisation, main answer first. Tests in
  `engine/tests/unit/generate-accepted.test.ts`, graded end to end with `validateAnswer` for the
  Yoruba fixture profile and `zz-synthetic`.
  - *Done (2026-12-04)*: built inside the T253 generator, so its tests were written after the code
    and passed first time; a mutation check (de-duplication removed) made them fail, as it should.
- [X] T255 **(TDD)** `assembleUnit` in `engine/src/generate/assemble.ts` (contracts/engine-api.md):
  splits a plan unit's items and sentences over its core lessons in plan order; introductions first,
  then recognition to recall (FR-004, FR-071); 10–15 exercises a lesson, at least 10 of them not
  speaking (FR-096); `lessonCount` core lessons (data-model.md `PlanUnit.lessonCount`). It passes the
  `audio` flag through, and returns `NOT_ENOUGH_SOURCES` rather than a shorter unit when the approved
  sources cannot fill it. Depends on T253, T261, T262 and T263.
  Property test: for any generated conforming plan unit, the result passes
  `checkCurriculum` and the pack builder's lesson rules. Then the maintainer approves the first
  template versions in `content/templates/templates.json`.
  **Done 2026-12-04** (`engine/src/generate/assemble.ts`, property-tested). The template approval in
  `templates.json` is the maintainer's and is not done here.
- [X] T256 **(TDD)** `soro course generate` in `tools/src/commands/course-generate.ts`
  (contracts/tools-cli.md), and the matching build rules `GENERATED_STALE`, `TEMPLATE_NOT_APPROVED` and
  `DESIGN_NOT_APPROVED` in `tools/src/commands/pack-build.ts` (contracts/lesson-pack.md). Approval is
  per section (data-model.md `DesignApproval`, `Section.designHash`): it generates a section only
  from an approved design, refuses an unapproved or since-edited one (SC-030), and keeps an earlier
  generated section buildable while it or another section is edited (`wasSectionApproved`). It keeps
  hand-made exercises, passes `audio: false` for a language with no text-to-speech provider (T234),
  and makes no AI or network call. **Too few sources** (`NOT_ENOUGH_SOURCES`, for example after a
  withdrawal): it keeps that unit's last generated files, reports the unit as held and exits non-zero,
  still writing the other units; `soro pack build` then leaves the held unit's released packs as they
  are with the warning `UNIT_HELD`, and fails a held unit that was never released
  (contracts/tools-cli.md). Synthetic proof in `tools/tests/e2e/synthetic-course-generate.test.ts`: a
  `zz-synthetic` plan, items and sentences become a course that builds, verifies and plays to the end;
  editing the second section leaves the first buildable; withdrawing a source holds only its unit.
  **Decided 2026-12-04**: the earlier approved design of a section being edited is retrieved from the
  `soro-content` git history (the plan and spine versions whose hashes match the section's
  `designHash`); how is left to this task. A held unit that was released keeps its existing packs; a
  held unit that was never released fails `pack build`.
  T272 extends this proof to review nodes and the jump-ahead test. Depends on T255, T261, T262 and
  T263.
  **Done 2026-12-05**: `tools/src/commands/course-generate.ts` (`generateCourse`, pure apart from
  reading the plan's git history for an edited section's approved version) and the build rules in
  `pack-build.ts`. The synthetic proof covers generate, `--check`, build, verify and play; an edited
  second section; a withdrawal holding only its unit (released: `UNIT_HELD` warning, unreleased:
  error); `GENERATED_STALE`, `TEMPLATE_NOT_APPROVED` and prod `DESIGN_NOT_APPROVED`; hand-made
  exercises kept; and `audio: false` for a `"none"` provider. Review nodes, section reviews and
  jump-ahead tests are not generated yet (T271, T272).
- [X] T257 [P] **(TDD)** Review by item and sentence, in two passes (FR-090; contracts/tools-cli.md):
  `soro review queue --by sentence --pass text|audio` and `soro review decide --sentence|--learning-item
  --pass text|audio` in `tools/src/commands/review.ts`. The text pass shows all text parts together
  with their validation results; the audio pass shows the clips of items and sentences whose text is
  approved and whose clips are generated, beside that text, and is refused before the text is
  approved. One decision is recorded per content item through the existing `content_review_decision`
  (data-model.md `ContentItem.approval`), so approval records and agreement figures do not change. A
  part that fails leaves the rest undone and reported. Tests in `tools/tests/review.test.ts`. No
  migration.
  - *Done (2026-12-04)*: which parts make up a sentence or learning item is read from the course's
    `sentences.json` and `learning-items.json` (`--course`, in the private repository); a clip is
    matched to its text by `provenance.sourceItemId`. Only parts still `in_review` are decided, one
    `content_review_decision` each. `review queue` with no `--by` or `--pass` lists every item in
    review, as before.
- [X] T258 [P] **(TDD)** `soro content pull` in `tools/src/commands/content-pull.ts`
  (contracts/tools-cli.md). 8b has no way to bring approved items from the backend back into the
  course files; this adds it. It writes only approved, non-withdrawn items with a valid approval
  record (data-model.md `ContentItem.approval`, `ContentItem.withdrawn`), refuses any target directory inside the public repository except `content/fixtures/`, and is
  idempotent. Tests in `tools/tests/content-pull.test.ts`.
  - *Done (2026-12-04)*: `tools/src/commands/content-pull.ts`: reads approved, non-withdrawn
    `content_items` for the course's two languages, re-checks each row (status, withdrawal, schema,
    `isApprovalValid` under the bundle's policy history), keeps the newest version per item (never
    replacing a newer local one, never dropping local items), writes `items.json` only when it
    changes, and refuses a course inside this repository outside `content/fixtures/`. Not here:
    media files (Storage, T248) and drafted learning items and sentences, whose records T259 writes.
- [X] T259 **(TDD)** Move drafting to items and sentences (FR-090; contracts/ai-interface.md "Drafting
  tasks"). In `ai/src/tasks.ts`, `content-schema/src/ai-output.ts` and `tools/src/commands/draft.ts`:
  - add `draft.item` (prompt version 1) and new versions of `draft.sentence` (adds the scenario and
    the target items each sentence uses) and `draft.alternatives` (per item or sentence and
    direction, not per exercise); never edit a locked version;
  - retire `draft.distractors` from the task registry and the command, keeping its locked prompt file;
  - read the unit from an **approved** plan section, refuse an unapproved one (`DESIGN_NOT_APPROVED`;
    data-model.md `DesignApproval`), and offer the model only **approved** items (today it uses every
    non-withdrawn item);
  - a plan's fixed `form` is used as given; drafts never add, drop or reorder target items;
  - `draft.sentence` is given the plan unit's `recycledItems` and must use each in at least one
    sentence (FR-104; contracts/ai-interface.md; amended 2026-12-04); it never chooses recycled
    items itself;
  - mint base-language tile items from drafted translations with the base profile's tokenizer,
    one per distinct token in the course;
  - write each run's learning-item and sentence records, with provenance (data-model.md
    `ContentItem.provenance`), to the private drafts directory (T290), for T258 to use.
  Update the text eval harness (`tools/src/eval-harness/text.ts`, `evals/text/zz-synthetic/`) for the
  new tasks. Tests in `tools/tests/draft.test.ts`, `ai/tests/tasks.test.ts` and `ai/tests/prompts.test.ts`.
  Drafting stays blocked for real use (no provider or budget; T134; unblocked for Yoruba 2026-12-26:
  `gemini-4-neon`, within the drafting cap). Depends on T252, T262 and T290.
  **Done 2026-12-05**: prompts `draft.item/1`, `draft.sentence/2` and `draft.alternatives/2` (locked);
  `draft.distractors` is in `RETIRED_TASKS` and its prompt file stays; `soro draft` refuses the
  per-exercise versions (`PROMPT_RETIRED`). Units are read from `plan.json` and the spine, refused
  unless approved as they stand, before any call. `draft.item` keeps the plan's items and order
  (`DRAFT_ITEMS_MISMATCH`) and a fixed form as given (authored by the design's approver,
  `FIXED_FORM_KEPT` warning). `draft.sentence` tiles each sentence against the offered forms
  (`SENTENCE_UNTILED` sentences are left out) and fails on an unused recycled item
  (`RECYCLE_UNUSED`); base tile IDs are a hash of the token, so one per distinct token. Each run
  file holds the content items plus `learningItems`, `sentences` and `alternatives`. The eval
  harness reads each version's output schema from its frontmatter. **Not done here**: `soro content
  pull` reading those records into the course (T258's follow-up).
- [X] T260 **(TDD)** Validators for items and sentences, as core checks in
  `tools/src/validators/core.ts` (T177): every word of a sentence belongs to a learning item its unit
  or an earlier one introduces (`SENTENCE_UNKNOWN_WORD`, FR-091; data-model.md
  `Sentence.learningItemIds`); tiles match the sentence (`Sentence.targetTileItemIds`); a drafted
  form equals the plan's fixed form (`PlanUnit.targetItems`); meanings and answers are not duplicated across items in a way
  that would make a distractor correct (flag). Language-agnostic; tests in
  `tools/tests/validators/core.test.ts` with `zz-synthetic` and `segmentation: none`. `soro check`
  (T130) runs them. Depends on T177 and T252.
- [X] T290 **(TDD)** Drafts are private (FR-090; contracts/tools-cli.md "Private content"; decided
  2026-11-30). **Before T259.** Add `content/drafts/` to `.gitignore`, with a test beside the existing
  `content/courses/` one that a file there is ignored. Change `soro draft` (`tools/src/commands/draft.ts`)
  to write to the private drafts directory: `--drafts <dir>`, else `SORO_DRAFTS_ROOT`, else `../drafts/`
  beside the courses root; refuse any directory inside this repository except under
  `content/fixtures/` (`PUBLIC_REPOSITORY`). Make `soro policy lint` (`tools/src/commands/policy.ts`)
  check fixtures only and `soro check` check drafts for declared content types
  (contracts/language-bundle.md). Update `docs/dev/content-repository.md` (drafts move to
  `soro-content`). Tests in `tools/tests/draft.test.ts`, `tools/tests/policy-lint.test.ts` and
  `tools/tests/gitignore.test.ts`. Depends on T157's code part (done).
  - *Done (2026-12-04)*: `content/drafts/` is ignored (`tools/tests/gitignore.test.ts`, with
    `git check-ignore`); `draftsRoot` in `tools/src/lib/paths.ts` resolves `--drafts`, then
    `SORO_DRAFTS_ROOT`, then `../drafts/` beside the courses root, and refuses the repository
    outside `content/fixtures/` (`PUBLIC_REPOSITORY`) or no root at all (`DRAFTS_ROOT_REQUIRED`),
    before any provider call. `soro draft` and `soro content synthesize` use it (`--out` is now
    `--drafts`). `soro policy lint` checks fixtures only. **Not done here**: `soro check` checking
    drafts for declared content types, because `soro check` does not exist yet (T130, which waits
    on T177); T130 must include it.

- [X] T297 **(TDD)** Bring approved drafted records into the course files (FR-090; contracts/tools-cli.md
  `soro content pull`; added 2026-12-05). T258 pulls approved items but not the records that say how
  they fit together, and T259 writes those records only to the draft run files. Extend `soro content
  pull` (`tools/src/commands/content-pull.ts`) to read the run files in the private drafts directory
  (`DraftRun.learningItems`, `.sentences`, `.alternatives`) and write into the course's
  `learning-items.json` and `sentences.json`, and add accepted answers to the right lists
  (`Sentence.acceptedTargetItemIds` / `acceptedMeaningItemIds`, `LearningItem.formItemIds` /
  `acceptedMeaningItemIds`, by direction). A record is brought in only when **every** content item it
  references is approved, not withdrawn and has a valid approval record (the same checks as T258);
  otherwise it is left out and reported. A learning item's ID must be one of its plan unit's target
  items, and a sentence must still pass the T260 core checks against the course. It never replaces a
  newer local record, never drops a local one, writes a file only when it changes, is idempotent, and
  keeps T258's refusal of any directory inside this repository except `content/fixtures/`. Tests first
  in `tools/tests/content-pull.test.ts`, with `zz-synthetic` run files. Depends on T258 and T259;
  **blocks T137**.

**Checkpoint**: text-to-speech settings are bundle data, and an approved plan plus approved items and
sentences become a playable course with no exercise written or reviewed by hand, for the synthetic
language.

### 8c. Curriculum design; validators, Shadow Mode, audit and the synthetic-language proof

#### 8c.1 Curriculum design: the spine, course plan and syllabus (FR-085 to FR-089; added 2026-11-30)

**Purpose**: stage 1. The maintainer decides everything here. AI may suggest, but never sets order, and
nothing is used until the maintainer approves it. The spine, its rationale, the plan and the syllabus
live in the **private** `soro-content` repository (T157), not here.

**Order**: T261 → T262 → T263, T264; T263 → T294; T265 any time, before T266. T266 → T267 (ends with
the spine and its rationale approved together) → T268 → T269. Spine and plans are approved **per section**. Once
T269's first section is approved, T134 (R-12), the drafting budget and the eval sets of T134 and T135
reopen.

- [X] T261 **(TDD)** The spine schema, `checkSpine` and per-section approval (data-model.md "Spine",
  `SpineSection.approvals`, `Spine.settings`, `Band.fromScore`, `Spine.settings.jumpAhead` (its
  `questions`, `passShare` and `minAnswered` ranges), `Spine.settings.sectionReview` (`questions`
  15–20; added 2026-12-04, FR-103), `DesignApproval`; FR-086, FR-087, FR-100, FR-102) in
  `content-schema/src/spine.ts` and `content-schema/src/design-approval.ts`, with a two-section fixture
  spine in `content/fixtures/spine/spine.json`. Tests in `content-schema/tests/spine.test.ts` and
  `design-approval.test.ts`: every rule, including bands reachable and increasing, at least one
  benchmark per unit, points never lowered and thresholds never raised between versions;
  `isSectionApproved` false after any edit to that section and unchanged by an edit to another;
  `wasSectionApproved` true for an earlier approved hash; a plan section's approval also bound to its
  spine section's hash. **The spine names no language**: `checkSpine` takes the names of every
  language with a bundle (passed in as data, never written in code) and rejects a text field that
  contains one as a whole word (`SPINE_NAMES_LANGUAGE`), tested with `zz-synthetic`'s name. **Where
  the private spine is**: add the resolver in `tools/src/lib/content-roots.ts` (`--spine`, else
  `SORO_SPINE_FILE`, else `../spine/spine.json` beside `--courses`/`SORO_COURSES_ROOT`; fixture courses
  always use the fixture spine; not found is an error), alongside the existing courses root, with
  tests in `tools/tests/content-roots.test.ts`.
- [X] T262 **(TDD)** The course plan schema and `checkPlan` (data-model.md "CoursePlan",
  `PlanUnit.targetItems`, `PlanUnit.keyPhraseIds`; FR-087, FR-089) in `content-schema/src/plan.ts`.
  Tests in `content-schema/tests/plan.test.ts`: one failing case per code, a conforming plan passes,
  and the same results for a Yoruba-shaped fixture and `zz-synthetic`. A **draft** plan unit may have
  empty `targetItems` and `keyPhraseIds` (the structure, T268, comes before the syllabus, T269), and
  the phrases-first codes apply to a unit only once it has target items; `checkPlan(plan, spine,
  {forApproval: sectionId})` returns `SYLLABUS_INCOMPLETE` for a unit of that section with no target
  item or no key phrase. **Planned recycling** (FR-104; amended 2026-12-04): add
  `PlanUnit.recycledItems`; `RECYCLE_INVALID` for a recycled item no earlier plan unit introduces,
  or one listed twice in a unit; and, for approval, `SYLLABUS_INCOMPLETE` also for a unit after the
  course's first with no recycled item. Depends on T261.
- [X] T263 **(TDD)** Goals, scenarios, spine order and useful phrases first in the course data and
  `checkCurriculum` (data-model.md "Teach-before-test check"; FR-087 to FR-089, FR-091). Add
  `scenarioItemId` and `spineUnitId` to units (data-model.md `Unit.scenarioItemId`,
  `Unit.spineUnitId`), `spineId` to courses (`Course.spineId`) and `designHash` to sections
  (`Section.designHash`); put the scenario, points and bands in the outline
  (contracts/lesson-pack.md); add `SCENARIO_INVALID` to the build; and add the codes
  `SPINE_UNIT_UNKNOWN`, `SPINE_UNIT_TWICE`, `SPINE_ORDER`, `PHRASES_FIRST`, `GRAMMAR_FIRST_UNIT`,
  `GRAMMAR_ONLY`, `ITEM_WITHOUT_SENTENCE` and `SENTENCE_ITEM_LATER`. **Build-only codes**:
  `SPINE_UNIT_UNKNOWN`, `SPINE_UNIT_TWICE`, `SPINE_ORDER`, `ITEM_WITHOUT_SENTENCE` and
  `SENTENCE_ITEM_LATER` need `sentences` and the full spine, which packs do not carry, so only `soro
  pack build` runs them (it always passes both, and fails if either is missing); `soro content verify`
  runs every other code over what the packs carry. Tests first in
  `content-schema/tests/curriculum.test.ts`, `tools/tests/pack-build.test.ts` and
  `tools/tests/content-verify.test.ts`, for both a Yoruba fixture and `zz-synthetic` (SC-031): each
  build-only code fails the build; a build with no spine or no `sentences.json` fails; `content verify`
  on the built packs still reports `PHRASES_FIRST`, `GRAMMAR_FIRST_UNIT` and `GRAMMAR_ONLY` cases, and
  does not need the spine. Update both dev fixtures, the fixture README and the dev seed in
  the same pull request, so CI stays green. Depends on T252, T261 and T262.
- [X] T264 **(TDD)** `soro spine check|approve` and `soro plan check|approve` in
  `tools/src/commands/design.ts` (contracts/tools-cli.md). Only `approve` adds an approval
  (data-model.md `DesignApproval.contentHash`, `DesignApproval.spineSectionHash`), to one section
  (`--section`) or to the spine's settings (`--settings`); it needs `--by`, a pseudonymous ID
  (data-model.md `DesignApproval.approvedBy`), refuses a file that fails
  its check, refuses a plan section with an incomplete syllabus (`SYLLABUS_INCOMPLETE`), and refuses a
  plan section whose spine section or spine settings are not approved as they stand. Both commands
  take `--spine` (T261's resolver). Tests in `tools/tests/design.test.ts`.
- [X] T265 [P] **R-19 addition**: record the terms of use of the British Council–EAQUALS Core Inventory
  and the NCSSFL-ACTFL Can-Do Statements in `docs/curriculum/licence-audit.md`, from primary sources,
  beside the CEFR Companion Volume entry (T210, not cleared for copying). Whatever they say, Soro uses
  all three **for reference only**: benchmarks name a scale or heading, and no text is copied or
  closely paraphrased. Document the rule for authors in `docs/curriculum/authoring.md`.
- [X] T266 **Maintainer decides. Blocked by T157's local clone.** Write the spine, `spine/spine.json`,
  in the private repository: A1 in full at least, in our own words, with can-do goals, scenario
  briefs, points, bands, benchmarks and the jump-ahead settings (20 questions, `passShare` 0.85,
  `minAnswered` 10) and the section review length (`sectionReview.questions` 20; data-model.md
  `Spine.settings`). The first two sections are short (about 4–6 units
  each), as they are the launch scope. Claude may draft suggestions in a private draft file; the
  maintainer sets the order. `soro spine check` passes, including `SPINE_NAMES_LANGUAGE`. It is not
  approved yet: that happens at the end of T267. Depends on T261, T264 and T265.
  **Drafted 2026-12-04** by Claude Code (A1 in 4 sections of 5 units, A2 in 3 of 6; passes `soro spine
  check`). Awaiting the maintainer's review (soro-content `review/curriculum-draft-review.md`).
- [X] T267 Write `content/spine/spine-rationale.md` in the private repository: for each spine unit, why
  it is there and in that position, and what it was benchmarked against (named, not quoted); how points
  and bands were set; and an originality check confirming that no source text was copied. **Ends
  with approval**: once the rationale is written, the maintainer approves the spine together with it,
  each spine section and the settings with `soro spine approve` (data-model.md
  `SpineSection.approvals`). A later edit to the rationale's reasoning for a section means re-approving
  that section: a manual rule for the maintainer, not enforced by any check (decided 2026-12-04).
  Depends on T266.
  **Rationale drafted 2026-12-04**; nothing approved. Awaiting the maintainer's review.
- [X] T268 **Maintainer decides.** Write the structure of the Yoruba course plan,
  `courses/yo-from-en/plan.json`, in the private repository (FR-087): sections in spine order, each
  naming one spine section (at least the two launch sections), with can-do goals, scenarios, stages
  and lesson counts per unit (data-model.md `PlanUnit.canDo`, `PlanUnit.scenario`,
  `PlanUnit.lessonCount`), written for English speakers including heritage learners, starting with
  useful phrases. `targetItems` and `keyPhraseIds` may stay empty here; T269 fills them. `soro plan
  check` passes. Record in the rationale what heritage learners are expected to know already and
  where jump-ahead tests fall (at launch: the start of section 2). Depends on T262, T264 and T267.
  **Drafted 2026-12-04** for the two launch sections (`plan.json`, `plan-rationale.md`; passes `soro
  plan check`). Not approved.
- [X] T269 **Maintainer decides, as `rev-yo-01`. Blocked by T159** (the profile review). Fill in the
  **syllabus**: each plan unit's target items in teaching order (with fixed forms where the
  maintainer gives them), prerequisites, key phrases and Tip topics (data-model.md
  `PlanUnit.targetItems`, `PlanUnit.keyPhraseIds`, `PlanUnit.tips`), for the two launch sections.
  **Planned recycling** (FR-104; amended 2026-12-04): for each unit after the first, choose its
  `recycledItems` from earlier units, deliberately (items that fit the scenario, and items from
  every earlier unit over the section), enough that its sentences can give each core lesson at
  least 30% of exercises on earlier items. Record the reasoning per unit in the rationale.
  Approve **each section** with `soro plan approve --section`, which requires at least one target item
  and one key phrase in every unit, and a recycled item in every unit after the first
  (`SYLLABUS_INCOMPLETE`). The first section's approval **unblocks**
  the eval sets and candidate runs of T134 and T135, the drafting budget decision, and stage 2
  drafting (T137) for that section. Depends on T268.
  **Syllabus drafted 2026-12-04** for both launch sections (125 items, recycled items in units 2–10;
  would pass the approval check). The FSI course was not used (not cleared by T179).
  **Approved 2026-12-04** by `rev-yo-01` (after two review rounds; 137 items): the spine's seven
  sections and settings, and plan sections s1 and s2. This unblocks T134, T135 and T137 for those
  sections.
- [X] T294 **(TDD)** Planned recycling in the course data and `checkCurriculum` (data-model.md
  `Unit.recycledItemIds`, "Teach-before-test check"; FR-104, SC-037; added 2026-12-04). Add
  `recycledItemIds` to units and the codes `RECYCLE_SHARE` (after the course's first unit, a core
  lesson with under 30% of its exercises practising an item introduced by an earlier unit is a
  **warning**; a unit whose core lessons together are under 30% is an **error**; the 30% is a
  constant, not data) and `RECYCLE_UNUSED` (a recycled item no earlier unit introduces, or one used
  in none of the unit's sentences; **build-only**, like `ITEM_WITHOUT_SENTENCE`). `soro pack build`
  prints `RECYCLE_SHARE` warnings and fails on the unit error; `soro content verify` runs
  `RECYCLE_SHARE` over what the packs carry. Tests first in `content-schema/tests/curriculum.test.ts`,
  `tools/tests/pack-build.test.ts` and `tools/tests/content-verify.test.ts`, for a Yoruba fixture and
  `zz-synthetic`: exactly 30% passes, just under warns per lesson, a unit under 30% fails, the
  course's first unit is exempt, an exercise counts when any practised item is earlier, and recycling
  never weakens `USED_BEFORE_INTRODUCTION` or `SENTENCE_ITEM_LATER`. Update both dev fixtures (a
  second unit with recycled items), the fixture README and the dev seed in the same pull request.
  Depends on T263.

#### 8c.2 Validators, Shadow Mode, audit and the synthetic-language proof

- [X] T176 [P] **(TDD)** Write tests in `tools/tests/validators/` for the Validator interface
  (contracts/language-bundle.md "Validator interface"):
  - the registry resolves adapters by name, and an unknown name is an error;
  - aggregation gives a weighted score with informational checks at weight 0, and a verdict
    that is `approve` only with no `fail` or `error`;
  - an adapter that throws, times out or returns malformed output yields `error`, so the item goes
    to a human (fail closed);
  - the subprocess adapter sends JSON to a fake executable fixture and parses its output, treats
    a non-zero exit as `error`, passes `-I`, and makes no network calls;
  - the `stub` adapter is deterministic and `testOnly`;
  - validators receive only resources that are `cleared` for `validation`.
- [X] T177 Implement `tools/src/validators/{interface,registry,aggregate,subprocess,stub,core}.ts`,
  so that T176 passes. Move the core checks here. Create `tools/python/requirements.txt` (pinned)
  and `tools/python/README.md` (local setup; never shipped; not needed in CI).
- [ ] T178 **Blocked by T179 (R-19).** Implement the Yoruba-candidate adapters, each with
  recorded-fixture tests in `tools/tests/validators/<adapter>.test.ts`, only for resources R-19
  clears: `yotext-orthography`, `diacritic-restoration-crosscheck` (strip, restore, flag
  disagreeing words), `g2p-pronunciation` (informational only, never a tone judge),
  `corpus-attestation` and `ai-tone-diacritics` (through `ai/`, prompt from T126). Adapter names
  and code name tools or methods, never a language. Configure them in
  `content/languages/yo/validators.json`. The Oxford Dictionaries API is not used (research A19).
- [X] T179 **R-19 licence audit for Yoruba** (research R-19). Confirm, from primary sources, the
  licence and commercial-use terms of Yankari, each ÌròyìnSpeech release (text reported as
  CC BY-NC 4.0; audio distributed by ELRA), yotext, yoruba-g2p, the chosen diacritic-restoration
  model and its training data, and Wiktionary (CC BY-SA). Record the results in
  `content/languages/yo/resources.json` and the evidence in
  `docs/languages/yo/licence-audit.md`. Non-commercial or share-alike resources get no
  `draftingContext` use. **Blocks** T178, T180 for real Yoruba data and T186. Flag any resource
  that needs paid licensing before adopting it (CLAUDE.md budget rule).
  **Done 2026-12-04** (official pages only; unclear terms are not cleared): only Wiktionary is
  cleared (lookup). Yankari, yotext, yoruba-g2p (Epitran unchecked) and the restoration model stay
  pending; ÌròyìnSpeech text (CC BY-NC) and audio (ELRA, paid for commercial use) are excluded.
  The FSI Yoruba Basic Course is not confirmed public domain, so it is not a drafting source;
  Yorùbá Yé Mi is CC BY-NC-ND (topic-order reference only). T178 and T180 stay blocked for
  Yoruba data until a corpus or tool is cleared.
- [X] T180 [P] Add retrieval context to `soro draft` (T129): retrieve example sentences from
  resources cleared for `draftingContext`, pass them in a new prompt version
  (the next `draft.sentence` version after T259's), and record `retrievedExampleIds` in provenance. Test against a
  `zz-synthetic` corpus fixture in `tools/tests/draft-retrieval.test.ts`. The tests prove that an
  uncleared or share-alike resource is never retrieved. The prompt and docs must not claim
  grammatical correctness. **For Yoruba data, blocked by T179.**
  **Done 2026-12-05 for the synthetic language** (code, prompt `draft.sentence/3`, tests): retrieval
  in `tools/src/lib/retrieval.ts`, corpora read from a private directory (`--corpora`,
  `SORO_CORPORA_ROOT`, else `../corpora/` beside the courses root; `docs/dev/content-repository.md`).
  For Yoruba, nothing is retrieved until R-19 clears a corpus for `draftingContext` and its examples
  are placed in `soro-content`; no code change is needed then.
- [X] T181 **(TDD)** Write pgTAP tests in `backend/tests/pgtap/approval-policy.test.sql`:
  - policy state, events and reports are keyed by `content_type` text. A new type such as
    `text.word` works with no migration, and the report groups by exact type;
  - **server-side policy check** (`content_policy_check`, planned since 0007): a human decision
    whose `{policyId, policyVersion, mode}` does not match `approval_policy_state` for the item's
    language and exact content type is refused, and so is one whose content type has no policy there;
    a reverted type is checked against its effective mode;
  - `content_auto_approve` is refused unless the effective mode for the item's language and content type
    is `auto_with_audit` and the verdict is `approve`; it records the automated approver and the
    policy version;
  - it samples into `content_audit_queue` at `audit_rate` with a seeded, recorded draw;
  - `content_audit_decision` records agreement, and when agreement over `auditWindow` falls below
    the bar, it sets `effective_mode = shadow` and writes an `autoRevert` row in the same
    transaction;
  - after reversion, `content_auto_approve` is refused, and already approved items are unchanged;
  - `policy_publish` refuses `auto_with_audit` without a qualifying `reportId`;
  - `content_agreement_report` returns agreement, false-approve rate, confusion matrix and sample
    size per language, content type and check, from `content_review_events`;
  - RLS: reviewers see only their own language's queue.
- [X] T182 Create the migration `backend/supabase/migrations/0009_approval_policy.sql`, with
  `approval_policy_state`, `approval_policy_changes`, `content_audit_queue` and the functions
  `content_auto_approve`, `content_audit_decision`, `content_agreement_report`,
  `content_policy_state` and `policy_publish` (contracts/backend-api.md). It also **replaces 0007's
  `content_policy_check`**, which today only checks the shape of the policy `tools/` sends, so that
  the server compares it with `approval_policy_state`. T181 must pass. It
  depends on T128.
- [X] T183 [P] Implement `soro report agreement` in `tools/src/commands/report.ts`, with a fixture
  test in `tools/tests/report.test.ts` (per language, content type and check, with sample sizes; `--json`).
- [X] T184 [P] Implement `soro review audit list|decide` in `tools/src/commands/review.ts`. A
  rejection prompts `content correct` or `content withdraw` (T132). Add a test in
  `tools/tests/review-audit.test.ts`.
- [X] T185 **(TDD)** Write the end-to-end proof in `tools/tests/e2e/synthetic-bundle.test.ts`
  (SC-023, FR-051):
  1. Load the complete `zz-synthetic` bundle, which has a `stub` validator, `shadow` policy,
     `source: "none"` and a resources fixture.
  2. Run a validation over its fixture course with `soro check` against recorded backend
     fixtures.
  3. Record fixture-reviewer approvals under `shadow`, with agreement.
  4. `soro pack build --env local`, then `verifyPack`.
  5. Run an engine session over the built pack until the lesson completes, checking that every
     answer carries per-item outcomes (FR-073) and that the build ran `checkCurriculum`.
  6. In a temporary content root, run `soro language add zz-second --synthetic`, fill the profile
     from a fixture, copy the fixture course, and repeat steps 2–5.
  7. **Finer content types as data**, in `zz-second`:
     - add the policy entries `text.word: auto_with_audit` (with fixture evidence meeting the bar)
       and `text.sentence: human`, and tag the fixture items;
     - show that `soro check` requests automatic approval only for words, that sentences go to
       human review, and that both pack;
     - show that an item tagged with an undeclared `text.phrase` is refused.

  The test asserts that only files under the temporary content root changed, so no code change
  is needed for a new language. Add the bundle to `content/languages/zz-synthetic/` as part of
  T164 if it is not already complete.
- [ ] T186 **Blocked by T179 (R-19), T159, T178 and T269 (drafting).** The human reviewer is `rev-yo-01`. Run the first 100 Yoruba
  drafts through `soro check` and human review under `shadow`. Then record the agreement baseline
  (agreement, false-approve rate and sample size per kind and check) with `soro report agreement`
  in `docs/languages/yo/shadow-baseline.md`. Propose the real `bar` values for
  `content/languages/yo/approval-policy.json`, with a rationale. This task does **not** enable
  `auto_with_audit`; that is a separate, evidence-gated decision (FR-063).
- [X] T187 [P] Update `docs/launch/reviewers.md` and the release checklist (T150) for Shadow Mode:
  reviewers see validation results but decide independently, and audit duties begin only if a
  kind moves to `auto_with_audit`.

- [X] T188 **(TDD)** Write Deno tests in `backend/tests/functions/policy-drift.test.ts` for the
  `policy-drift` Edge Function (contracts/language-bundle.md "Publishing and drift detection").
  It uses a recorded GitHub fixture server and the local Supabase stack, with no live network.
  - It detects an unsynced `autoRevert`, an unpublished declared version on `main`, a published
    version missing from `main`, and an unexplained effective/declared mismatch (the highest
    severity).
  - It opens exactly one issue per finding, updates it on later runs instead of duplicating it,
    and closes it once the finding is resolved.
  - It sets `synced_to_bundle` when the entry appears on `main`.
  - It opens an issue after three fetch failures in a row.
  - Its only credential is the Issues-scoped token from Supabase secrets, and it never writes to
    the repository's contents.
- [X] T189 Implement `backend/supabase/functions/policy-drift/index.ts`. Add to migration 0009
  (T182) the `pg_cron` daily schedule and the `pg_net` call from the reversion transaction.
  Document creating the fine-grained token (this repository only; Issues read and write) in
  `docs/dev/policy-drift.md`. GitHub fine-grained tokens, `pg_cron` and `pg_net` are free. T188
  must pass. It depends on T182.
  **Done 2026-12-04 (code and docs)**: the live setup (label, token, secrets, deploy, Vault entries)
  is the maintainer's, listed in `docs/dev/policy-drift.md`. Until the Vault entries exist,
  `policy_drift_invoke()` does nothing.

### 8d. Text-to-speech providers and the audio lifecycle (decided 2026-11-29)

Audio is generated **only in the content pipeline (`tools/`)**, never at runtime: neither the app
nor the backend ever calls a text-to-speech provider for a learner. Every provider is an adapter
behind `ai/`'s `TextToSpeech` interface, and every voice setting is data in the language bundle.
Clips are generated once per fingerprint, mastered in private storage, and reused; rebuilding packs
never calls a provider. All adapter tests use recorded fixtures; CI makes no live calls
(`AI_LIVE=0`). T244 and T247 moved to the 8b follow-up (2026-11-30).

- [X] T245 [P] **(TDD)** Google text-to-speech adapter in `ai/src/providers/google/tts.ts`, behind
  `TextToSpeech` (contracts/ai-interface.md). **Amended 2026-12-05**: it uses the **Gemini API**
  with `gemini-3.8-flash-tts` and the item's **designed voice ID**, so
  the maintainer's Google spend cap (which covers Gemini) applies, and Soro's own $5 monthly cap
  still applies and fails closed. **Amended again 2026-12-05 (the maintainer)**: the request matches
  AI Studio's "Get code": `generateContent` on v1beta, the text alone with **no style** (each
  voice's `style` is null; a non-null style is refused), `temperature` 1 (tts.json
  `providerSettings`), audio out, the voice ID in `speechConfig.voiceConfig.voice`, and no language
  code or other setting; the 16-bit PCM is saved as a 24 kHz mono WAV master (T248). Calls are
  spaced to stay under the project's 10 requests a minute, and an HTTP 429 is retried after the
  wait Google asks for (at most twice). It refuses phoneme input (Gemini TTS documents none) and refuses
  `speakingRate`, `pitch` and `providerSettings` (Gemini has no such controls). Cost comes
  from the response's `usage`, else from the clip length at 25 tokens per second, at the prices in
  `ai/config/tts-providers.json` for the call's date; `estimateCostUsd` gives an upper bound for the
  budget check before each call. The key is `GEMINI_API_KEY`, from the environment only (never in
  the repository or CI). Tests in `ai/tests/providers/google-tts.test.ts` against fixtures
  (`ai/tests/fixtures/google-tts/`, built from Google's documented shape until the first approved
  call is recorded): the request built from a bundle voice, a successful response, a provider
  error, a missing key, a refused phoneme input and setting, cost in provenance (from usage and
  from duration, and at 2027 prices), and the network guard failing any live call when
  `AI_LIVE=0`. `soro content synthesize` registers it only with `AI_LIVE=1` and the key set.
  **Stop before the first paid call** for the maintainer's approval.
  - *Done on fixtures (2026-12-05)*: `createGoogleTts` in `ai/src/providers/google/tts.ts`, prices
    in `ai/config/tts-providers.json`, tests in `ai/tests/providers/google-tts.test.ts`; registered
    by `envTtsProviders` only with `AI_LIVE=1` and `GEMINI_API_KEY`; the synthesize command checks
    the adapter's estimate against the budget. Key setup: `docs/dev/gemini-api-key.md`.
  - *First paid calls (2026-12-05, approved by the maintainer)*: `soro tts smoke`
    (`tools/src/commands/tts-smoke.ts`; tests in `tools/tests/tts-smoke.test.ts`) spoke ọkọ, ọkọ̀,
    ọkọ́ and oko in all three voices (12 clips, in soro-content `evals/tts/yo/smoke-2026-12-05/`) and
    a reference script per voice (T299). 17 calls cost **$0.0294065** in all: 12 word clips $0.0028050,
    3 reference clips $0.0154875, and 2 reference clips made with a stray backslash before "!"
    (pnpm re-quoting the argument; fixed with `--reference-file`) $0.0111140. The first real
    response is `ai/tests/fixtures/google-tts/response-recorded.json` (audio replaced by a tone).
    **Rate limit**: the soro project is on Tier 1, **10 requests a minute** for
    `gemini-3.8-flash-tts`.
  - *No style, generateContent (2026-12-05, the maintainer)*: the adapter now matches AI Studio's
    "Get code" with no style, and paces calls (6.6 s apart) with retries after a 429. The smoke run
    was repeated with no style: per voice, ọkọ, ọkọ̀, ọkọ́ and oko alone and in the carrier sentence
    "Ọ̀rọ̀ náà ni: …", plus the reference script (27 calls, no 429, **$0.0239475**), into soro-content
    `evals/tts/yo/smoke-2026-12-05-no-style/`; the new reference clips replace the old in
    `audio/voices/`, and the style-prompt clips are kept in `evals/tts/yo/smoke-2026-12-05-style-prompt/`
    for comparison. The designed-voice field `speechConfig.voiceConfig.voice` is confirmed by these
    calls, and `response-recorded.json` is now a real generateContent response. **Open**: the
    maintainer's listening check of the no-style clips.
  - *Pronunciation, variant A (2026-12-26, the maintainer; T300, T301)*: the listening experiment
    (72 calls, **$0.143007**, soro-content `evals/tts/yo/pronunciation-2026-12-26/`) passed
    **variant A** for all three voices: ọkọ, ọkọ̀, ọkọ́ and oko all distinct, clean cuts, both
    sentences right. Yoruba's `tts.json` is variant A: carrier phrase "Ọ̀rọ̀ náà ni… {word}.",
    temperature 1, takes 1, no `lessonStyle`, no `languageCode`. **Inline style text is spoken by
    `gemini-3.8-flash-tts`** (B–D clips 9–13 s), so a `lessonStyle` now goes only in the
    Interactions API's `speech_metadata.style`, never in the transcript (tested); B–D are not
    re-run. `yo-NG` was accepted but is not used. Clips much longer than their text are flagged
    (`CLIP_TOO_LONG`). A word clip with no clear pause (Bísí's ọkọ in A) is fixed by a new take,
    which the reviewer picks.
- [ ] T246 [P] **(TDD)** ElevenLabs adapter (fallback only: not subscribed, decided 2026-11-30;
  built and tested against recorded fixtures, never called live without a new decision) in `ai/src/providers/elevenlabs/tts.ts`, behind the same
  interface, with the same kind of recorded-fixture tests in
  `ai/tests/providers/elevenlabs-tts.test.ts`. Which model supports which language is **data**
  in `ai/config/tts-providers.json` (for ElevenLabs, Yoruba is listed only for Eleven v3, as
  checked 2026-11-29), so the adapter returns `UNSUPPORTED_LANGUAGE` for a bundle that pairs a
  language with a model that does not list it, without naming a language in code.
- [ ] T248 **(TDD)** Masters, storage and the clip record (data-model.md `audio_clips`;
  research A12 "Audio lifecycle"). Each approved clip keeps a high-quality **master** (the
  provider's uncompressed output, stored losslessly as FLAC) in a **private** Supabase Storage
  bucket (`audio-masters`), never in this public repository (the command refuses to write a
  master inside the working tree, and `.gitignore` covers `**/audio-masters/`; only the dev
  fixtures' placeholder clips are committed), plus the compressed pack version (AAC-LC `.m4a`,
  A12). Add the migration
  `backend/supabase/migrations/0010_audio_clips.sql` (table `audio_clips`: fingerprint, item and
  version, approval, provenance, master and pack storage paths, sizes and hashes; reviewer and
  admin read, function-only writes) with pgTAP tests in `backend/tests/pgtap/audio-clips.test.sql`.
  Add `soro audio encode [--language <code>]`, which re-encodes pack versions from masters with
  **no provider calls** (tested with a provider that fails if called).
- [ ] T249 **(TDD)** `soro audio regenerate --language <code> --where provider=<old>` (also
  `model=`, `voice=`) in `tools/src/commands/audio.ts`: for every matching clip it generates a new
  version with the bundle's current `tts.json`, through the cache, and queues it for approval
  under the policy in force. The old approved version stays in packs until the new one is
  approved. `--dry-run` lists the clips and the estimated cost. Tests in
  `tools/tests/audio-regenerate.test.ts` with recorded fixtures.
- [ ] T250 **(TDD)** Per-clip cost logging. Every provider call is logged (the `tools/` cost log and
  `ai_calls`, with the clip fingerprint and item); a cache hit is logged as a reuse with zero cost
  and makes no call. The budget guard (T125) applies to synthesis. `soro report audio-cost
  [--language <code>]` totals calls, characters and cost per provider. Tests in
  `tools/tests/audio-cost.test.ts`.
- [X] T298 **(TDD)** Voice assignment (FR-106; contracts/language-bundle.md "tts.json"; decided
  2026-12-05). `assignVoice` in `tools/src/lib/voices.ts`: each spoken text item (a learning-item
  form or a sentence) gets the voice whose `key` scores highest in SHA-256(item ID, key)
  (rendezvous hashing); an item whose current clip records a `voiceKey` still in the list keeps
  it. `soro content synthesize` uses it, and records `voiceKey`, `voiceId` and the character as
  `voiceName` in provenance. Tests in `tools/tests/voices.test.ts`: deterministic; balanced (each of
  three voices gets 30–37% of 3,000 IDs); adding a voice moves only items to the new voice;
  removing one moves only its items; a recorded voice is kept; and `tools/tests/synthesize.test.ts`:
  one clip per item whatever the number of voices, with the voice in provenance.
  - *Done (2026-12-05)*: `tools/src/lib/voices.ts`; provenance gains `voiceKey` (and
    `voiceLocale` becomes optional) in `content-schema/src/item.ts`.
- [X] T299 Keep the designed voices recoverable (decided 2026-12-05). Google deletes a designed voice
  after a year unused. `docs/audio/voice-characters.md` records each voice's character, voice ID
  and exact design description, and how to recreate a voice (it may sound slightly different: the
  new ID goes into `tts.json`, and `soro audio regenerate --where voice=<old ID>` (T249) makes new
  clips for approval). A reference sample clip per voice is kept in the private `soro-content`
  repository (`audio/voices/<key>/`), never in this one. **Maintainer**: paste the three design
  descriptions and add the three reference clips.
  - *Done (2026-12-05)*: the descriptions (language code `yo`) are in
    `docs/audio/voice-characters.md`; the reference clips (the maintainer's script, in each voice)
    were made by `soro tts smoke` into soro-content `audio/voices/<key>/reference.wav`.
- [X] T300 **(TDD)** Pronunciation settings for target-language clips (decided 2026-12-26 by the
  maintainer; contracts/language-bundle.md "tts.json", contracts/ai-interface.md "TextToSpeech",
  research "Pronunciation of target-language clips"). Language-agnostic; Yoruba is the example.
  - **Settings**: an optional `pronunciation` block in `tts.json`: `carrierPhrase` (a short
    target-language lead-in with a pause and the `{word}` slot, NFC; Yoruba
    `"Ọ̀rọ̀ náà ni… {word}."`), `lessonStyle` (an optional pronunciation-only instruction sent
    **only** with target-language lesson clips, never with base-language lines such as the reference
    script; each voice's own `style` stays null), `languageCode` (an optional speech language code,
    sent only once a provider is shown to accept it), `temperature` (default 1; replaces
    `providerSettings.temperature`) and `takes` (default 1). Schema and resolution in
    `content-schema/src/bundle.ts`; tests in `content-schema/tests/bundle.test.ts`.
  - **Word clips by carrier phrase**: each learning-item form is spoken inside the carrier phrase;
    `trimCarrier` (`tools/src/lib/carrier-trim.ts`) finds the last clear pause before the word from
    10 ms frame energy, cuts in it with a short pre-roll and a 10 ms fade-in, and returns the cut
    positions, which go into the clip's provenance (`trim`). A clip with no clear pause is not
    trimmed: it fails safely (`NO_CLEAR_PAUSE`) and is reported for review, never drafted as a
    word clip. Sentence clips stay whole. Tests in `tools/tests/carrier-trim.test.ts` on synthetic
    audio and on frame envelopes recorded from real carrier clips (no provider audio in this
    repository).
  - **Text gate**: before any provider call, the text must be the item's approved version's text,
    NFC, and carry only marks the language profile lists (`checkSpeakableText`,
    `tools/src/lib/speakable.ts`); anything else is refused (`TEXT_NOT_APPROVED_FORM`).
  - **Takes**: `takes` > 1 makes that many takes of a clip, drafted as successive versions of the
    same audio item (each with `take` in provenance, a different fingerprint); the reviewer
    approves the best with `soro review decide --item <id> --version <n>` and requests changes on
    the rest.
  - **Last resort**: the per-item `speechInput` override (FR-084) stays for words a voice keeps
    getting wrong.
  - The Google adapter sends `temperature`, and `speechConfig.languageCode` only when
    `languageCode` is set; it still refuses a voice `style` and any `providerSettings`.
    **Amended after T301 (2026-12-26)**: inline style text is spoken, so a clip with a
    `lessonStyle` goes to the Interactions API with the style in `speech_metadata.style` and the
    transcript alone; a test fails if style text appears in any transcript. A lesson style with a
    `languageCode` or a temperature other than 1 is refused (neither is documented or verified on
    that API). Tests in `ai/tests/providers/google-tts.test.ts` against recorded fixtures (audio
    replaced by a tone).
  - **Clip length check** (`tools/src/lib/clip-length.ts`): a clip longer than 2 s plus 0.2 s a
    letter of what was spoken is drafted but flagged `CLIP_TOO_LONG` for review (`content
    synthesize` `needsReview`; `tts experiment` `flag`). Tested on the 72 recorded T301 lengths.
  - **No clear pause**: the fix is a new take (raise `takes`, or synthesize again), and the
    reviewer picks the best.
- [X] T301 Listening experiment for the pronunciation settings (the maintainer, 2026-12-26). `soro
  tts experiment` (`tools/src/commands/tts-experiment.ts`): per voice and variant, ọkọ, ọkọ̀, ọkọ́
  and oko as trimmed word clips and "Ẹ káàárọ̀ mà." and "Kí ni orúkọ yín?" whole. Variants: **A**
  carrier phrase, no `lessonStyle`, temperature 1; **B** A plus `lessonStyle`; **C** B at
  temperature 0.5; **D** B plus `languageCode` (only if the API accepts it). Files
  `<voice>_<variant>_<item>.wav` (uncompressed) in a dated folder in soro-content
  `evals/tts/yo/`, with a README table of the variants. Paced under 10 requests a minute; stops
  before more than $0.25. **Maintainer**: listen, and choose the Yoruba `pronunciation` settings.
  - *Run (2026-12-26)*: 72 calls, **$0.143007**, into soro-content
    `evals/tts/yo/pronunciation-2026-12-26/`. `yo-NG` was accepted. With the style as a line
    before the text, the model **read the lesson style aloud** in every B–D clip (9–13 s), so B–D
    sentences include it (the trimmed words do not). One word clip (Bísí, ọkọ, A) had no clear
    pause and failed safely. Recorded fixtures: `response-lesson-recorded.json` and 12 carrier
    envelopes (`tools/tests/fixtures/carrier-trim/`).
  - *Result (the maintainer, 2026-12-26)*: **variant A passes** for all three voices and is the
    Yoruba default, and the documented default for new languages
    (`docs/languages/adding-a-language.md`). B–D are not re-run; see T245's notes.
- [ ] T251 [P] **(TDD)** Runtime guard: the `tts.synthesize` task is registered with
  `allowedCallers: ['tools']` only, so the gateway refuses it; and a lint test in
  `tools/tests/no-runtime-tts.test.ts` fails if `frontend/src` or `backend/supabase/functions`
  imports a text-to-speech adapter or the `TextToSpeech` implementation.

**Checkpoint**: content can be drafted, validated, reviewed, approved under the policy in force,
audited, corrected, withdrawn, packed and published. Every step is auditable, policies change
without code changes, and no item without a valid approval can ship.

### 8e. Unit shape, quality loop and progress (FR-093 to FR-102; added 2026-11-30)

**Purpose**: give every unit its guidebook and review node, end every section with a section review
node, revisit earlier units in a planned way, close the quality loop for AI-drafted content, and
show progress on the spine. It follows 8c and does not wait for 8d.

**Independent Test**: User Story 6's Independent Test, on the two-section `zz-synthetic` fixture course.

**Order**: T270 has moved to the front of the 8b follow-up and is done before anything here. T271 →
T272 → T273; T295 after T272 (and T294). T274 before any UI task. Then (T275 → T296 → T276, T277), (T278), (T279 → T280, T281), (T282 →
T283), (T284 → T285) and (T286 → T287) in parallel, then T288 and T289. T282 also needs T141. T292 any time, before T280
ships.

**Schema and engine**

- [X] T271 **(TDD)** Unit shape, guidebook and lesson kinds in the schema (data-model.md "Course,
  Section, Unit and Lesson"; FR-003, FR-093, FR-094): `Lesson.kind` and `Lesson.presentCount`,
  `Unit.reviewLessonId`, `Unit.keyPhraseIds`, `Section.jumpAheadLessonId`; a jump-ahead pool with at
  least `presentCount` reading/writing exercises; the outline, `lesson.json` and pack changes
  (contracts/lesson-pack.md); `checkCurriculum` codes `REVIEW_NODE_INVALID`, `JUMP_AHEAD_INVALID` and
  `GUIDEBOOK_INVALID`, and the `UNIT_SHAPE` warning. `unlock` order ignores jump-ahead tests.
  **Amended 2026-12-04** (FR-095, FR-103): review pools hold only their own unit's items (the
  earlier-units part is chosen on the device from installed packs and never packed, so
  `REVIEW_NODE_INVALID` is unchanged and no pack grows for it); add `Lesson.kind: sectionReview`,
  `Section.reviewLessonId` (required, stable), the outline's section `reviewLessonId` and
  `settings.sectionReview`, section review packs (`<courseId>.<sectionId>.<lessonId>`, no Tips) and
  `SECTION_REVIEW_INVALID`; course order and `unlock` put the section review node after the
  section's last unit, so it unlocks after the last unit's review node and its completion unlocks the
  next section. Update both dev fixtures to two sections with review nodes and section review nodes,
  the dev seed and the README, in the same pull request. Tests in `content-schema/tests/` (course, curriculum, pack, pack-verify) and
  `tools/tests/pack-build.test.ts`. Depends on T263.
- [X] T272 **(TDD)** Review and jump-ahead pools in `engine/src/generate/` (`assembleUnit` adds the
  review pool; `assembleJumpAhead`), and in `soro course generate` (data-model.md `Lesson.kind`,
  `Lesson.presentCount`), and (amended 2026-12-04) `assembleSectionReview` (contracts/engine-api.md
  "Exercise generation"; FR-095, FR-103). Tests: pools
  introduce nothing, cover every item (review, section review) or every earlier unit (jump-ahead),
  keep to their limits and the 3 MB pack limit, are deterministic, and a jump-ahead pool holds at
  least the spine's `jumpAhead.questions` reading/writing exercises; a review pool holds no other
  unit's exercises (earlier units are taken from installed packs on the device, T273, T276); a
  section review pool covers every item of the section and holds at least
  `sectionReview.questions` exercises that are not speaking. **Updates T256's
  proof**: `tools/tests/e2e/synthetic-course-generate.test.ts` now generates the two-section
  `zz-synthetic` course with review nodes, section review nodes and a jump-ahead test, and plays
  each. Depends on T255, T256
  and T271.
- [X] T273 **(TDD)** Weak items, selection and session kinds (contracts/engine-api.md "Weak items and
  pools", "Lesson runner"; FR-095, FR-102, FR-103): `rankWeakItems`, `selectReview`,
  `selectSectionReview` (added 2026-12-04), `selectJumpAhead` and `jumpAheadResult` in
  `engine/src/progress/`, and the `review`, `sectionReview` and `jumpAhead` kinds in
  `engine/src/session/`, reading data-model.md `item_outcomes.outcome` and `item_outcomes.hlc`. Unit,
  property and synthetic tests: every guarantee in the contract (SC-034); **the one weak-item order**
  of FR-095, SC-034 and the contract, including an item answered wrong long ago with many correct
  answers since still ranking above every item never answered wrong, items with no outcomes between
  the two groups, a more recent wrong answer ranking above an older one, and skipped outcomes ignored;
  **among equals, the least recently practised first** (amended 2026-12-04), then course order;
  `selectReview` and `selectSectionReview` take `floor(0.3 × count)` (3 of 10, 4 of 15) from
  `earlier`, the exercises of installed earlier packs, and the rest from their own pool, each part
  weakest first; an item from the course's first unit returns in a much later unit's review when it
  is the weakest (no cap on how far back); with no earlier packs, or too few playable ones, the pool
  fills the rest and the queue is still full length; exercises that introduce an item are never
  used; the same history and the same installed packs give the same queue, whatever order the
  packs are listed in; `selectSectionReview` covers every unit of the section in its pool part
  before going on in rank order;
  the same selection on two devices with the same merged history; the saved queue survives restore;
  jump-ahead is always full length (`count`, topped up from completed earlier units), never re-queues,
  shows no new items, and gives `noResult` below `minAnswered`; at the launch settings (20, 0.85, 10),
  17 of 20 passes, 16 of 20 does not, and 9 answered gives no result.

- [X] T295 **(TDD)** Planned recycling in generation (contracts/engine-api.md "Exercise generation";
  FR-104, SC-037; added 2026-12-04): `assembleUnit` takes `earlierUnits` and places the sentences that
  use the plan unit's `recycledItems`, in plan order, over its core lessons so each reaches 30% of
  exercises on earlier items, returning `NOT_ENOUGH_RECYCLING` when the unit together cannot; `soro
  course generate` copies `recycledItems` to `Unit.recycledItemIds`. Tests in
  `engine/tests/generate/assemble.test.ts` (each lesson at 30% or more when sources allow; the first
  unit untouched; deterministic; recycled items never introduced again; `NOT_ENOUGH_RECYCLING`) and
  the synthetic e2e test of T272, whose generated `zz-synthetic` course passes `RECYCLE_SHARE` with no
  warning. Depends on T255, T256, T272 and T294.

**Unit shape**

  *Partly done 2026-12-04 (with T256, which needs generated units after the first to build)*:
  `assembleUnit` reserves at least 30% of each core lesson's slots for exercises practising an
  earlier unit's item, and returns `NOT_ENOUGH_RECYCLING` when the unit cannot reach it. *Done
  2026-12-05*: `earlierUnits`, and the recycling sentences placed in plan order across the core
  lessons, with the reserved slots shared round-robin over the recycled items.
- [X] T274 Add to `docs/design/` before any code (Principle X): the unit header (can-do goal and
  scenario), the guidebook sheet (extends `TipSheet`), the review node, the section review node
  (added 2026-12-04), the score chip, the milestone
  card, the jump-ahead entry and result, and the report-a-problem sheet, in `README.md`, `bundle.css`
  and `screens.md`. The score and milestone are not game rewards: no streaks, gems or comparison.
- [X] T275 Unit header and guidebook (FR-088, FR-094) in `frontend/app/(tabs)/course.tsx` and
  `frontend/src/lesson/Guidebook.tsx`, replacing the Tips action where a unit has key phrases. Key
  phrases show text, meaning and a play button; withdrawn ones are hidden. Extend
  `frontend/tests/components/course-screen.test.tsx`; add `guidebook.test.tsx`. Copy in locale files.
  Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T296 **(TDD)** Keep completed units' packs and restore missing ones (FR-039, FR-105, SC-038;
  contracts/lesson-pack.md "Kept and restored"; added 2026-12-04). Extends the pack manager (T077),
  update client (T078) and downloads UI (T081), which are done:
  - the app never deletes an installed pack on its own (no eviction for space or age); only the
    learner's delete in the downloads screen removes one, and it records the pack in a new device
    table `pack_deletions` (data-model.md; a device migration), cleared when the learner downloads it
    again;
  - `frontend/src/packs/restore.ts`: when online, and on Wi-Fi when Wi-Fi only is on, it finds every
    pack of a completed unit (its core lessons and review node; from completions and the outline)
    that is not installed and not in `pack_deletions`, and downloads them one at a time, quietly in
    the background, through the existing manager: staged, Range-resumed, verified, installed
    atomically. No size prompt, no blocking UI, never during a lesson's network-sensitive steps, and
    a failure (no storage, network) is retried later without a message. It runs after sync on
    start-up and on reconnect;
  - the downloads screen's delete confirmation for a completed unit's lesson says reviews use it.
  Tests in `frontend/tests/packs/restore.test.ts` and extended `downloads.test.tsx`: a reinstall and a
  new device restore every completed, undeleted pack; a learner-deleted pack is not restored, and is
  again after the learner re-downloads it; Wi-Fi only respected; an interrupted restore resumes
  without re-fetching; low storage fails cleanly and retries; nothing is downloaded when the app
  starts a review; no automatic deletion path exists. Copy in locale files. Depends on T271 and T273.
- [X] T302 **(TDD)** Store installed pack locations relative to the app's documents folder (FR-039,
  FR-105; added 2026-12-27). iOS gives the app's data folder a new absolute path when the app is
  updated, so the full paths in the device `packs` table (data-model.md) stop reading and downloaded
  lessons are lost. `packs.path` becomes `packs/<packId>@<version>`, resolved against the current
  documents folder whenever it is read (`frontend/src/packs/locations.ts`). A start-up migration
  converts each full path to the relative form when the pack still reads and verifies; a pack that
  no longer reads has its record dropped (not a learner delete, so not in `pack_deletions`) and is
  downloaded again. The pack manager re-downloads a recorded version whose files no longer verify
  instead of treating it as installed. Tests in `frontend/tests/packs/locations.test.ts`: an update
  that moves the documents folder keeps every lesson with nothing downloaded; the migration; a pack
  that genuinely no longer reads is downloaded again.
- [X] T303 **(TDD)** `soro course init <courseId> [--target <code>] [--base <code>]` (FR-087;
  contracts/tools-cli.md; added 2026-12-27). A course with an approved plan has no `course.json`
  until `soro course generate` runs, and that needs approved items, which need drafts; but `draft`,
  `course generate`, `status` and the review console all find a course by its `course.json`, so a
  new course could not be started without writing one by hand. `tools/src/commands/course-init.ts`
  writes the seed (`courseId`, target and base languages, version `0.1.0`, the plan's `spineId`,
  `sections: []`) once the plan passes `checkPlan` with at least one section approved as it stands.
  No content, no approvals; never overwrites; refused inside this repository. Tests in
  `tools/tests/course-init.test.ts`.
- [X] T276 The review node and the section review node (FR-095, FR-103; section review added
  2026-12-04) in the lesson runner and course screen (after T275, which edits the same course
  screen): selection from data-model.md `item_outcomes` at the start of the attempt, offline, with
  `selectReview` (about 70% from the unit, 30% from earlier units) or `selectSectionReview`. The
  app gathers `earlier` from data-model.md `packs`: every installed pack of a core lesson or review
  node of an earlier unit (for a section review node, of a unit before the section), from any
  earlier unit, read from local storage only; it **never downloads anything** for a review and never
  shows a "needs download" message for an earlier pack. The queue is saved; a queued exercise whose
  pack has since been deleted is removed as skipped when it comes up (amended 2026-12-04).
  Completing a review node completes the unit and unlocks the next lesson; the section review node
  is shown after the section's last unit, and completing it unlocks the next section and is what
  makes the milestone card due (T285). Tests in `frontend/tests/components/review-node.test.tsx` and
  `section-review.test.tsx` (weak items first, earlier units' items present after the first unit,
  an item from a long-past unit returning, no earlier packs installed giving a full-length review
  from the pool with no download attempted, a pack deleted mid-attempt, every unit covered, resume,
  withdrawn and skipped modalities, next section locked until the section review node is
  complete). Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T277 **(TDD)** Every unit works with speaking off (FR-096, SC-032): `SPEAKING_DEPENDENT` in
  `checkCurriculum`, tested in `content-schema/tests/curriculum.test.ts` for core lessons, review
  pools, section review pools and jump-ahead pools; and an end-to-end engine test in
  `tools/tests/e2e/speaking-off.test.ts` that plays every lesson of the generated `zz-synthetic` course
  with `speechSource: 'none'` to its end, at full length, including each review node and section
  review node with no earlier packs installed (its own pool alone must fill it). Depends on T272 and
  T273.

**Quality loop**

- [X] T278 **(TDD)** Spot checks (data-model.md `SpotCheck.learningItemIds`, `SpotCheck.sentenceIds`,
  `SpotCheck.audioItemIds`, `SpotCheck.sameAsApprover`, `SpotCheck.result`, `SpotCheck.reviewerId`;
  FR-097, SC-036): the schema in
  `content-schema/src/spot-check.ts`, `soro review spot-check record`, and the `--env prod` build rules
  `SPOT_CHECK_MISSING` and `SPOT_CHECK_STALE`. A check covers the unit's introduced items, all its
  sentences and every clip they use; IDs, not versions, are compared, so a correction needs no new
  check, but a new item, sentence or clip does. `sameAsApprover` is worked out from the approval
  records, never typed; until a second fluent speaker is found (T291) the check may be recorded as
  `rev-yo-01`, and the build then warns that checker and approver are the same person. Tests in
  `content-schema/tests/spot-check.test.ts` and `tools/tests/spot-check.test.ts`. **Update
  `docs/launch/reviewers.md`**: the spot check is required per unit before release (no longer
  "recommended, non-blocking", and no longer "about 10% of each unit's items"); it covers items,
  sentences and clips; `rev-yo-01` may record it until a second fluent speaker is found; update the
  `rev-yo-02` row and the decision log to match.
- [X] T279 **(TDD)** Problem reports on the server (contracts/backend-api.md "Problem reports and error
  rates"; data-model.md `content_problem_reports.report_id`, `content_problem_reports.typed_answer`,
  `content_problem_reports.at`, `content_problem_reports.reason`, `content_problem_reports.status`;
  FR-098, SC-035): write `backend/tests/pgtap/problem-reports.test.sql`
  first: exact fields only; `report_id` must be a UUIDv4 (a UUIDv7 or other version is refused);
  `typed_answer` null or NFC and at most 200 Unicode code points counted after NFC (`char_length`; 201
  refused), including a test where 200 code points end in a stacked-mark Yoruba letter such as ẹ́
  (two or more code points after NFC) and a test that one more such letter is refused; unknown
  `reason` and `status` values refused; idempotent; only the date kept;
  **nothing links a report to a sender**: no identity, device or HLC column, no per-identity quota
  table, and no table keyed by identity is written by `report_problem`; the caps (100 open per
  exercise, 2,000 a day in all) return `RATE_LIMITED`; reviewers see only their languages and see typed
  answers; retention job; learners cannot read. Then the migration with `content_problem_reports`,
  `report_problem`, `problem_reports_list` and `problem_reports_resolve` (no quota table). It takes the
  next free migration number when built.
- [X] T280 "Report a problem" on every exercise, in the feedback panel once answered (FR-098; decided
  2026-12-05): the sheet, `report_outbox` (a device
  migration; data-model.md `report_outbox.payload`, `report_outbox.day`) and sending from the existing
  background sync, in `frontend/src/lesson/ReportProblem.tsx` and `frontend/src/sync/reports.ts`. Four
  reasons and no comment field. For a typed exercise the report includes the learner's typed answer
  as typed (NFC), which is never over 200 characters because the answer field stops there (T292), so
  nothing is cut; for tiles, choices and speech it includes none. **The sheet shows
  exactly what will be sent**, the typed answer included, before the learner sends or cancels, and
  says that a sent report cannot be linked to them, so deleting the account cannot remove it. The
  `reportId` is a fresh UUIDv4; no identity, device ID or HLC is sent. At most 20 a day, counted on the
  device only: once the limit is reached, the sheet says so and nothing is queued. A report the server
  refuses with `RATE_LIMITED` is dropped quietly, with no retry. Once sent, the payload is cleared and
  the ID replaced. Works offline and for
  every exercise type and lesson kind, never changes the attempt. Tests: the payload equals what the
  sheet showed, cancel sends nothing, a 200-character answer sent whole, no typed answer for non-typed exercises,
  UUIDv4, offline queue, sent once, the daily device count, the 21st report of a day shown as over the
  limit and not queued, a server `RATE_LIMITED` dropping the report with no retry, screen-reader
  labels, both themes and RTL.
  Depends on T274 and T279. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T292 **(TDD)** Cap typed answers at 200 characters (FR-098; decided 2026-12-04). In
  `frontend/src/ui/AnswerField.tsx`, every typed exercise's answer field accepts at most 200 Unicode
  code points counted after NFC normalisation (the same count as the report and the database check,
  T279) and simply stops accepting more, including on paste; no message, no cutting later. The pack
  build counts accepted answers the same way. Add `ANSWER_TOO_LONG` to `soro pack build`
  (contracts/lesson-pack.md "Build-time rules"): a typed exercise with an accepted answer over 200
  code points fails (data-model.md `Exercise.accepted[]`). Tests in
  `frontend/tests/components/answer-field.test.tsx` (typing and pasting past 200; a stacked-mark Yoruba
  letter such as ẹ́, typed decomposed, counts as its code points after NFC and is refused whole when it
  would pass 200) and `tools/tests/pack-build.test.ts` (an accepted answer of 200 code points ending in
  ẹ́ passes; 201 fails). Built with the design system (see "Design
  system" above; FR-077, FR-078). Any time; T280 relies on it.
- [X] T281 `soro review reports list|resolve` in `tools/src/commands/review.ts`, next to `review
  queue` (not parallel with T278, which edits the same file), showing each report's reason and typed
  answer, with a recorded-fixture test in `tools/tests/review-reports.test.ts`. Resolving as corrected or
  withdrawn points to `soro content correct|withdraw` (T132). Depends on T279.
- [ ] T282 **(TDD)** Aggregated error rates (FR-099, SC-035; data-model.md
  `learning_item_outcomes.hlc`, `learner_settings.key`): `content_item_error_rates` in the same
  migration as T279 or the next one, with `backend/tests/pgtap/error-rates.test.sql` first: **only the
  maintainer** (admin) can call it, and reviewers and learners are refused; the period is one ended
  calendar month (UTC), and a current, future or other window is refused; only learners whose
  **synced** `learningEvents` setting is `true` are counted, so a learner with it `false` or with no
  synced value is never counted, past outcomes included, from when the setting reaches the server;
  items with 9 learners are omitted and with 10 are reported, and the minimum is not a parameter;
  skipped outcomes and excluded lessons are left out; nothing per-learner is returned or stored.
  Depends on T141 (which syncs the setting) and T279.
- [ ] T283 [P] `soro report error-rates --month <YYYY-MM> [--outliers]` in
  `tools/src/commands/report.ts`, maintainer session only; output to the terminal only. It builds
  `excludeLessonIds` itself from the course outline: every section's `jumpAheadLessonId` (data-model.md
  `Section.jumpAheadLessonId`), never from a flag. Outlier rule as in contracts/tools-cli.md. Tests in
  `tools/tests/report-error-rates.test.ts`, including one that every jump-ahead lesson in the outline is
  always in `excludeLessonIds`, for a course with several sections. Depends on T282.

**Progress**

- [X] T284 **(TDD)** `soroScore` in `engine/src/progress/score.ts` (contracts/engine-api.md "Soro Score";
  FR-100, SC-033): unit, property (never decreases; merge-order independent) and synthetic tests,
  including two courses on one spine scoring the same, and a lesson added to a completed unit.
- [X] T285 The score and the milestone card (FR-100, FR-101) on the course screen and after a section's
  section review node (amended 2026-12-04, FR-103; not after its last unit's review node), from
  completions and the outline, offline. data-model.md `milestones_seen` is
  device-only. Sections completed by a jump-ahead pass get no milestone cards (T287 shows the result
  screen instead). Teen
  copy is neutral (FR-044). Tests in `frontend/tests/components/score.test.tsx` and `milestone.test.tsx`.
  Depends on T274 and T284. Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T286 **(TDD)** Passing a jump-ahead test on the device (FR-102): `recordJumpAhead` in
  `frontend/src/sync/local-progress.ts` writes the completions (every lesson of every earlier unit
  and, amended 2026-12-04, every earlier section's section review node) and the unlock, with their
  ops, in one transaction (data-model.md `completions.lesson_id`, `unlocks.lesson_id`). The test itself is not
  added to completions. Tests in `frontend/tests/sync/jump-ahead.test.ts` and the sync parity test:
  force-quit, replays, a second device, merging with lessons completed elsewhere; no item outcomes are
  invented; the test lesson is never in completions.
- [X] T287 The jump-ahead entry, test and result (FR-102) on the course screen and lesson runner, also
  while the section is locked, with word hints and "new" markers off. It is offered only while an
  earlier unit is incomplete. A pass shows one result screen listing the units marked complete, not
  their sections' milestone cards. Not-passed and no-result copy is neutral. Tests in `frontend/tests/components/jump-ahead.test.tsx`. Depends on T273, T274 and T286.
  Built with the design system (see "Design system" above; FR-077, FR-078).
- [X] T288 Write the Maestro flow `frontend/tests/e2e/us6-course.yaml` for User Story 6 (score and
  milestone offline, review node, section review node, jump-ahead on a second emulator, a report), and add it and the new
  automated gates to quickstart.md.
- [X] T289 [P] Bring the other documents into line: `docs/curriculum/authoring.md` (four stages, plans,
  sentences, templates, recycled items, every new code), research.md A15 and A20 (stages; review node,
  section review node, planned recycling and jump-ahead no longer future specs; full spaced
  repetition still is), `docs/dev/content-repository.md` (spine, plans, spot checks) and
  `docs/languages/adding-a-language.md` (a new language needs a course plan and syllabus).

**Checkpoint**: a generated course has goals, scenarios, guidebooks, review nodes that bring back
any earlier unit from the packs on the device, section review nodes and planned recycling in every
core lesson, keeps and restores completed units' packs, works with speaking off, takes problem reports back to the reviewer, and shows the same score on every device.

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
  toggle. Turning it off purges the outbox (FR-055). The setting is the synced `learningEvents` key
  (the `learningEvents` key of data-model.md `settings.key`, and `learner_settings.key`), written with its value as soon as
  the age band is known and on every change, so the server never has to guess it (T282 relies on
  this). Add a test in
  `frontend/tests/telemetry/events.test.ts`. Built with the design system (see "Design system" above; FR-077, FR-078).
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
  `frontend/src/ui/TargetText.tsx`. SC-009 depends on this. Built with the design system (see "Design system" above; FR-077, FR-078).
- [ ] T144 Run the full screen-reader pass: complete one lesson with VoiceOver on the developer's
  iPhone 15, once in each theme, and fix any issues. The TalkBack pass is part of T158. Record the results in
  `docs/launch/a11y-audit.md` (SC-009, and the quickstart manual checks).
- [ ] T145 [P] **R-10**: get Maestro with Expo dev builds running in GitHub Actions, with airplane
  mode toggled on the Android emulator, and finalise `.github/workflows/e2e.yml`. Write the
  accessibility checks that stay manual into `docs/launch/a11y-manual-checklist.md`.
  *(2026-11-29: on the first CI run, confirm that `setClipboard` plus `pasteText` enters the
  tone-marked answer "ńzà" in `frontend/tests/e2e/_finish-l2.yaml` (l2.e04, strict tone) on the
  Android emulator. Maestro's `inputText` is ASCII-only on Android. If pasting fails, find
  another way to enter it there; `us2-listening.yaml` depends on it to unlock l3.)*
  **Deterministic flows (decided 2026-12-05)**: no flow guesses an order. Each flow starts from a
  fresh install with a seeded test history (fixed item outcomes and completions, written by the
  dev seed for that flow), so review, section review and jump-ahead selection give the same queue
  on every run. In dev and test builds only, each choice option, tile and typed exercise carries a
  test-only marker of its correctness (a testID such as `option-correct`, and the accepted answer
  for typed exercises), so a flow answers without knowing the order; release builds never include
  it. Add a test that a release build contains none of these markers (the release bundle, or the
  release variant's resolved config, has no `option-correct`). Then complete `us6-course.yaml`:
  finishing u1's review node, the section review node sr1 and its milestone card, and a jump-ahead
  pass into a1b on the second emulator.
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
    Yoruba-tagged text (R-18), the R-05a Android recogniser if speaking is enabled, the SC-019
    frame-time and feedback targets, and the T225 design-system checks (both themes, safe areas
    with the status bar and gesture bar, and stacked marks in the bundled fonts);
  - if Android normalisation is faulty, switch to the vendored pure-JS NFC fallback (T155) and
    re-run the check;
  - record the results in `docs/launch/device-checks.md` and research.md R-04 and R-18.
- [ ] T148 [P] **R-15 (LEGAL)**: get a legal check of the age screen, the teen defaults, the
  invitation wording, and country determination from the device region (UK AADC, COPPA, PIPEDA).
  Also review the R-05 speaker consent terms in `evals/speech/README.md` (accepted by the
  maintainer 2026-11-29: written consent before recording, test data only, maintainer-only
  access, at most two years' retention, deletion within 30 days of withdrawal, 18 or over, never
  used for training) and the consent form built from them, under UK GDPR and the laws of each
  speaker's country. Also review problem reports and aggregated error rates (FR-098, FR-099;
  2026-11-30), which put synced progress to a new, aggregated use, and the score, milestone and
  jump-ahead copy for 13–17s. **No one is recorded for R-05 (T119) before this sign-off.** Record the
  sign-off or the required changes in `docs/privacy/legal-review.md`.
- [ ] T149 [P] Write the privacy notice, which states the retention periods, processors, regions
  and zero-retention speech processing, problem reports and aggregated error rates (FR-098, FR-099), in
  `docs/privacy/privacy-notice.md`. Link it from
  `frontend/app/settings/privacy.tsx`. Built with the design system (see "Design system" above; FR-077, FR-078).
- [ ] T150 [P] Write the release checklist in `docs/launch/release-checklist.md`. It covers:
  - every CI gate;
  - `content verify`;
  - the R-15 sign-off;
  - the R-18 fallback;
  - a recorded spot check for every unit, covering its items, sentences and clips (FR-097);
  - the device checks (T146 on iOS; T158 before any Android release);
  - storefront availability limited to the UK, US and Canada (not Nigeria);
  - the Google Play account-deletion URL (T099, deployed by T226).

  It also records R-14 as a gate only for a future Nigeria launch.
- [ ] T226 **Launch prep: accounts and deletion** (deferred from Phase 5, 2026-11-29). Needs a
  domain and the hosted production backend (a London Supabase project), so it is done with them:
  - **Production email (R-03)**: choose a provider whose processing region and terms meet the
    UK/EU rule, verify the sending domain, set it as custom SMTP on the production project, and
    upload the `backend/supabase/templates/` code templates. Record the choice in research.md R-03.
  - **Deletion page (R-17, T099)**: set the `SORO_BACKEND_URL` repository variable to the
    production project; in Settings → Pages choose *GitHub Actions* as the source; set the
    `web-deletion` function's `WEB_DELETION_ORIGIN` secret to the Pages origin; deploy the
    function; check the published page end to end; put its URL in the Play Console.
  - **Support email (FR-043)**: create the support address on the domain and set
    `SORO_SUPPORT_EMAIL` for store builds.
  - Confirm the pinned region on the production project: a function response carries
    `x-sb-edge-region: eu-west-2`.

- [ ] T151 Run a usability study with recruited target learners, both heritage and non-heritage
  speakers. It measures the time from first launch to finishing the first lesson (SC-001: under 7
  minutes), and whether at least 80% of participants describe the experience as modern or polished
  (SC-010). Record the method, participants (no personal data beyond what consent allows) and
  results in `docs/launch/usability.md`.
- [ ] T152 Validate the whole of quickstart.md: run every automated gate, every end-to-end
  scenario from 1 to 13, and the manual checks. Record the results in `docs/launch/quickstart-run.md`.
- [ ] T291 **Maintainer.** Find a second fluent Standard Yoruba speaker for spot checks (FR-097)
  before launch. This is a goal, **not a release gate** (decided 2026-12-04). Record them
  pseudonymously as `rev-yo-02` in `docs/launch/reviewers.md` (no
  personal data in the repository). Until then `rev-yo-01` records spot checks and the records show
  that checker and approver are the same person (T278). Once found, `rev-yo-02` spot-checks the
  launch units; checks already recorded by `rev-yo-01` stay valid.

---

## Dependencies and execution order

### Phase dependencies

- **Phase 1 (Setup and spikes)**: no dependencies. T010 (R-04) and T011 (R-02) run first. The
  backend migrations in Phase 2 and later wait for T011's backend decision.
- **Phase 2 (Foundational)**: depends on Phase 1. It blocks every user story. The engine
  self-check runs T154 → T155 (after T025) → T156 (after T038 and T039). The settings shell
  (T045) is extended by T081, T097, T109 and T141. Backend migrations are numbered in creation
  order: 0001 roles, 0002 AI usage (T051), 0003–0005 (US4), 0006 (US5), 0007 (review), 0008
  (usage events), 0009 (approval policy, T182), 0010 (audio clips, T248). T270, T279 and T282 take the
  next free numbers (from 0011) when built; T270 comes first.
- **Phase 3 (US1, MVP)**: depends on Phase 2 only.
- **Phase 3A (Curriculum structure)**: depends on Phase 3. T194, T198 and T199 land together.
  T206's audio button waits for T107. T208 and T209 sit in Phase 4 because they extend the sync
  work (T067, T071, T073, T074, T080). T137 depends on T198 and T211.
- **Phase 3B (Design system)**: depends on Phase 3 (it restyles the US1 screens). It does not
  depend on Phase 3A. Every later UI task builds on it. T218's `theme` key is synced by T101.
- **Phase 4 (US4)**: depends on Phase 2. It reuses the US1 lesson runner (T061) for offline
  wiring (T082), and can otherwise run in parallel with US1.
- **Phase 5 (US5)**: depends on Phase 2 and on the US4 sync client (T080) for cross-device sync
  (T101). The age screen and identity work (T084–T094) can start in parallel with US4.
- **Phase 6 (US2)**: depends on Phase 2 and the US1 lesson runner.
- **Phase 7 (US3)**: depends on Phase 2 and the US1 lesson runner. T117 depends on T125 (Phase 8).
  T121 depends on T051 and T125. The source adapters (T120–T122) depend on R-05 (T119).
- **Phase 8 (Content pipeline)**: depends on Phase 2. It can run in parallel with Phases 3–7.
  - 8a runs first: T160 → T161 → T162 → T163 → T164; then T165, T166 → T167, T168 → T169,
    T170 → T171, T172 → T173 (after T164 and T171), and T174 → T175 (after T169).
  - T130 depends on T177. T182 depends on T128. T189 depends on T182. T185 depends on T164,
    T167, T173 and T177.
  - CI never holds backend credentials. Backend drift is found by the `policy-drift` job
    (T188, T189), not by CI.
  - **R-19 (T179)** blocks T178, T180 for Yoruba data, T186, and the yoruba-g2p adapter in T243.
  - **8b follow-up** (amended 2026-12-04): **T270 first, alone**. Then T244 → T247 → T233 → T234;
    T252 → (T253, T254) → T255 → T256; (T258, T259) → T297; T255 and T256 also need T261, T262 and T263; T259 needs T262
    and T290; T260 needs T177. T257 and T258 follow T252. T272 later extends T256's proof.
  - **8c.1** (2026-11-30): T261 → T262 → (T263, T264); T263 → T294 (planned recycling, 2026-12-04); T265 → T266 → T267 (spine and rationale
    approved together) → T268 → T269. T266 is blocked by T157's open step (the local clone of the
    private repository), and T269 by T159.
  - **R-12 and drafting** (2026-11-30): T134, the drafting budget and the eval sets of T134 and T135 wait
    for T269. T137 waits for all of them.
  - **8e** (2026-11-30) depends on 8c.1 and the 8b follow-up, not on 8c.2 or 8d: T271 → T272 → T273,
    and T272 → T295 (with T294), and T296 (keep and restore packs) before T276, then the UI and
    server tasks in its Order note. T282 also depends on T141 (Phase 9).
  - **T148** (the legal review of the R-05 consent terms) blocks any recording for T119. T186 also needs T159 (the reviewer is `rev-yo-01`).
  - 8d (text-to-speech): T244 (8b follow-up) → (T245, T246 in parallel) and T247 (8b follow-up) → T248 → (T249, T250); T251 any; T298 after T244 and T247; T299 any
    time after T125. T233 depends on T244 and T247. No live provider call before the maintainer
    approves the cost (T135).
  - T137 (launch content: two short A1 sections) depends on T134, T135, T159, T173, T182, T233 (its
    audio is AI-generated and approved clip by clip; T234 applies if no provider passes R-13), T287
    (the launch has a jump-ahead test), T290, T295 (planned recycling in generation; 2026-12-04) and
    T297 (approved drafted records into the course files; 2026-12-05).
  - The engine work in Phases 3–7 reads profiles through the test helpers that T164 updates. Do
    T164 before starting new engine suites, so that paths change once.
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
Setup ─▶ Foundational ─▶ US1 (MVP) ─▶ Design system (3B) ─▶ Curriculum (3A) ─▶ US4 ─▶ US5 ─▶ US2 ─▶ US3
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

**Phase 3A**: `T193 T195 T197 T200 T201` (tests, written together and failing); then `T205 T210
T211` alongside the implementation.

**US4**: `T067 T068 T069 T070 T071` (merge and HLC tests, download spike, pack manager tests,
pgTAP tests).

**US5**: `T084 T085 T086` (tests), then `T087` and `T094` in parallel with `T090`.

**US3**: `T111 T112 T113 T114` (tests), with `T119` (the R-05 spike) running alongside.

**Phase 8**: `T160 T162 T165 T166 T168 T170` (8a tests, written together and failing); then
`T126 T129 T131 T132` once T125 and T128 are done; then `T176 T183 T184` alongside 8b.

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
   with `source: "none"` in the Yoruba bundle.
4. Run the content pipeline in parallel throughout. Launch content (T137) gates release.
5. Finish with Phase 9 and the Phase 10 launch gates, then release in the UK, US and Canada.

### Research task coverage

R-01 is T012. R-02 is T011. R-03 is T089. R-04 is T010 (iOS backend) and T158 (Android). R-05 is T119. R-06 is T069. R-07 is T091.
R-08 is T105. R-09 is T142. R-10 is T145. R-11 is T039. R-12 is T134. R-13 is T135 (with its
adapters and audio lifecycle in the 8b follow-up and 8d, T244–T251). R-15 is T148.
R-16 is T029. R-17 is T099. R-18 is T143. R-19 (language-independent: the CEFR Companion
Volume) is T210, and (the other two curriculum benchmarks) T265. R-19 (Yoruba) is T179; for each later language it is a
checklist step in `docs/languages/adding-a-language.md` (T167).

**Devices** (2026-11-28): all manual testing uses the developer's iPhone 15 (Expo Go first, then a
development build, which needs a paid Apple Developer Program membership). Android is covered by
CI emulator runs and the pre-release Android check (T158), which must pass before any Android
store release. iOS launches first.

**R-14** (Nigeria) is deliberately not a task in this feature. It gates only a future Nigeria
launch, and is recorded in the release checklist (T150).
