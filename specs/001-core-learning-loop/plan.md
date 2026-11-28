# Implementation Plan: Core Learning Loop (Yoruba for English Speakers)

**Branch**: `001-core-learning-loop` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-core-learning-loop/spec.md`, plus the user's
technical direction (2026-11-28).

## Summary

Soro's first feature is an offline-first mobile learning loop for Yoruba, taught to English
speakers, on iOS and Android phones.

- **Learner app**: built with React Native and Expo. It runs lessons made of reading/writing,
  listening and speaking exercises.
- **Engine**: a pure TypeScript `engine/` validates answers, classifies errors by the dimensions
  a language profile declares (tone and underdot/spelling for Yoruba), runs the lesson and merges
  progress deterministically.
- **Lesson packs**: signed and resumable. Their content is AI-drafted or human-authored, and
  always approved by a native speaker.
- **Backend**: Supabase (provisional) provides anonymous-first identity, email-code, Google and
  Apple accounts, idempotent sync, deletion and a content revision feed.
- **AI layer**: a provider-agnostic `ai/` package serves content drafting, automated pre-review
  checks and speech checking. Runtime calls go only through a backend gateway that enforces the
  AI Safety Gate, cost logging and spending limits.

Uncertain items are recorded as research tasks in [research.md](./research.md) Part B, not
assumed. The largest are:

- speech-checking feasibility (R-05);
- Yoruba text-to-speech quality (R-13);
- the Supabase anonymous-to-email-code link (R-02);
- Nigeria cross-border data transfer (R-14).

## Technical Context

**Language/Version**: TypeScript 5.x (strict) everywhere. Node.js 24 LTS for `tools/`, the tests
and CI. Deno for Supabase Edge Functions. Hermes in the app.

**Primary Dependencies**:

- **App**: the current Expo SDK (R-01), `expo-router`, `expo-sqlite`, `expo-file-system`,
  `expo-secure-store`, `expo-audio`, `expo-image`, `expo-localization`, and an i18n library (R-11).
- **Shared**: zod (`content-schema`), and `@noble/ed25519` or an equivalent pure-JS library for
  verifying pack signatures.
- **Backend**: Supabase (Auth, Postgres with RLS, Storage, Edge Functions, `pg_cron`).
- **Observability**: Sentry with its EU data region, for crash reports (provisional, R-09).
- **AI providers**: chosen per task by evals (R-05, R-12, R-13).

**Storage**:

- **Device**: SQLite for progress, the sync outbox, the event outbox and withdrawn items. The
  file system holds lesson packs. Secure storage holds the identity credential.
- **Server**: Postgres in a UK region (London), with an EU region as the fallback. Supabase
  Storage holds packs.
- **Content**: versioned JSON and media files in `content/`.

**Testing**:

- Vitest and fast-check for `engine/`, `content-schema/`, `ai/` (recorded fixtures only) and
  `tools/`.
- pgTAP and Deno tests for `backend/`.
- `jest-expo` and React Native Testing Library for `frontend/` components.
- Maestro for end-to-end flows (R-10).
- Accessibility lint, RNTL accessibility assertions and a contrast-token check.
- Evals in `evals/`, run on demand.

**Target Platform**:

- iOS **16.4+**. Current Expo SDKs require 16.4 (R-01). This needs a spec amendment from "16+";
  the hardware floor does not change.
- Android 9+ (API 28) phones with 2 GB of RAM.
- The app is smoke-tested on iPad in iPhone compatibility mode.
- There is also a minimal web deletion page.

**Project Type**: a mobile app plus a backend, in a pnpm-workspaces monorepo with a modular
monolith. There are no microservices.

**Performance Goals**:

- Feedback in ≤ 0.5 s, offline (SC-002).
- No visible stutter during exercise transitions on the floor device (SC-019).
- Progress syncs across devices in ≤ 1 min (SC-014).
- First exercise in ≤ 60 s from first launch (SC-012).

**Constraints**:

- Offline-first: every lesson must be completable offline.
- Lesson downloads ≤ 3 MB, and the installed app < 60 MB.
- No AI keys in the app.
- No advertising or tracking SDKs.
- Recordings are never stored.
- No date of birth is stored.
- Learner data stays in the UK or EU.
- The Nigeria launch is gated on R-14.

**Scale/Scope**:

- Launch: one course (`yo-from-en`), at least one unit of about 5–8 lessons with 10–15 exercises
  each, and 14 exercise types.
- About 25 screens.
- 4 launch countries.
- Scale is early-stage: thousands, not millions, of learners. The hosted Supabase tiers are
  enough, and capacity is not a design driver.

## Constitution Check

*GATE: must pass before Phase 0 research, and is re-checked after Phase 1 design. The result is
recorded below for constitution v1.1.0.*

| # | Principle / rule | How the plan complies | Status |
|---|---|---|---|
| I | Language-Agnostic Core | `engine/` has no language literals. Everything is keyed by `languageCode`. Courses are a target taught from a base (`yo-from-en`). Adding a language means adding a profile, content and review. | ✅ PASS |
| II | Data-Driven Language Profiles | The profile declares script, direction, segmentation, `dimensions[].marks`, `toneBearing` (including syllabic nasals), `unmarkedValue`, input equivalences and `reviewBaseline` ([data-model](./data-model.md)). All comparison uses NFC. `zz-synthetic` runs every engine suite. New capabilities are added as generic profile fields (e.g. `segmentation: custom` names a strategy, never a language). | ✅ PASS |
| III | Teach Strictly, Accept Leniently | Strictness is set per exercise and per dimension. `acceptedWithDifferences` always carries `differences` and the correct form ([engine contract](./contracts/engine-api.md)). Pack build rejects text that is not NFC. | ✅ PASS |
| IV | AI Safety Gate (v1.1.0) | All items, AI-drafted or human-authored, go through `in_review → approved` by a native-speaker reviewer for the language. AI checks only flag. Packs contain only approved items and are signed, and the device verifies them offline. Corrections and withdrawals use a revision feed that reaches downloaded lessons (FR-013). Provenance is stored on every item and every AI call. The gateway refuses learner-facing tasks that generate target-language output. Speech checking returns only an outcome, never generated target-language content. | ✅ PASS |
| V | Structural i18n | ICU locale files and lint against hardcoded strings. Interface, base and target language are separate fields. Layout uses logical properties, with an RTL pseudo-locale test. Backend errors return `messageKey`s, never English. | ✅ PASS |
| VI | Offline-First | Packs install atomically and resume. Progress is written after each answer. The sync outbox is idempotent. The merge is deterministic (grow-only sets plus HLC last-writer-wins), and it is documented and property-tested. | ✅ PASS |
| VII | Test-First Core Engine | The TDD scope is profile loading, validation and classification, NFC, the safety gate (pack verification, gateway task policy, `content verify`) and the sync merge. Tests are written first, in Vitest and fast-check, and include `zz-synthetic`. Other code ships with tests. | ✅ PASS (enforced in tasks) |
| VIII | Simplicity (YAGNI) | A modular monolith with no microservices, and a managed backend. The seven packages each serve a specific principle (see Complexity Tracking). There is no CRDT library and no second analytics vendor. Generality in profiles and i18n is exempt (Principles I, II and V). | ✅ PASS with justification |
| IX | Security & Privacy | Keys are never in the app: runtime AI goes through the gateway, and `tools/` secrets live on developer machines or in CI. RLS is on every table. Secure storage holds credentials, and TLS is used everywhere. Minimal permissions: the microphone only when speaking. Recordings are streamed, never stored, and processed with zero retention (a provider requirement). No date of birth is stored. Network input and pack input are validated with zod and signature checks. Secret scanning runs in CI. | ✅ PASS |
| X | Accessibility & UX Consistency | WCAG 2.2 AA tokens, with a contrast check in CI. Touch targets are at least 44 pt. Feedback uses text and icons, not only colour. Target text carries a Yoruba language tag for screen readers. Listening exercises have alternatives. Components come from a shared design system in `frontend/src/ui/`. | ✅ PASS |
| Platform | Data packaged offline; profiles and content versioned separately from code; release tooling blocks items that are not approved | `content/` plus `tools/pack build` and `content verify`, which CI makes blocking. | ✅ PASS |
| Workflow | PR plus CI (tests, lint, type checks, accessibility checks) on every change | GitHub Actions on every PR. Branch protection on `main` is a setup task. | ✅ PASS (setup task) |
| Device floor | Android 9 / 2 GB, iOS 16(.4)+, ≤ 3 MB lessons, < 60 MB app | Expo's Android floor is 7+. iOS needs 16.4+, so the spec should be amended (R-01). Pack size limits are enforced at build. App size is measured in R-01 and checked at release. | ⚠️ PASS with amendment proposed |
| Data protection (Nigeria) | NDPA 2023 and GAID 2025: Nigerian learners' data stored in the UK or EU is a cross-border transfer | Data is minimised: no date of birth, no answer text in events, no stored audio. Data is held in one UK or EU region. Deletion works in the app and on the web. The lawful transfer basis, the DPIA filing and the controller registration are **R-14 (LEGAL)**, and the Nigeria release is blocked until they are done. UK, US and Canada are unaffected. | ⚠️ PASS for design; launch-gated |
| Children's data | UK AADC, COPPA, PIPEDA | Neutral age screen, 13+ (18+ in Nigeria), teen defaults (no marketing, learning events off, neutral invitations). Legal sign-off is R-15. | ⚠️ PASS for design; launch-gated |

**Gate result**: **PASS.** There are no unjustified violations. Three items have conditions: the
iOS 16.4 amendment, R-14 and R-15. None of them blocks design.

**Post-design re-check (after Phase 1)**: **PASS.** The contracts keep `engine/` free of `ai/` and
of the platform. Every state change goes through role-checked backend functions, which spec 002
can reuse. The pack contract makes approval something the device can verify. No new violations
were introduced.

## Project Structure

### Documentation (this feature)

```text
specs/001-core-learning-loop/
├── spec.md
├── plan.md              # this file
├── research.md          # Phase 0: decisions (Part A) + research tasks (Part B)
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1: validation guide
├── contracts/
│   ├── engine-api.md
│   ├── lesson-pack.md
│   ├── backend-api.md
│   ├── ai-interface.md
│   └── tools-cli.md
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks; not created here)
```

### Source code (repository root)

```text
package.json, pnpm-workspace.yaml, tsconfig.base.json, eslint.config.js
.github/workflows/        # ci.yml (every PR), e2e.yml (nightly/dispatch), evals.yml (dispatch)

engine/                   # pure TS, no platform deps
├── src/{profile,normalize,tokenize,validate,classify,speech,session,sync}/
└── tests/{unit,property,synthetic}/

content-schema/           # zod schemas + JSON Schema export, shared types
└── src/{profile,course,exercise,item,pack,policy,events}.ts

ai/                       # provider-agnostic AI layer
├── src/{interfaces,router,budget,provenance,tasks}.ts
├── src/providers/<name>/ # adapters (chosen by evals)
├── prompts/<task>/<version>.md
├── config/routing.json
└── tests/fixtures/

backend/                  # Supabase project
├── supabase/migrations/  # tables, RLS, SQL functions, pg_cron retention
├── supabase/functions/{ai-gateway,merge-anonymous,delete-identity,web-deletion,usage-events-ingest,pack-download-url,support-recover}/
├── deletion-page/        # minimal static web page (Google Play requirement)
└── tests/{pgtap,functions}/

frontend/                 # Expo app
├── app/                  # expo-router screens: age-screen, course, lesson, feedback, settings, account
├── src/{ui,exercises,lesson,packs,sync,identity,speech,i18n,telemetry}/
├── locales/en/*.json
└── tests/{components,e2e(maestro)}/

tools/                    # `pnpm soro …` CLI: draft, check, review, pack, verify, publish, support, eval
evals/                    # eval sets (native-verified) + scripts per language/task

content/
├── profiles/{yo.json,zz-synthetic.json}
├── courses/yo-from-en/
├── policy/regional-age-policy.json
└── drafts/               # pre-approval; never packed
```

**Structure decision**: these are the seven workspace packages from the user's direction plus
`content/` for data. `frontend/` and `backend/` import `engine/` and `content-schema/`. Only
`backend/` and `tools/` import `ai/`, enforced by an ESLint `no-restricted-imports` rule. The
dependency direction is acyclic:
`content-schema ← engine ← {frontend, backend, tools}` and `content-schema ← ai ← {backend, tools}`.

## Phasing (input to `/speckit-tasks`)

1. **Foundation**: the monorepo, CI and branch protection, `content-schema`, `engine/` (TDD),
   the `zz-synthetic` profile and the Yoruba profile.
2. **P1, User Story 1**: reading/writing exercises, the lesson runner and feedback UI, with local
   progress only.
3. **P2, User Stories 4 and 5**: packs, offline use and downloads; Supabase identity and sync;
   accounts; deletion and the web deletion page; the age screen.
4. **P2, User Story 2**: listening, once audio is decided (R-08, R-13).
5. **P3, User Story 3**: speaking, gated on R-05. The fallbacks ship regardless.
6. **Content pipeline**: `tools/` and `ai/`, which run in parallel from phase 2.
7. **Launch gates**: R-14 (Nigeria), R-15, the real-device checks, and the screen-reader pass.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
|---|---|---|
| Seven workspace packages rather than app plus server | `engine/` must be pure for TDD and agnosticism (I, II, VII) and shared by the app, server and tools. `ai/` must be swappable without touching the engine or app. `tools/` and `evals/` hold content-gate tooling (IV) that is not part of the shipped app. | Putting the engine inside `frontend/` would tie it to React Native and stop the server from using the same merge and validation. |
| Signed lesson packs (Ed25519) | The device must verify approval offline (FR-012) and refuse tampered or unapproved content (IV). | An unsigned "status" field would only be trusted, not verified. |
| Hybrid logical clock in the merge | Device clocks drift, so plain wall-clock last-writer-wins can drop the newer in-progress attempt. | A full CRDT library is more machinery than three data shapes need. |
| Gateway task registry (`learnerFacing`/`producesTargetLanguage`) | Lets future learner-facing AI be added without redesign while enforcing Principle IV. | Ad-hoc checks per endpoint would drift. |
