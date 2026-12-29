---
description: "Tasks for 002 Soro Review Console"
---

# Tasks: Soro Review Console

**Input**: Design documents from `specs/002-review-console/`: [plan.md](./plan.md),
[spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/local-api.md](./contracts/local-api.md),
[contracts/tools-cli-additions.md](./contracts/tools-cli-additions.md),
[contracts/console-ui.md](./contracts/console-ui.md), [quickstart.md](./quickstart.md).

**Tests**: Required. The constitution (VII) requires tests for all production code. Tasks marked
**(TDD)** must have their tests written first and seen to fail: these are the security
refusals, authorisation, cost confirmation, Keychain handling and anything that affects approval
or report resolution (AI safety gate). Parity tests (SC-005) cover every bridge operation.

**Task IDs** are local to this feature. A task in feature 001 is written "001 T248".

**Organization**: Phase 1 is the learner-app refactor and is a gate: no console work starts until
every existing test passes after it (decided 2026-12-27). After setup and foundation, there is one
phase per user story, in spec priority order.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: The user story (US1 to US10 in spec.md)

## Shell

In Claude Code's Bash tool, prefix commands with
`export PATH="/opt/homebrew/opt/node@24/bin:/opt/homebrew/bin:$PATH"`. Run the frontend's Jest
suite on its own (`pnpm --filter @soro/frontend test`), not beside Vitest.

---

## Phase 1: Learner-app lesson runner refactor (gate)

**Purpose**: Make the lesson experience runnable without the app's storage, so the console
preview (US8) can use the real thing (research D2). No change in learner-facing behaviour.

**⚠️ GATE**: No task after this phase may start until the phase checkpoint passes.

- [X] T001 Record the baseline: run `pnpm --filter @soro/frontend test`, `pnpm exec vitest run`, `pnpm -s typecheck` and `pnpm -s lint` on `002-review-console` before any change, and note the pass counts in this task's line when marking it done. **Baseline (2026-12-27)**: Jest 66 suites / 694 tests passed; Vitest 124 files / 2086 tests passed; typecheck (workspace, frontend) and lint (eslint, prettier, locales, theme) clean
- [X] T002 Define the lesson runner's ports in frontend/src/lesson/runner/ports.ts: `LessonContentSource` (outline, lesson, exercises, items, tips and clip URIs, today read through `useContentEnv`/packs), `AttemptStore` (`loadAttempt`/`saveAttempt`), `SettingsStore` (`getSetting`/`setSetting`), `ReportSink` (the report outbox), `NetworkPort` and `SpeechPort` (microphone, consent, speech source); types only, no implementation
- [X] T003 Write tests for the runner against in-memory fakes of every port in frontend/tests/lesson/runner.test.tsx: a lesson plays its exercises in order, a missed exercise comes back, a correct typed answer with missing marks is accepted with the teaching note, a skip carries no penalty, completion calls `AttemptStore.saveAttempt` with the same record the screen saves today, and a report goes to `ReportSink` only
- [X] T004 Move the lesson logic out of frontend/app/lesson/[lessonId].tsx into frontend/src/lesson/runner/LessonRunner.tsx, taking every port as a prop or context; the runner imports nothing from `src/db`, `src/packs`, `src/settings/store.ts`, `src/sync` or `src/net` directly
- [X] T005 Implement the app's port adapters in frontend/src/lesson/runner/app-adapters.ts over the existing `useDb`, `useContentEnv`, `loadAttempt`/`saveAttempt`, `getSetting`/`setSetting`, `currentNetwork`, `deviceMicrophone` and the report outbox, and make frontend/app/lesson/[lessonId].tsx a thin route that wires them into `LessonRunner`
- [X] T006 Make `ReportProblemSheet` in frontend/src/lesson/ReportProblem.tsx take a `ReportSink` instead of a `Db`, keeping what it shows and sends unchanged (001 FR-098)
- [X] T007 Add a lint-boundaries rule (extend tools/tests/lint-boundaries.test.ts and eslint.config.js) so files under frontend/src/lesson/runner/, frontend/src/exercises/ and frontend/src/ui/ cannot import `src/db`, `src/packs`, `src/sync`, `src/net`, `src/settings/store.ts` or `expo-sqlite`
- [X] T008 Add explicit subpath `exports` to frontend/package.json for `./exercises`, `./ui`, `./theme`, `./i18n`, `./lesson/runner` (and their types), without changing the app's own entry
- [X] T009 Run the four baseline commands again: every test that passed in the baseline passes, with no test removed or skipped; run the app on the iPhone 15 (Expo Go) and complete one lesson, one report and one review node by hand as a smoke check. **After the refactor (2026-12-27)**: Jest 67 suites / 701 tests (694 + 7 runner tests), Vitest 124 files / 2113 tests (2086 + 27 boundary tests), typecheck and lint clean; none removed or skipped; `expo export -p ios` bundles. **Open**: the iPhone 15 hand check needs the maintainer's device. **First attempt (2026-12-27) failed**: "No lessons yet" in Expo Go. The dev seed skipped packs recorded at the same version even when their recorded absolute paths no longer read (iOS moves an app's data folder when it is updated); it now reinstalls them (tests/packs/dev-seed.test.ts). The pack modules' require cycle (also on main since 001 Phase 3) was not the cause but is removed (release-keys.ts), with tests/lib/import-cycles.test.ts and tests/packs/device-order.test.ts. **Passed (2026-12-27)** on the maintainer's iPhone 15 after that fix; passed again with T302 (relative pack locations, merged from 001-pack-paths): lessons show, a lesson plays to the end, the report flag works and a unit review opens

**Checkpoint (gate)**: All existing learner-app tests pass, plus the new runner tests, with
typecheck and lint clean. Only then start Phase 2.

---

## Phase 2: Setup (console package and tooling)

**Purpose**: The `console/` package and its tooling, empty of features.

- [X] T010 Add `console` to pnpm-workspace.yaml and create console/package.json (`@soro/console`, private) with `expo`, `expo-router`, `react`, `react-dom`, `react-native`, `react-native-web`, `react-intl`, `@supabase/supabase-js`, `@soro/engine`, `@soro/content-schema`, `@soro/frontend` (workspace), matching the frontend's versions; scripts `build` (`expo export -p web`, output `console/dist`), `start`, `test`, `typecheck`, `e2e`
- [X] T011 [P] Create console/app.config.ts (web only, `web.output: "static"`, router root `app/`), console/tsconfig.json (extends tsconfig.base.json) and console/metro.config.js (monorepo watch folders, as frontend/metro.config.js) (console/tsconfig.json extends `expo/tsconfig.base` with the strict flags of tsconfig.base.json, as frontend/ does: the root base is for `tsc -b` declaration builds)
- [X] T012 [P] Create console/jest.config.ts with the `jest-expo/web` preset and React Testing Library, and a smoke test console/tests/smoke.test.tsx that renders the root layout (React Testing Library is `@testing-library/react`: the web preset renders DOM elements, which `@testing-library/react-native` rejects)
- [X] T013 [P] Create console/locales/en.json and console/locales/locales.json, and extend `soro locales lint` (tools/src/commands/locales-lint.ts, tools/tests/locales-lint.test.ts) to lint console/locales as well as frontend/locales (files are console/locales/en/console.json and the generated qps-rtl, the layout `soro locales lint` reads)
- [X] T014 [P] Extend eslint.config.js so console/ gets the same rules as frontend/ (including `soro/no-raw-colors` and the a11y plugin), and extend tools/tests/no-language-literals.test.ts to scan console/ and tools/src/console-server/
- [X] T015 [P] Add Playwright and `@axe-core/playwright` as devDependencies of console/, with console/e2e/playwright.config.ts that builds the console and starts `soro console` on fixtures; the config can be written now but cannot run until the fixture set (T030) exists
- [X] T016 Wire the console into root scripts in package.json (`typecheck`, `test`, `a11y`) and add a console job (unit tests, build, Playwright e2e) to .github/workflows/ci.yml with no backend credentials (the console job builds and runs Playwright; its unit tests run in the checks job through `pnpm test`; the checks job's a11y step runs every package's a11y except the console's, which needs the build and a browser)
- [X] T017 [P] Add the desktop components the console needs to the design system before any code uses them (contracts/console-ui.md "Design system"): data table, split pane, keyboard hint, waveform, review-state chip, dialog with reason field, live-region message, focus ring; update docs/design/README.md, docs/design/tokens.json (only if new tokens are needed) and docs/design/bundle.css, then `pnpm soro theme generate` and `pnpm soro a11y contrast`

**Checkpoint**: `pnpm --filter @soro/console build` produces console/dist; all suites pass.

---

## Phase 3: Foundational (bridge, sign-in, gateways)

**Purpose**: The local bridge with its security rules, the content-schema additions, sign-in and
the two gateways. Every user story depends on this phase.

**⚠️ CRITICAL**: No user story work starts until this phase is complete.

### Content-schema

- [X] T018 [P] (TDD) Add optional `editedFrom` and `problemReport` to the `humanAuthored` provenance in content-schema/src/item.ts, with tests in content-schema/tests/provenance.test.ts covering data-model.md §1 `editedFrom.version` (lower than the item's own version) `problemReport.reportIds` (UUIDv4, at least one) and `problemReport.exerciseId`; old items without them still parse

### Bridge security (TDD, contracts/local-api.md "Local server security")

- [X] T019 Write the refusal tests first in tools/tests/console-server/security.test.ts, each failing only one check and asserting that nothing ran (no command, no backend call, no Keychain read): wrong `Host` → 421 `WRONG_HOST` (API and static file); foreign `Origin` → 403 `WRONG_ORIGIN`; POST without `Origin` → 403; missing `X-Soro-Console-Token` → 401 `CONSOLE_TOKEN`; wrong token → 401; token from a previous server start → 401; and that the server does not accept connections on a non-loopback address
- [X] T020 Implement the per-session console token in tools/src/console-server/console-token.ts: 32 bytes from `crypto.randomBytes`, base64url, held in memory only, compared in constant time (`crypto.timingSafeEqual`), new on every start (data-model.md §3 "Console token")
- [X] T021 Implement tools/src/console-server/server.ts on `node:http`: listen on `127.0.0.1` only; run the checks in contract order (Host, Origin, console token, then auth); serve console/dist with a strict Content-Security-Policy (research D5); return `Outcome`-shaped JSON; until the tests in the security test file pass
- [X] T022 Add a test in tools/tests/console-server/security.test.ts that the console token never appears in any response body or header, in any log line except the single startup line, or in any file the server writes

### Bridge auth and routing (TDD)

- [X] T023 Write tests first in tools/tests/console-server/auth.test.ts with a fake backend: no or invalid bearer → 401 `SIGN_IN`; signed in but not in `content_reviewers` → 403 `NOT_A_REVIEWER`; owner-only operation without `app_metadata.role = admin` → 403 `MAINTAINER_ONLY`; a language outside the reviewer's → 403 `LANGUAGE_NOT_ALLOWED`; a valid reviewer gets data-model.md `Session` (`reviewerId`, `languages`, `isMaintainer` from the admin role); the bearer token itself is not cached (only its SHA-256 for 60 s)
- [X] T024 Implement tools/src/console-server/auth.ts: verify the bearer with `GET /auth/v1/user`, read the caller's `content_reviewers` row with the same token, 60 s cache keyed by token hash, returning data-model.md `Session` with `Session.isMaintainer` from the admin role, and a language-scope helper every list operation uses (FR-002)
- [X] T025 Implement tools/src/console-server/routes.ts: a table of operations, each with a zod body/query schema (`400 VALIDATION` with paths), its gateway (`R`/`O`), and a function that builds `values` and calls one command's `run(values, ctx)` with `ctx.env` a copy carrying `SORO_ADMIN_ACCESS_TOKEN` = the caller's token; responses are the command's `Outcome` unchanged
- [X] T026 [P] Implement tools/src/console-server/media.ts: resolve clip and master paths only inside the configured cache and drafts roots (reject `..` and symlinks out), language-scoped, `404 CLIP_MISSING`, with tests in tools/tests/console-server/media.test.ts; responses never contain a file-system path (data-model.md `Take.clipUrl`, `Take.masterUrl`)
- [X] T027 Implement the `soro console` command in tools/src/commands/console.ts (`--port`, `--courses`, `--drafts`, `--cache`), register it in tools/src/cli.ts, refuse to start without console/dist, and print one line with `http://127.0.0.1:<port>/#console-token=<token>`; test in tools/tests/console-server/command.test.ts
- [X] T028 Implement `GET /session` and `GET /courses` (courses on disk in the caller's languages) in tools/src/console-server/routes.ts with tests in tools/tests/console-server/session.test.ts
- [X] T029 Build the parity harness in tools/tests/console-server/parity.ts: given CLI argv and a bridge request, run both `main([...])` and the bridge against the same recording fake backend and temp course, and assert identical backend requests (method, path, body) and identical `Outcome`; the stories' parity tests use it (SC-005)
- [X] T030 Create the e2e fixture set in tools/tests/fixtures/console/: a dev course on `zz-synthetic` with one unit in each state (drafted, in review, changes requested, approved, voiced with takes and a trimmed word clip, spot-checked, released), problem reports, spine and plan, plus a fake backend server for Playwright (no credentials) (built by tools/tests/fixtures/console/build.ts into a temporary directory outside the repository on each run, because drafts may not live in the public repository; `GET /local/v1/config` added so the console reads the backend's public address and key from the bridge rather than from its build)

### Console foundation

- [X] T031 Implement the console-token hand-over in console/src/gateway/console-token.ts: read `#console-token=` once at start-up, keep it in `sessionStorage`, remove it from the address bar with `history.replaceState`, and show a "Open the link printed by `soro console`" screen when it is missing or refused; tests in console/tests/console-token.test.ts
- [X] T032 Implement sign-in in console/src/auth/ and console/app/sign-in.tsx with supabase-js email code (`signInWithOtp`/`verifyOtp`), session in `sessionStorage`, no anonymous sign-in, the "not a reviewer" state, and the "session expired" state that says whether the last action was recorded (contracts/console-ui.md); tests in console/tests/sign-in.test.tsx
- [X] T033 Define the `ReviewGateway` port and its local adapter in console/src/gateway/review.ts (sends the bearer, the console token and `Origin`, returns typed data-model.md view models), and the `OwnerGateway` port and local adapter in console/src/gateway/owner.ts; review-only modules may import only review.ts (enforced by a lint rule in eslint.config.js and tools/tests/lint-boundaries.test.ts)
- [X] T034 Implement the root layout in console/app/_layout.tsx: theme provider from `@soro/frontend/theme`, i18n with console/locales, the signed-in guard, the navigation shell, the `?` keyboard help overlay and the live region (contracts/console-ui.md)
- [X] T035 Add the hosted-build switch: `SORO_CONSOLE_MODE=hosted` leaves out console/app/owner/ and console/src/gateway/owner.ts; test in console/tests/hosted-build.test.ts that a hosted export contains no owner route or module (FR-005a, FR-005b) (Metro blockList, console/hosted.js; the export itself is built and searched with SORO_TEST_HOSTED_EXPORT=1, as the CI console job does)
- [X] T036 Implement the shared screen states (loading, empty, error with next step, partial result) as components in console/src/ui/states.tsx, with tests (FR-038)

### Decisions (shared by US1 and US2)

- [X] T037 (TDD) Write parity tests in tools/tests/console-server/decisions.test.ts for `POST /decisions` against `soro review decide` (approve and request changes for `--sentence`, `--learning-item`, `--item`, `--except`, both passes), including the per-part result when one part fails, refusal of `requestChanges` without a note, and a stale decision (the item was decided elsewhere first) returning the backend's refusal unchanged
- [X] T038 Implement `POST /decisions` in tools/src/console-server/routes.ts calling `review decide`, and its `ReviewGateway.decide` method in console/src/gateway/review.ts (the body also carries `courseId` and, for a take, `version`; contracts/local-api.md updated)

**Checkpoint**: `soro console` starts, every refusal test passes, a reviewer can sign in and sees
their courses, and decisions match the CLI.

---

## Phase 4: User Story 1 - Review a unit's text quickly (Priority: P1) 🎯 MVP

**Goal**: Pass-1 review of a unit's items and sentences, keyboard-only, with approve, correct and
reject.

**Independent Test**: With a unit's drafts in review, decide every entry using only the keyboard;
the records match `soro review decide` (spec US1).

### Tests for User Story 1

- [X] T039 [P] [US1] (TDD) Tests for `soro review correct` in tools/tests/review-correct.test.ts: submits version v+1 with `humanAuthored`, `author` = caller and data-model.md §1 `editedFrom.version` = v; requests changes on v with "corrected in review"; runs the checks; assigns v+1 to the caller; prints the new `ValidationResult`; refused for an item not in review (use `content correct` for released items) and for a non-admin
- [X] T040 [P] [US1] Parity tests in tools/tests/console-server/text-review.test.ts for `GET …/review?pass=text` against `soro review queue --pass text` (data-model.md `TextReviewEntry`, only the caller's languages) and `POST /corrections` against `soro review correct`
- [X] T041 [P] [US1] Screen tests in console/tests/text-review.test.tsx: each entry shows every part and its check results side by side; `j`/`k`, `a`, `e`, `r`, `Mod+Enter`, `Esc` work and are inactive while typing; reject requires a reason; focus moves to the next undecided entry; a partial failure lists decided and undecided parts; target text is rendered exactly as stored with its `lang` and direction

### Implementation for User Story 1

- [X] T042 [US1] Implement `soro review correct` in tools/src/commands/review.ts (contracts/tools-cli-additions.md) and document it in specs/001-core-learning-loop/contracts/tools-cli.md
- [X] T043 [US1] Implement `GET /courses/:courseId/units/:unitId/review?pass=text` and `POST /corrections` in tools/src/console-server/routes.ts, mapping queue output to data-model.md `TextReviewEntry` (`parts[].role`, `parts[].direction`, `validation.failedChecks`) (each part also carries its language's `writingDirection` and `lang` from the bundle, for FR-019 rendering; `/corrections` also takes `courseId` for language scope; data-model.md and local-api.md updated)
- [X] T044 [US1] Add `listTextReview` and `correct` to console/src/gateway/review.ts (`correct` goes through the owner adapter today and is shown as unavailable to non-maintainers, research D3 gap 4)
- [X] T045 [US1] Implement the keyboard controller in console/src/review/keyboard.ts (contracts/console-ui.md keyboard map; disabled in text fields except `Esc` and `Mod+Enter`)
- [X] T046 [US1] Implement the text review screen in console/app/c/[course]/u/[unit]/text.tsx with components in console/src/review/text/ (entry card with parts and checks, edit form that shows the re-run checks before Approve is enabled, reason dialog), using design-system components only; when a decision is refused because the item was decided elsewhere (another window, the CLI or another reviewer), the screen says so and refreshes the entry to its current state, with a test in console/tests/text-review.test.tsx
- [X] T047 [US1] Add US1 strings to console/locales/en.json and an e2e journey in console/e2e/text-review.spec.ts (keyboard only, axe clean)

**Checkpoint**: US1 works on its own: the MVP.

---

## Phase 5: User Story 2 - Review audio quickly (Priority: P1)

**Goal**: Pass-2 review of clips with playback shortcuts, takes, new-take requests and the cut
view.

**Independent Test**: Decide every clip of a unit using only the keyboard, including choosing
between takes; records match `soro review decide --pass audio` (spec US2).

### Tests for User Story 2

- [X] T048 [US2] (TDD) Resolve research O1 first: a pgTAP test in backend/tests/ that `content_review_decision` approves version 1 of an audio item while versions 2 and 3 are in review; if it fails, add the smallest migration that allows it (next free number in backend/supabase/migrations/) and record the outcome in research.md O1
- [X] T049 [P] [US2] (TDD) Tests for `POST /takes/choose` in tools/tests/console-server/takes.test.ts: approves the chosen version and requests changes on every other take still in review with "another take chosen", one `review decide --item` call per version, matching the CLI calls exactly
- [X] T050 [P] [US2] Parity tests for `GET …/review?pass=audio` against `soro review queue --pass audio` in tools/tests/console-server/audio-review.test.ts (data-model.md `AudioReviewEntry`, `Take.trim` from `provenance.trim`, flags); clips of an item whose text is not fully approved are not offered (FR-020)
- [X] T051 [P] [US2] Screen tests in console/tests/audio-review.test.tsx with a fake audio element: `Space` plays and pauses, `←`/`→` move, `1`–`9` play takes, `p` plays all in order and `Esc` stops, an unplayable clip disables Approve, playback state is shown as text

### Implementation for User Story 2

- [X] T052 [US2] Implement `GET …/review?pass=audio`, `GET /media/clip/:itemId/:version`, `GET /media/master/:itemId/:version` and `POST /takes/choose` in tools/src/console-server/routes.ts
- [X] T053 [US2] Implement the audio player in console/src/audio/player.ts: fetch clips with the console token as blobs, play from `blob:` URLs, preload the next two clips (start within 150 ms), "play all" queue
- [X] T054 [P] [US2] Implement the waveform in console/src/audio/waveform.tsx: decode master and trimmed clip with the Web Audio API, draw both with the pause span and the cut at data-model.md `Take.trim.cutSec`, and a text equivalent (length, pause span, cut in seconds)
- [X] T055 [US2] Implement the audio review screen in console/app/c/[course]/u/[unit]/audio.tsx with components in console/src/review/audio/ (clip row with approved text, voice name and flags, takes switcher, request-new-take dialog); for a language whose text-to-speech provider is `"none"`, audio review is not offered, tested with a no-audio variant of the synthetic language in the console fixtures (T030) (the bridge refuses the list with `NO_TTS_PROVIDER`; the no-audio variant is a temporary copy of the bundles in tools/tests/console-server/audio-review.test.ts; `soro review queue --pass audio` now also lists each clip's takes with voice and trim)
- [X] T056 [US2] Add US2 strings and an e2e journey in console/e2e/audio-review.spec.ts (keyboard only, axe clean)

**Checkpoint**: US1 and US2 both work: daily review can move to the console.

---

## Phase 6: User Story 3 - See where every unit stands (Priority: P2)

**Goal**: Dashboard of per-unit state counts and this month's spend against each cap.

**Independent Test**: Counts match `soro status`; spend matches the cost log (spec US3).

- [X] T057 [P] [US3] (TDD) Tests for `soro status` in tools/tests/status.test.ts on the console fixtures: data-model.md `StateCounts` rules (`inReview` = `auto_checked` + `in_review`; a learning item or sentence counted under its least advanced part; `voiced` only when every clip of its target text is approved), `UnitStatus.spotCheck.coversCurrentScope`, `UnitStatus.ready` agreeing with what `pack build --env prod` accepts; and, for a no-audio variant of the synthetic language (provider `"none"`), no clip counts and readiness that does not wait for clips
- [X] T058 [P] [US3] (TDD) Tests for `soro budget status` in tools/tests/budget.test.ts: caps in force for the month only (including the January 2027 $15 drafting cap and its `from`/`until`), spent from the cost log, data-model.md `BudgetStatus.caps[].spentUsd` to 6 decimal places, `reached` at or over the cap
- [X] T059 [US3] Implement `soro status` in tools/src/commands/status.ts (data-model.md `StateCounts.inReview`, `StateCounts.voiced`, `UnitStatus.ready`, `UnitStatus.spotCheck.coversCurrentScope`) and `soro budget status` in tools/src/commands/budget.ts (data-model.md `BudgetStatus.caps[].spentUsd`), register both in tools/src/cli.ts, and document them in specs/001-core-learning-loop/contracts/tools-cli.md
- [X] T060 [US3] Implement `GET /courses/:courseId/status` (R) and `GET /budget` (O) in tools/src/console-server/routes.ts with parity tests in tools/tests/console-server/status.test.ts
- [X] T061 [US3] Implement the dashboard in console/app/index.tsx with components in console/src/dashboard/ (units table with counts, budget panel for maintainers, links to the right pass) (the budget is read through the local ReviewGateway's optional `budget()`, which calls the owner-only GET /budget and is shown to the maintainer only, as `correct` is: review-only screens may not import owner modules), with screen tests in console/tests/dashboard.test.tsx and an e2e check in console/e2e/dashboard.spec.ts

---

## Phase 7: User Story 4 - Draft and voice a unit with cost shown first (Priority: P2)

**Goal**: Start drafting and synthesis from the console, only after an estimate and a fresh
confirmation; the key is read from the Keychain only for a confirmed job.

**Independent Test**: An estimate spends nothing; a confirmed run produces drafts in the review
list and its spend on the dashboard (spec US4).

### Tests for User Story 4 (TDD)

- [X] T062 [P] [US4] Tests for `soro draft --estimate` in tools/tests/draft.test.ts: runs every pre-call check (`DESIGN_NOT_APPROVED`, recycled items), makes no provider call, needs no key, returns data-model.md `Estimate` fields (`calls`, `estimateUsd` from the guard's per-call estimate, `cap`, `fits`)
- [X] T063 [P] [US4] Tests for `soro content synthesize --estimate`, `--unit` and `--redo-requested` in tools/tests/synthesize.test.ts: cached clips counted in data-model.md `Estimate.cachedFree` at cost 0; `--unit` selects approved texts without a current clip; `--redo-requested` adds clips whose latest version is `changes_requested`, voiced as a new version; no provider call in estimate mode
- [X] T064 [P] [US4] Tests for estimates and jobs in tools/tests/console-server/jobs.test.ts: `POST /jobs` without `confirmed: true` → 409 `CONFIRMATION_REQUIRED`; with an unknown, reused or expired `estimateId`, or inputs changed since → 409 `ESTIMATE_STALE`; over the cap → 409 `OVER_CAP`; a second paid job while one runs → 409 `JOB_RUNNING`; the Keychain is read exactly once per confirmed job and never for an estimate; the key and `AI_LIVE=1` exist only in that job's `ctx.env` and never in any response, log or file; a poll's newer token replaces the job's token; a job is not started when the token expires within 5 minutes
- [X] T065 [P] [US4] UI tests in console/tests/draft.test.tsx: the confirmation dialog shows what will be produced, the estimate, cap and left; there is no "don't ask again"; every run needs a new estimate and confirmation; an estimate that does not fit offers no Start button

### Implementation for User Story 4

- [X] T066 [US4] Implement `--estimate` in tools/src/commands/draft.ts and `--estimate`, `--unit`, `--redo-requested` in tools/src/commands/synthesize.ts, returning data-model.md `Estimate.calls`, `Estimate.estimateUsd`, `Estimate.cachedFree` and `Estimate.fits`; document them in specs/001-core-learning-loop/contracts/tools-cli.md
- [X] T067 [P] [US4] Implement tools/src/console-server/keychain.ts: `execFile('security', ['find-generic-password', '-a', <user>, '-s', 'soro-gemini-api-key', '-w'])` with fixed arguments, no shell, result never logged; a clear `KEY_UNAVAILABLE` outcome when missing (review still works)
- [X] T068 [US4] Implement tools/src/console-server/estimates.ts (10-minute, single-use store keyed by `estimateId` with an input hash; data-model.md §3) and tools/src/console-server/jobs.ts (one paid job at a time; draft or synthesize, then `check`, then `review assign` to the caller; progress; actual cost from the cost log; data-model.md `Job.state` is one of `running`, `succeeded`, `failed`)
- [X] T069 [US4] Implement `POST /estimates`, `POST /jobs` and `GET /jobs/:jobId` (O) in tools/src/console-server/routes.ts
- [X] T070 [US4] Implement the draft screen in console/app/owner/c/[course]/u/[unit]/draft.tsx with components in console/src/owner/draft/ (operation choice, estimate and confirmation dialog, job progress, outcome with failures and actual cost), and the "voice requested takes" action on the audio screen for maintainers; synthesis is not offered for a language whose text-to-speech provider is `"none"` (tested with the no-audio synthetic variant)
- [X] T071 [US4] Add US4 strings and an e2e journey in console/e2e/draft.spec.ts against a fake provider (no key, no live call) (the e2e console reads a Keychain item that does not exist (SORO_KEYCHAIN_SERVICE), so the journey covers estimate, cap, cancel and an explicit start refused with KEY_UNAVAILABLE; the successful run, key in the paid step only, is covered by tools/tests/console-server/jobs.test.ts)

---

## Phase 8: User Story 5 - Record a unit's spot check (Priority: P2)

**Goal**: Show what a check covers and what changed since the last one; record the check.

**Independent Test**: A record from the console equals one from `soro review spot-check record`
(spec US5).

- [X] T072 [P] [US5] (TDD) Tests for `soro review spot-check status` in tools/tests/spot-check.test.ts: data-model.md `SpotCheckStatus.scope`, `.addedSince` (in scope, not covered), `.correctedSince` (covered, with a newer approved version), `.sameAsApprover` worked out from approval records; agreement with what the build's coverage rule accepts
- [X] T073 [US5] Implement `soro review spot-check status` in tools/src/commands/spot-check.ts (using tools/src/lib/spot-check.ts), returning data-model.md `SpotCheckStatus.addedSince`, `SpotCheckStatus.correctedSince` and `SpotCheckStatus.sameAsApprover` (plus the covered content's text, so the screen can show it), and document it in specs/001-core-learning-loop/contracts/tools-cli.md
- [X] T074 [US5] Implement `GET` and `POST /courses/:courseId/units/:unitId/spot-check` in tools/src/console-server/routes.ts, with `--reviewer` taken from the session, never from the request; parity tests in tools/tests/console-server/spot-check.test.ts
- [X] T075 [US5] Implement the spot-check screen in console/app/c/[course]/u/[unit]/spot-check.tsx (covered items, sentences and playable clips; added and corrected since marked; result and note), with tests in console/tests/spot-check.test.tsx and an e2e check in console/e2e/spot-check.spec.ts

---

## Phase 9: User Story 6 - Resolve learners' problem reports (Priority: P2)

**Goal**: Reports grouped by exercise; accept answer with immediate checks and same-screen
approval, correct, withdraw or dismiss.

**Independent Test**: Each resolution has the same effect as the matching commands (spec US6).

### Tests for User Story 6 (TDD)

- [X] T076 [P] [US6] Tests for `soro review reports accept-answer` in tools/tests/review-reports.test.ts: finds the exercise's source and direction; submits the answer NFC-normalised as `humanAuthored` with data-model.md §1 `problemReport.exerciseId` and `problemReport.reportIds`; runs the checks; assigns it to the caller; returns the `ValidationResult`; refused for a non-admin and for an answer over 200 code points after NFC
- [X] T077 [P] [US6] Tests for the change to `soro review decide` in tools/tests/review.test.ts: approving an item whose provenance has `problemReport` resolves exactly those reports (`corrected`, "answer accepted"); requesting changes on it resolves nothing; an item without `problemReport` triggers no resolve call
- [X] T078 [P] [US6] UI tests in console/tests/reports.test.tsx: groups show count, reasons and typed answers and nothing identifying; accept answer pre-fills the typed answer and allows adding marks; check results appear on the same screen; Approve is offered only when no check failed or errored; with a failed check the item is shown as queued and the reports stay open; withdraw and dismiss require a reason or note

### Implementation for User Story 6

- [X] T079 [US6] Implement `soro review reports accept-answer` (writing data-model.md §1 `problemReport.exerciseId` and `problemReport.reportIds`) and the resolve-on-approval step of `review decide` in tools/src/commands/review.ts; document both in specs/001-core-learning-loop/contracts/tools-cli.md
- [X] T080 [US6] Implement `GET /reports`, `POST /reports/resolve`, `POST /reports/accept-answer`, `POST /content/correct` and `POST /content/withdraw` in tools/src/console-server/routes.ts, adding data-model.md `ReportGroup.pendingAnswer`; parity tests in tools/tests/console-server/reports.test.ts
- [X] T081 [US6] Implement the reports screen in console/app/reports.tsx with components in console/src/review/reports/ (group list, accept-answer panel with checks and same-screen Approve, correct, withdraw and dismiss dialogs; owner-only actions through `OwnerGateway`) (the owner actions reach this review-only screen as optional local `ReviewGateway` methods over the owner-only bridge operations, shown to the maintainer only, as `correct` and `budget` do: a review-only route may not import owner modules, research D3), and an e2e journey in console/e2e/reports.spec.ts covering both the passing and the failing accept-answer path

---

## Phase 10: User Story 7 - Approve the course design (Priority: P3)

**Goal**: View and approve spine sections and settings, plan sections and the names list.

**Independent Test**: Approvals and refusals match `soro spine approve` / `soro plan approve`
(spec US7).

- [X] T082 [P] [US7] (TDD) Tests for `soro plan approve --names` in tools/tests/design.test.ts: appends a `DesignApproval` with the current content hash to `personalNames.approvals`; refused when `plan check` fails; `--by` required
- [X] T083 [US7] Implement `plan approve --names` in tools/src/commands/design.ts and document it in specs/001-core-learning-loop/contracts/tools-cli.md
- [X] T084 [US7] Implement `GET /design/spine`, `GET /design/plans/:courseId` and `POST /design/approve` (O) in tools/src/console-server/routes.ts, mapping to data-model.md `DesignView.kind`, `DesignView.approvedAsItStands` and `DesignView.changedSince` (a data-model.md `Diff` against the last approved version, read from the private repository's git history), with `--by` from the session; parity tests in tools/tests/console-server/design.test.ts
- [X] T085 [US7] Implement the design screen in console/app/owner/design.tsx with components in console/src/owner/design/ (spine sections and settings, plan sections, names list, approved or changed-since state, approve with the command's refusal shown), with tests in console/tests/design.test.tsx

---

## Phase 11: User Story 8 - Preview the course as a learner (Priority: P3)

**Goal**: Play a lesson or review node exactly as a learner would, recording nothing.

**Independent Test**: Same exercises, order and verdicts as the app; no progress, events or
reports recorded (spec US8).

- [X] T086 [P] [US8] Tests in tools/tests/console-server/preview.test.ts for `GET …/preview/outline` and `GET …/preview/lessons/:lessonId`: the lesson, exercises and approved items equal what the pack for that lesson carries; language-scoped
- [X] T087 [US8] Implement the preview read operations in tools/src/console-server/routes.ts (lessons assembled by tools/src/lib/preview.ts with pack build's rules, checked against a real dev pack build; pictures and clips through a new token-gated `GET /media/item/:itemId/:version`, the course's own media only)
- [X] T088 [US8] Implement the preview ports in console/src/preview/ports.ts: a `LessonContentSource` over `ReviewGateway`, in-memory `AttemptStore` and `SettingsStore` that start empty, as a new learner with no history, so review nodes use their no-history fallback (FR-031; speaking off; research O2), a `ReportSink` and `NetworkPort` that send nothing
- [X] T089 [US8] Resolve research O2: render every exercise type through `react-native-web` in console/tests/preview-exercises.test.tsx; fix or record any component that does not render, and update research.md O2
- [X] T090 [US8] Implement the preview screens in console/app/c/[course]/preview/ using `LessonRunner` from `@soro/frontend/lesson/runner`, with a test in console/tests/preview.test.tsx that the same answers get the same verdicts as the app's runner tests, and an e2e check in console/e2e/preview.spec.ts that no write request is made during a preview

---

## Phase 12: User Story 9 - Publish ready units (Priority: P3)

**Goal**: Build, see what will be released, and publish after a fresh confirmation.

**Independent Test**: Publishes exactly what `pack build`, `content verify` and `pack publish`
would, and refuses what they refuse (spec US9).

- [X] T091 [P] [US9] (TDD) Tests in tools/tests/console-server/release.test.ts: the build job runs `course generate --check`, `pack build --env prod`, `content verify` in order and stops at the first failure; a unit with an out-of-date spot check is refused with its issues while others build (as implemented: `pack build --env prod` refuses the whole course when any unit's spot check is stale, and the console must refuse what the commands refuse (US9), so the plan lists each refused unit with its issues and nothing can be published); data-model.md `ReleasePlan.packs` and `.refused`; `POST /releases/publish` without `confirmed: true` → 409 `CONFIRMATION_REQUIRED`; with a reused, expired or stale `buildId` → refused; a fresh build and confirmation are needed for every publish
- [X] T092 [US9] Implement `POST /releases/build` and `POST /releases/publish` (O) in tools/src/console-server/routes.ts and the 30-minute single-use build store in tools/src/console-server/jobs.ts, returning data-model.md `ReleasePlan.packs` and `ReleasePlan.refused` (`course generate --check` runs for a designed course only; a hand-made course without plan.json is not generated, as `pack build` treats it; packs are built into a temporary folder outside the repository)
- [X] T093 [US9] Implement the release screen in console/app/owner/c/[course]/release.tsx with components in console/src/owner/release/ (ready units, build, release plan with refused units and reasons, publish confirmation dialog every time), with tests in console/tests/release.test.tsx and an e2e journey in console/e2e/release.spec.ts

---

## Phase 13: User Story 10 - Recheck error-rate outliers (Priority: P3)

**Goal**: Show a month's outlier items to the maintainer and link to their content.

**Blocked (2026-12-27)**: this story calls `soro report error-rates --outliers`, which does not exist
yet: it is open task 001 T283, over the backend function `content_item_error_rates` (open task
001 T282). CLAUDE.md keeps 001's open tasks for their own branch, so T094 to T096 wait for them.

**Independent Test**: Matches `soro report error-rates --outliers` for the month (spec US10).

- [ ] T094 [P] [US10] Parity tests in tools/tests/console-server/outliers.test.ts for `GET /courses/:courseId/error-rates?month=`: ended months only, empty result shown as none available, refused for non-maintainers, nothing cached or written by the bridge
- [ ] T095 [US10] Implement the outliers operation in tools/src/console-server/routes.ts
- [ ] T096 [US10] Implement the outliers screen in console/app/owner/c/[course]/outliers.tsx (month picker of ended months, list with error rate and unit median, open item to correct or withdraw), with tests in console/tests/outliers.test.tsx

---

## Phase 14: Polish & cross-cutting

- [X] T097 [P] Secrets scan test in console/tests/no-secrets.test.ts and tools/tests/console-server/no-secrets.test.ts: the static export and every bridge response recorded across the suite contain no provider-key pattern, no `service_role`, no console token outside the startup line, and no path outside the configured roots (SC-004); plus tools/tests/console-server/no-repo-writes.test.ts: every write operation in contracts/local-api.md, run with the courses, drafts and cache roots outside this repository, leaves `git status --porcelain` in this repository unchanged (FR-006, SC-009)
- [X] T098 [P] Full accessibility pass: every route in console/e2e/a11y.spec.ts with axe (WCAG 2.2 AA) and a keyboard-only walk, in light and dark themes, with a right-to-left variant of the synthetic language's display settings (SC-003, FR-035, FR-037)
- [X] T099 [P] Confirm every bridge operation in contracts/local-api.md has a parity test; add any missing to tools/tests/console-server/ (SC-005)
- [X] T100 [P] Write the maintainer guide docs/dev/review-console.md (start, sign in, the token URL, what is owner-only, what to do when the key is unavailable) and link it from docs/dev/content-repository.md
- [X] T101 [P] Update specs/001-core-learning-loop/contracts/backend-api.md "Content review and administration" to say the console uses these functions through `tools/` (spec 002), and add any migration from the O1 task
- [ ] T102 Time SC-001 and SC-002 on a real unit (console against the CLI for text; total clip time plus 5 s per clip for audio) and record the results in specs/002-review-console/research.md. **Open**: needs the maintainer, timing by hand on a real unit
- [ ] T103 Run every scenario in specs/002-review-console/quickstart.md and record the outcome; mark the spec's success criteria met or not in specs/002-review-console/checklists/requirements.md notes. **Partly done (2026-12-27)**: fixture and automated outcomes recorded there; the by-hand steps on a real unit remain
- [X] T104 Final self-review against the constitution's pre-merge checklist, then open the pull request from `002-review-console` to `main`. Self-review done 2026-12-27; PR #2 stays a draft until T009, T102, T103's by-hand steps and Phase 13 are done
- [X] T105 [US3] [US4] Plan units and owner links (FR-010, FR-012; added 2026-12-27 after the
  first real use): with a plan, `soro status` lists the plan's units in plan order, marking one not
  yet generated `generated: false` with its section approved only as it stands (as `soro draft`
  checks), so a new course's units show on the dashboard before `soro course generate`. The
  maintainer gets links to the owner screens (none existed): Design approvals in the navigation,
  Release beside each course, Draft on each unit row; never for reviewers or in a hosted build
  (`ReviewGateway.ownerScreens`). Tests first in tools/tests/status-plan.test.ts,
  console/tests/dashboard.test.tsx and console/tests/navigation.test.tsx
- [X] T106 [US1] [US2] [US3] Console redesign (approved 2026-12-27; docs/design/console/ mockups,
  committed with it): a sidebar with the review screens' counts and targets from the real status
  (owner items for the maintainer only), a dashboard with the course's progress, a "Next up" card
  computed from status (console/src/dashboard/progress.ts), spend meters and units by section with
  the six-step tracker and one action each (other screens in each unit's menu), and the text and
  audio review screens laid out as the mockups, with `c` and `n` beside `e` and `r`. Design-system
  tokens only; behaviour, the bridge and CLI parity unchanged. Tests: console/tests/progress.test.ts,
  dashboard and navigation tests rewritten; Playwright screenshots at 1440 and 420 px, light and
  dark (console/e2e/screens.spec.ts, baselines for macOS and Linux); axe light, dark and RTL pass
  **Follow-up (2026-12-27)**: `soro status` gives each unit its section's CEFR level
  (`sectionLevel`; data-model.md), shown beside each section header; the spine and plan name no
  sections, so headers stay "Section n". Automatic checks are named in plain words from
  `console.text.checkLabel.<checkId>`, with the raw ID for a check that has no label
  (tools/tests/status-plan.test.ts, console/tests/text-review.test.tsx)

- [X] T107 [US1] [US2] [US3] [US4] [US5] [US9] Guided workflow (2026-12-27, after an approved unit
  was drafted again by mistake and finished queues sat silent): every screen shows where the unit
  is and what's next (contracts/console-ui.md "Guided workflow"). The draft page becomes the unit's
  ordered steps (words and phrases, sentences, voice, redo takes) with states in words, the next
  step pre-selected with its estimate and Start under it, and finished steps only behind "Draft
  again" with a warning and confirmation; the bridge refuses drafting an approved step again
  without `replaceApproved: true` (`409 APPROVED_DRAFT`; `draft --estimate` reports
  `approvedDraft`). A completion card (what was finished, a primary next-step button, a link back
  to the dashboard) on text and audio review, the draft page, spot check and release. Next up and
  unit rows name the real next step; draft links carry `?step=`. **Cause of the mistaken draft**:
  "Draft sentences" opened the draft page with nothing selected (it read only `?run=redo`) and
  "Draft the unit's learning items" first, and nothing guarded an approved step. Drafting
  sentences and voicing read approved records from the course files, so the draft page first runs
  `soro content pull` through the new owner-only `POST /content/pull`. `content pull` no longer
  writes a superseded run's content items (run 20261227211030-452fba replaced 382d0a, both
  approved: only 452fba's reach the course) and starts from an empty items.json. Tests:
  console/tests/steps.test.ts, draft.test.tsx (rewritten), workflow.test.tsx (one synthetic unit
  from draft to release through each next-step button), text/audio/spot-check/release/dashboard
  tests; tools/tests/content-pull.test.ts, draft-records.test.ts, console-server/jobs.test.ts,
  status.test.ts (pull parity), no-repo-writes.test.ts; Playwright console/e2e/workflow.spec.ts
  and screenshots of the draft steps and a completion card (macOS and Linux)

- [X] T108 Linux screenshot baselines from CI, not Docker (2026-12-27): the manual "Update Linux
  screenshots" workflow (.github/workflows/linux-screenshots.yml; also runs when its own file
  changes, until it is on main) runs the screenshot tests as CI's console job does, commits changed
  `*-linux.png` to the branch and uploads them; docs/dev/review-console.md "Screenshots". The e2e
  setup stops the fake backend and `soro console` as whole process groups and fails the run if any
  process is left (console/e2e/processes.ts; console/tests/e2e-processes.test.ts)
- [X] T109 Personal names are the characters only (decided 2026-12-27): the target profile's
  `properNames` (Yoruba 1.2.0: Tola/Tọ́lá, Kemi/Kẹ́mi, Bisi/Bísí, each with its voice) are the only
  names; `plan check` and `plan approve --names` refuse any other (`NAME_NOT_A_CHARACTER`), and so
  does `soro draft`. Names are shown plain and spoken marked: synthesis gives text-to-speech the
  marked form and records it as `speechInput.text`; a self-introduction (`selfIntroductions` in
  tts.json) is voiced by that character. Typed answers accept either form (engine). The `lexicon`
  and `sentence-words` checks exempt them. `draft.sentence` 5 (locked) offers them plain and puts a
  marked name back in its plain form. Voice characters renamed Kemi and Bisi in tts.json and docs.
  docs/curriculum/authoring.md "Proper names", content/languages/yo/README.md. The yo-from-en names
  list (soro-content) is edited to Tola, Kemi, Bisi and needs the maintainer's re-approval
- [X] T110 Replacing a unit's sentence draft (2026-12-28, after a paid run ended "decided elsewhere
  first"): runs share word and name tiles, whose IDs come from their text, and the backend refuses a
  submission with an item version it has, so a second sentence run was refused whole; and sentence IDs
  name their run, so an old sentence run was never superseded. A run now submits only what the backend
  lacks (tools/src/lib/submit-draft.ts), a newer sentence run supersedes the unit's older ones once
  submitted, and approved shared tiles are not assigned again. `soro draft submit` recovers a saved
  run without a provider call; the console says `RUN_NOT_SUBMITTED`. The fake backends refuse
  duplicates as the real one does. Tests: tools/tests/console-server/replace-draft.test.ts,
  draft-records.test.ts
- [X] T111 Redrafting approved work by mistake (2026-12-28, the second time): the warning showed, but
  both text steps offered the same "Draft again" link, the warning was a mild box in the page and
  Start said nothing of approved work. Each link now names its step; a dialog over the page says what
  is replaced, keeping it is the main button, and approved work needs a tick; the estimate and Start
  repeat it; confirming a draft in review does not cover approved work. A run marked superseded no
  longer supersedes others, so an approved run restored over a mistaken redraft stays current
  (console/tests/draft.test.tsx, tools/tests/draft-records.test.ts)
- [X] T112 Enough sentences per unit, for any language (2026-12-28): five for four lessons was far too
  few. The plan has sentence rules with shared defaults (about 24 a unit, each item in 3, people,
  times of day, two-line exchanges); the language's part is the profile's `conversation` data.
  `draft.sentence` version 6 adds to the unit's sentences in batches, skipping near-duplicates and
  mixed registers; `--replace` is explicit. `course generate --check` reports coverage and flags a
  thin unit; the console offers "add more" apart from replacing. A word heard only inside a longer
  form no longer fails `ITEM_WITHOUT_SENTENCE` (tools/tests/draft-add.test.ts,
  engine/tests/unit/sentence-coverage.test.ts, engine/tests/synthetic/sentence-coverage.test.ts,
  console/tests/draft.test.tsx)
- [X] T113 Replies depend on who is speaking (2026-12-28): the profile's `replyRegisters` says which
  register answers which, and `byName: false` who is never called by name; `draft.sentence` version 7
  and `respectProblem` follow them (engine/tests/unit/sentence-coverage.test.ts)
- [X] T115 Elders may greet first, and two console failures (2026-12-28). Yoruba's `replyRegisters` also
  lists familiar, answered respectful. A console left open while Soro was updated refused the updated
  profile, so it said Yoruba had no voice and that "the action wasn't recorded": whether a language has
  audio now comes from tts.json's voices alone (`languageHasVoices`, also in `soro status`);
  `BUNDLE_INVALID` names the file and the problem; the bridge answers `CONSOLE_OUTDATED` when its code
  changed since it started; and the console shows a step's own reason
  (tools/tests/console-server/language-files.test.ts, console/tests/states.test.tsx)
- [X] T116 Paid runs that ended with nothing to review (2026-12-28). Drafting: a call for ten sentences
  spent its whole output limit, was asked three times ($0.81) and every answer was thrown away. Now
  five a call at medium thinking, a cut-off answer is never asked for again, its complete sentences
  are kept, and every paid answer is written to `~/.soro/ai-answers/`. Voicing: the job read the
  voicing run's `reused` count as a list and crashed before assigning its clips; `--unit` also skips
  clips the backend has, a cached clip that can't be trimmed gets a new take, and clips made before a
  failure are kept. The Draft page shows a run that ended while it was closed, tries a failed poll
  again, and puts saved runs in review free (`draft pending`, `saved-runs`). December 2026's drafting
  cap is $8 (tools/tests/console-server/voice-run.test.ts, tools/tests/draft-add.test.ts,
  ai/tests/tasks.test.ts, console/tests/draft.test.tsx)
- [ ] T114 Later: voice each line of a two-line exchange in the voice of the character who says it.
  Today one voice speaks both lines. Needs the speaker of each line recorded when it is drafted, a
  voice for elders, and one clip made from two takes (or a two-speaker request)
---

- [X] T117 [US2] Audio review flagged every clip "schema", and Approve could stop working
  (2026-12-29). The backend had no place for a clip's file fingerprint and size, and submissions did
  not send them, so `soro check` failed every clip's `schema` check: `0015_media_records.sql` adds
  `sha256` and `bytes`, submissions send them, `soro draft submit` fills them in for clips sent
  before (from the run's record, when the file still matches), and `soro check --recheck` checks
  items in review again. A word that is also a sentence's tile was listed twice, its second approval
  was refused, and the refresh left the screen on a decided clip with Approve disabled and no
  reason: a clip is now listed once, a refused decision says the clip was already decided and keeps
  the screen's place, and a decided clip says so. Failed checks are said in plain words. Tests:
  `media-records.test.sql`, `check.test.ts`, `voice-run.test.ts`, `audio-review.test.ts(x)`.

### Hardening pass (2026-12-29): towards checks that can approve content

- [X] T118 Integrity and quality checks told apart everywhere (FR-039, FR-040; research D20):
  `checkKindOf`, `0016_system_faults.sql`, `soro check`, `soro faults`, the review queue, the
  console and the agreement report. Tests: `check-kinds.test.ts`, `faults.test.ts`,
  `system-faults.test.sql`
- [X] T119 The 12 audio decisions distorted by the `schema` fault are annotated, and the report says
  what it leaves out and why (FR-040; `soro faults annotate`)
- [X] T120 Records upgrade themselves (FR-041): `record-migrations.ts`, `soro content migrate`,
  docs/dev/record-formats.md, with a fixture of every old format
- [X] T121 Approved clips and redrafts reach the course, and the private repository is saved after
  each approval or run (FR-043): `content pull`, `content save`, `console-server/saver.ts`
- [X] T122 From approved audio to a release (FR-010a): goal and scenario (`soro unit texts`),
  templates (`soro templates`), lessons from the console
- [X] T123 `soro doctor` and the dashboard's system check (FR-042)
- [X] T124 The unit page and "you are here" (FR-010a); one summary of checks, IDs behind Details and
  accepted answers as chips in text review (FR-015a)
- [X] T125 The language check in Shadow Mode (FR-044; research D18): `soro check language`, prompt
  `check.toneDiacritics/2`, its own $2 cap. Prepared; no call made
- [ ] T126 (first run 2026-12-29: 31 texts of Unit 1, 4 calls, $0.0203) Run the language check on Unit 1 (paid; the maintainer decides), then again after each
  review round, and read its row in the agreement report. Only with enough decisions at the policy's
  bar is it proposed as a validator
- [ ] T127 Research: an AI listening check for audio (research D19). No call before an estimate and
  the maintainer's agreement
- [X] T128 The unit journey in CI (FR-045): `console/e2e/journey/`, on the real migrations and
  policies
- [X] T129 CLAUDE.md: the unit journey and `soro doctor` on a copy of real data before any pipeline
  or console change is handed back
- [X] T130 A test build of one finished unit for the maintainer's iPhone, in Expo Go (FR-046;
  research D21): `soro pack test`, `start:unit`, the `only` seed, and the journey's plan with units
  not started
- [X] T132 Clear Unit 1 (yo-from-en u01) to start again, on the local stack and in soro-content only
  (maintainer's decision, 2026-12-29). Its 171 text decisions are kept in
  `content_decision_archive` (backend 0017) and still count towards agreement; the 12 audio
  decisions a system fault distorted are not. The language check of T126 ran on the cleared texts:
  it runs again on the new drafts, after its cost is confirmed. The 9 exercise templates are
  approved by rev-yo-01.
- [ ] T131 The maintainer plays Unit 1 on the iPhone 15 with `start:unit u01`
  (docs/dev/test-on-iphone.md), once its lessons are made

---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 (refactor)**: no dependencies; **gates everything after it**.
- **Phase 2 (setup)**: after Phase 1's checkpoint.
- **Phase 3 (foundational)**: after Phase 2; blocks every user story.
- **US1 (P1)** and **US2 (P1)**: after Phase 3. US2 uses the keyboard controller from US1
  (`console/src/review/keyboard.ts`); otherwise independent.
- **US3–US6 (P2)**: after Phase 3. US4's "voice requested takes" action extends the US2 screen.
  US6's accept-answer approval uses `POST /decisions` (Phase 3).
- **US7, US9, US10 (P3)**: after Phase 3; independent.
- **US8 (P3)**: after Phase 3; uses the runner from Phase 1.
- **Phase 14**: after the stories it covers.

### Within each story

Tests marked (TDD) first and seen to fail, then commands, then bridge operations, then gateway
methods, then screens, then e2e.

### Parallel opportunities

- Phase 2: the console config, Jest, locales, ESLint, Playwright and design-system tasks are [P].
- Phase 3: the content-schema and media tasks run beside the security work.
- Once Phase 3 is done, US3, US5, US7, US9 and US10 touch separate commands and screens and can run
  in parallel with US1/US2; they all add to tools/src/console-server/routes.ts, so merge those
  edits one at a time.

### Parallel example: User Story 1

```text
Together: "Tests for soro review correct" (tools/tests/review-correct.test.ts),
          "Parity tests for text review" (tools/tests/console-server/text-review.test.ts),
          "Screen tests for text review" (console/tests/text-review.test.tsx)
```

### Parallel example: User Story 4

```text
Together: "Tests for draft --estimate", "Tests for synthesize --estimate/--unit/--redo-requested",
          "Tests for estimates and jobs", "UI tests for the confirmation dialog";
then:     "keychain.ts" beside the draft/synthesize flags
```

## Implementation Strategy

### MVP (US1)

1. Phase 1, and pass its gate.
2. Phases 2 and 3.
3. US1. **Stop and validate**: review a real unit's text in the console (quickstart scenario 3).

### Incremental delivery

1. US2: audio review. With US1, daily review leaves the terminal.
2. US3 dashboard, then US4 drafting, US5 spot checks, US6 reports.
3. US7 design, US8 preview, US9 publish, US10 outliers.
4. Polish and the pull request.

Commit after each task or small group on `002-review-console`; mark tasks `[X]` as they are
done (CLAUDE.md).
