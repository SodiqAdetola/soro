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
- **Lesson packs**: signed and resumable. Their content is AI-drafted or human-authored, and is
  always approved under the approval policy in force for its language and content type
  (constitution v2.0.0). The launch policy is `shadow`: a native speaker approves every item while
  automated validation scores and agreement are recorded.
- **Language bundles**: everything language-specific (profile, validators, licence-audited
  resources, speech source, AI routing overrides, approval policy and change log) lives in
  `content/languages/<code>/`. Adding a language is a data, licence and review exercise, and
  needs no code changes (research A17).
- **Curriculum structure** (amended 2026-11-29): courses are Course → Section (a CEFR level) →
  Unit (one can-do goal) → Lesson → Exercise, with learning items, prerequisites and Tips, all as
  content data. A pure `checkCurriculum` function in `content-schema` makes the pack builder
  reject any lesson that tests an item before teaching it. Every answer records per-item
  outcomes, synced as an append-only history for future review and placement features
  (research A20).
- **Curriculum design and production** (amended 2026-11-30): content is made in four stages, with
  more AI at each. (1) The maintainer designs a language-neutral spine, benchmarked against the CEFR
  and two other frameworks for reference only, and a course plan per language that follows it. (2)
  AI drafts each unit's items and sentences; validators check them; the maintainer reviews them under
  `shadow`. (3) The engine generates exercises deterministically from approved items and sentences
  with approved templates, at build time. (4) The lesson re-queue, a review node per unit and a
  section review node per section target weak items, on the device and with no AI (FR-085 to
  FR-096, FR-103). A recorded spot check, problem
  reports and aggregated error rates close the quality loop (FR-097 to FR-099). A Soro Score,
  milestone cards and jump-ahead tests are defined on the spine (FR-100 to FR-102).
- **Revisiting earlier material** (amended 2026-12-04): the course plan lists each unit's recycled
  items from earlier units, drafting uses them in the unit's sentences, and generation places them
  so at least 30% of each core lesson's exercises practise earlier items (`checkCurriculum`: a
  warning per lesson, an error per unit). The unit review node takes about 70% from its own pool
  and 30% from earlier units; a section review node ends each section and does the same. The earlier
  part is chosen on the device from earlier units' packs already installed, from any earlier unit,
  falling back to the node's own pool, so pack size is unaffected and no review waits for a
  download. The app keeps completed units' packs and restores missing ones in the background
  (FR-039, FR-105). Both rank items weakest first
  and, among equals, least recently practised, from the per-item outcomes already recorded,
  deterministically and offline. Full spaced repetition stays a future spec (FR-095, FR-103,
  FR-104).
- **Design system** (amended 2026-11-29, constitution v2.1.0): `docs/design/tokens.json` is the
  source of truth. A typed theme module with semantic tokens only is generated from it, provided
  through a `ThemeProvider` and read with `useTheme()`. Light and dark themes follow the device
  by default, with a System, Light or Dark learner setting. Fonts (Noto Serif Display, Instrument
  Sans, Noto Sans; all OFL) are bundled, every screen respects the safe area, and a lint rule
  bans raw colour values in UI code (research A21).
- **Backend**: Supabase (provisional) provides anonymous-first identity, email-code, Google and
  Apple accounts, idempotent sync, deletion and a content revision feed.
- **AI layer**: a provider-agnostic `ai/` package serves content drafting, the AI tone and
  diacritic check and speech checking. Validators (yotext, a diacritic-restoration cross-check,
  corpus attestation, and others once R-19 clears them) sit behind a language-agnostic
  `Validator` interface in `tools/`, with Python tools run through a subprocess adapter
  (research A19). Runtime calls go only through a backend gateway that enforces the
  AI Safety Gate, cost logging and spending limits.

Uncertain items are recorded as research tasks in [research.md](./research.md) Part B, not
assumed. The largest are:

- speech-checking feasibility (R-05). Platform recognisers are tried first, then AI speech
  models, then verification mode. Speaking ships only if a source passes, and the source is
  chosen per language in configuration;
- Yoruba text-to-speech provider choice (R-13; AI-generated audio only, no native-speaker
  recordings, decided 2026-11-29). The informal pass favours Google Gemini-TTS, with ElevenLabs
  Eleven v3 as the fallback; a formal blind check is pending (T135). Google is approved for real
  use within a $5 a month cap (fails closed; decided 2026-11-30); ElevenLabs is not subscribed.
  Since 2026-12-05 Yoruba uses three designed voices (Tola, Kẹ́mi, Bísí) on the Gemini API
  (`gemini-3.8-flash-tts`), one per item, assigned from the item's ID (FR-106; T298);
- the Supabase anonymous-to-email-code link (R-02);
- VoiceOver and TalkBack behaviour for Yoruba text (R-18);
- the licence audit of every external Yoruba resource (R-19), which blocks every validator and
  corpus integration for Yoruba.

A Nigeria launch is out of scope for this feature. It is a future decision gated on R-14
(cross-border data transfer).

## Technical Context

**Language/Version**: TypeScript 6.0.x (strict) everywhere, matching Expo SDK 58 (amended
2026-11-28; was 5.x). Node.js 24 LTS for `tools/`, the tests
and CI. Deno for Supabase Edge Functions. Hermes in the app.

**Primary Dependencies**:

- **App**: the current Expo SDK (R-01), `expo-router`, `expo-sqlite`, `expo-file-system`,
  `expo-secure-store`, `expo-audio`, `expo-image`, `expo-localization`, and an i18n library (R-11).
  For the design system (research A21): `react-native-safe-area-context`, `expo-font` with the
  `@expo-google-fonts/noto-serif-display`, `@expo-google-fonts/instrument-sans` and
  `@expo-google-fonts/noto-sans` font packages, `expo-splash-screen`, and `lucide-react-native`
  with `react-native-svg` for icons. All are free and open source.
- **App development builds**: use Expo Go where it works. Native features the spec needs (for
  example platform speech recognition, Google and Apple sign-in, and crash reporting) use an Expo
  development build (`expo-dev-client`). Features are never restricted to what Expo Go supports
  (research A4).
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
- Accessibility lint, RNTL accessibility assertions, and a contrast check of the design
  system's semantic pairs in every theme (SC-026).
- Design-system conformance: `soro theme generate --check` and the `soro/no-raw-colors` lint
  rule in `pnpm lint`; screen tests at iPhone 15 safe-area metrics, in both themes (SC-027,
  SC-028).
- Evals in `evals/`, run on demand.

**Target Platform**:

- Whatever the Expo SDK in use supports (spec FR-057). For SDK 58 that is iOS **16.4+** and
  Android **7+** (R-01). There is no separate hardware floor.
- **Launch order**: iOS first. Android follows after the pre-release Android check (T158).
- **Test devices**: all manual testing uses the developer's iPhone 15, in Expo Go first and later
  in a development build. An iOS development build needs a paid Apple Developer Program
  membership (**a cost**). Android runs on an emulator in CI. Before any Android store release, a
  local emulator and a short check on a borrowed real Android device are required (T158).
- The app is smoke-tested on iPad in iPhone compatibility mode.
- There is also a minimal web deletion page.

**Project Type**: a mobile app plus a backend, in a pnpm-workspaces monorepo with a modular
monolith. There are no microservices.

**Performance Goals**:

- Feedback in ≤ 0.5 s, offline (SC-002).
- 95% of exercise-transition frames under 32 ms on the developer's iPhone 15 (SC-019).
- Progress syncs across devices in ≤ 1 min (SC-014).
- First exercise in ≤ 60 s from first launch (SC-012).

**Constraints**:

- Offline-first: every lesson must be completable offline.
- Lesson downloads ≤ 3 MB (FR-058).
- No AI keys in the app.
- No advertising or tracking SDKs.
- Recordings are never stored.
- No date of birth is stored.
- Learner data stays in the UK or EU.
- Launch markets: the UK, US and Canada only. Not offered in Nigerian storefronts.

**Scale/Scope**:

- Launch: one course (`yo-from-en`) with its **first two sections, both short and both A1**, of
  about 4–6 units each (decided 2026-11-30; was one section). Each unit has about 4–6 core lessons
  of 10–15 exercises plus a review node, and each section ends with a section review node (20
  exercises), so the launch includes two section review nodes and one jump-ahead test, at the start of
  section 2 (20 questions, 85% to pass, at least 10 answered). 14 exercise types, of which the
  generation templates use six.
- About 25 screens.
- 3 launch countries (UK, US and Canada).
- Scale is early-stage: thousands, not millions, of learners. The hosted Supabase tiers are
  enough, and capacity is not a design driver.

## Constitution Check

*GATE: must pass before Phase 0 research, and is re-checked after Phase 1 design. The result is
recorded below for constitution **v2.1.0** (re-run 2026-11-29 after the Principle X amendment and
the design-system requirements, FR-075 to FR-078). Re-run 2026-11-30 for the curriculum design and
production requirements, FR-085 to FR-102 (see the re-check below the table). Earlier runs: v2.0.0 on 2026-11-28 after the
Principle IV amendment, and on 2026-11-29 after adding the curriculum structure (FR-069 to
FR-074); v1.1.0 before that.*

| # | Principle / rule | How the plan complies | Status |
|---|---|---|---|
| I | Language-Agnostic Core | `engine/` has no language literals, and the lint extends to every package (T165). Everything is keyed by `languageCode` and loaded from the language bundle (research A17). Courses are a target taught from a base (`yo-from-en`). Adding a language means `soro language add`, then data, licence audit and review, with no code changes (SC-023). Validators are adapters registered by name, not by language. **Curriculum** (2026-11-29): sections, CEFR levels, units, learning items, prerequisites and Tips are course data. `checkCurriculum` and `attributeItemOutcomes` take no language code; the exercise-demand mapping is over exercise types only; the language-literal lint (T165) covers `content-schema/src/curriculum.ts`; both run against `zz-synthetic`. | ✅ PASS |
| II | Data-Driven Language Profiles | The profile lives in the bundle (`content/languages/<code>/profile.json`) and declares script, direction, segmentation, `dimensions[].marks`, `toneBearing` (including syllabic nasals), `unmarkedValue`, input equivalences and `reviewBaseline` ([data-model](./data-model.md)). All comparison uses NFC. `zz-synthetic` runs every engine suite. New capabilities are added as generic profile fields (e.g. `segmentation: custom` names a strategy, never a language). Per-item attribution matches forms with the profile's tokenizer, never spaces. | ✅ PASS |
| III | Teach Strictly, Accept Leniently | Strictness is set per exercise and per dimension. `acceptedWithDifferences` always carries `differences` and the correct form ([engine contract](./contracts/engine-api.md)). Pack build rejects text that is not NFC. | ✅ PASS |
| IV | AI Safety Gate (v2.0.0) | **Policy in force**: every item, AI-drafted or human-authored, is approved under the versioned approval policy for its language and content type (`human`, `shadow` or `auto_with_audit`; there is no unaudited automatic mode). The policy lives in the bundle, with an append-only change log. **Launch**: `shadow` for every language and content type (`yo`, `en`), and `soro language add` scaffolds `shadow`. **Approval record**: each approval records the approver (reviewer ID, or policy ID and version), the policy version in force, and the evidence (validation score with per-check results) (data-model.md ApprovalRecord). **Moving to `auto_with_audit`**: `soro policy set` and `policy_publish` refuse it without recorded Shadow Mode evidence meeting the policy's bar (agreement, sample size, false-approve rate), and log it with date and rationale. **Reversion**: audited disagreement below the bar reverts the effective policy to `shadow` in the same transaction, and logs it (research A18). **Approved items** stay approved across policy changes. **Packs and device**: pack build and `content verify` accept only items whose approval is valid under the policy in force at the time of approval, and never branch on approver type. Packs are signed, and the device verifies them offline. **Free-form AI target-language content**: it never reaches a learner without passing the policy. The gateway refuses learner-facing target-language tasks (below). Corrections and withdrawals use a revision feed that reaches downloaded lessons (FR-013). Provenance is stored on every item and every AI call. The gateway refuses learner-facing tasks that generate target-language output. Speech checking returns only per-word recognised or not-recognised results and an outcome. It never returns generated target-language content, and the text shown is always the approved expected phrase. **Curriculum** (2026-11-29): can-do statements, learning-item meanings and every Tip block are content items approved under the policy in force, listed in the signed manifest, and subject to correction and withdrawal. Learning items and Tips hold only references, so no unapproved text can enter through them. | ✅ PASS |
| V | Structural i18n | ICU locale files and lint against hardcoded strings. Interface, base and target language are separate fields. Layout uses logical properties, with an RTL pseudo-locale test. Backend errors return `messageKey`s, never English. | ✅ PASS |
| VI | Offline-First | Packs install atomically and resume. Progress is written after each answer. The sync outbox is idempotent. The merge is deterministic (grow-only sets plus HLC last-writer-wins), and it is documented and property-tested. | ✅ PASS |
| VII | Test-First Core Engine | The TDD scope is profile loading (including bundle loading), validation and classification, NFC, the safety gate (pack verification, gateway task policy, `content verify`, approval-policy evaluation and automatic reversion: T168, T172, T174, T181; the teach-before-test build check: T195, T197) and the sync merge (including the per-item history op: T208). Per-item attribution (T200) is written test-first too, because it sits beside answer classification. Tests are written first, in Vitest and fast-check, and include `zz-synthetic`. Other code ships with tests. | ✅ PASS (enforced in tasks) |
| VIII | Simplicity (YAGNI) | A modular monolith with no microservices, and a managed backend. The seven packages each serve a specific principle (see Complexity Tracking). Content types are a pattern-validated string with no enum: a bare kind, or finer types added as data only when a policy needs them. Validator adapters are built only for resources R-19 clears. There is no CRDT library and no second analytics vendor. Generality in profiles and i18n is exempt (Principles I, II and V). **Curriculum** (2026-11-29): spaced repetition is *not* built; the per-item history it will read is recorded, because it was specified (FR-073) and has uses in this feature (the skipped-introduction hint and, since 2026-11-30, the review node). **Placement and checkpoints are now built** (amended 2026-11-30; FR-095, FR-102): one jump-ahead test per section after the first, which is a section checkpoint and the only placement, and one review node per unit, and (2026-12-04, FR-103) one section review node per section. All are lessons in signed packs, reuse the lesson runner and the grow-only completions, and add no merge rule, scheduler or server logic; no separate placement test is built. Tips reuse lesson packs rather than a new download type. See Complexity Tracking. | ✅ PASS with justification |
| IX | Security & Privacy | CI holds no production database credentials, service-role key or admin session. Policy publishing is done by the maintainer's own session, and drift detection runs in the backend with an Issues-only GitHub token. Python validators run only in `tools/`, never in the app, and with no network access in tests. Keys are never in the app: runtime AI goes through the gateway, and `tools/` secrets live on developer machines or in CI. RLS is on every table. Secure storage holds credentials, and TLS is used everywhere. Minimal permissions: the microphone only when speaking. Recordings are streamed, never stored, and processed with zero retention (a provider requirement). No date of birth is stored. Network input and pack input are validated with zod and signature checks. Secret scanning runs in CI. **Per-item history** (FR-073) is learning progress the spec now requires: item ID, outcome, dimensions, HLC and device only, never answer text or audio; owner-only RLS; deleted with the identity; not a usage event, so FR-054/FR-055 consent does not gate it (like lesson completions). | ✅ PASS |
| X | Accessibility & UX Consistency (v2.1.0) | **Design system** (2026-11-29): tokens come from `docs/design/tokens.json` through a generated, semantic-only theme module (`soro theme generate`, drift-checked in CI); components in `frontend/src/ui/` match `docs/design/README.md` and `bundle.css`; the `soro/no-raw-colors` lint rule bans raw colours and primitive imports in UI code; layouts follow `docs/design/screens.md` as a non-binding reference that is kept current (FR-077, FR-078). Contrast is checked in CI for every semantic pair in every theme (SC-026). Light and dark themes, bundled target and interface fonts, and safe areas at the root (FR-075, FR-076). WCAG 2.2 AA, touch targets at least 48 pt (`size-touch`, above the 44 pt floor). Feedback uses text and icons, not only colour. Target text carries a Yoruba language tag for screen readers. Listening exercises have alternatives. The course screen's levels, can-do goals and Tips, and the Tip sheet, use shared components with screen-reader labels; target-language Tip examples use `TargetText`; Tips are dismissible in one tap and never block a lesson. | ✅ PASS |
| Platform | Data packaged offline; profiles and content versioned separately from code; release tooling blocks items not approved under the policy in force | `content/languages/` bundles and course content are versioned data. `tools/pack build` and `content verify` reject missing or invalid approval records, and CI makes them blocking. | ✅ PASS |
| Workflow | PR plus CI (tests, lint, type checks, accessibility checks) on every change; checklist item 3 (no content unapproved under the policy in force reaches learners) | GitHub Actions on every PR. Branch protection on `main` is a setup task. CI also runs `soro policy lint` and `soro language export --check`, which check the repository only. CI holds no production credentials: drift between the backend and `main` is detected by the scheduled `policy-drift` backend job, which opens a GitHub issue (T188, T189). | ✅ PASS (setup task) |
| Devices | Expo SDK OS support (iOS 16.4+, Android 7+), ≤ 3 MB lessons | FR-057 now follows the Expo SDK's own OS support, with no hardware floor. Performance is checked on the developer's iPhone 15, and on a real Android device before any Android release (T158). Pack size limits are enforced at build. | ✅ PASS |
| Data protection (launch markets) | UK GDPR and DPA 2018, US state privacy laws, Canada PIPEDA. Nigeria (NDPA 2023, GAID 2025) applies only to a future launch. | Data is minimised: no date of birth, no answer text in events, no stored audio. Data is held in one UK or EU region. Deletion works in the app and on the web. Soro is not offered in Nigerian storefronts, so no Nigeria cross-border transfer happens at launch. **R-14 (LEGAL)** blocks only a future Nigeria launch. | ✅ PASS for design |
| Children's data | UK AADC, COPPA, PIPEDA | Neutral age screen with a minimum of 13 in all three launch markets. Teen defaults: no marketing, learning events off, neutral invitations. The country comes from the device region (R-15 revisits this before any market where region spoofing is common). Legal sign-off is R-15. | ⚠️ PASS for design; launch-gated on R-15 |

**Re-check after the curriculum design and production amendment (FR-085 to FR-102; 2026-11-30)**:
**PASS.** No principle is violated and no amendment is needed. By principle:

- **I, II**: the spine names no language (`checkSpine` rejects one that names any language with a
  bundle), and bands, points and jump-ahead settings live on it, so they work for every course. `checkSpine`, `checkPlan`, `checkCurriculum` and the generator are
  pure, read no language code, segment with the profile, and run against `zz-synthetic` and a
  `segmentation: none` profile. "No alphabet or tone drills" is enforced through item kinds and
  sentence use, not through anything tone-specific.
- **IV**: this is the point that needed care. Generated exercises get no review of their own, which
  the constitution allows only for content "composed entirely of previously approved components
  (templates, lexicon, audio)". So: every string in a generated exercise, tiles and distractors
  included, is an approved content item (tiles are items too, not substrings); templates hold no
  language text and each template version is approved and listed; and the pack builder regenerates
  and compares. Approval stays per content item: deciding a sentence records one decision per part.
  Scenarios and key phrases are approved items. Plans and the spine are never learner-facing, and
  are approved per section, bound to a content hash. Review has two passes (text parts, then clips),
  and both record one decision per content item. AI never generates exercises and is never called at
  run time.
- **VI**: generation is at build time, pools travel in signed packs, selection, score and milestone
  are computed on the device, and jump-ahead uses the existing grow-only completions. No new merge
  rule is added.
- **VII**: the generator, pool selection, score, plan and spine checks, the approval hash and the
  policy check are test-first, with synthetic-language cases.
- **VIII**: the score, the milestone and unit completion are derived, not stored. Reports use one
  table, with rate limits that need no per-sender table; error rates are one query. No scheduler, no
  AI drafting of plans, no on-device generation and no separate placement test are built (the
  jump-ahead test is the checkpoint). The new data files are justified below.
- **IX** (amended 2026-12-04): problem reports carry IDs, a reason and, where the learner typed an
  answer, that answer (at most 200 characters), shown on the report screen before sending. They are
  linkable to no account, identity or device: the ID is a UUIDv4, only the date is kept, and rate
  limits are a device-side count plus server caps per exercise and per day, none keyed to a sender.
  A typed answer is learner text, so the legal review (T148) and privacy notice (T149) cover it, and
  say that an account deletion cannot find a report. Error rates use data already synced, are for
  the maintainer only, cover ended calendar months only, need at least 10 learners per item, count
  only learners whose synced learning-events setting is on (always respected, past outcomes
  included), and store nothing. Using progress history for aggregate quality checks is a new purpose
  for existing data, so T148 and T149 cover it before launch.
- **X**: new components (unit header, guidebook, review node, section review node, score chip,
  milestone card, report sheet, jump-ahead entry) are added to `docs/design/` before code. Reports, guidebook and tests work
  without hearing or speaking.
- **Children's data**: the score, milestone and jump-ahead copy is neutral: no urgency, loss-framing,
  streaks or comparison (R-15).

Budget: no paid service is added. Drafting and text-to-speech stay behind their existing caps and
are blocked until the decisions recorded in tasks.md.

**Re-check after the revisiting amendment (FR-095, FR-103, FR-104; 2026-12-04)**: **PASS**, no
amendment needed.

- **I, II**: recycled items are plan data; the 30% share and the 70/30 split are constants in
  `content-schema` and `engine`, the section review length is spine data, and nothing names or
  branches on a language. Tested with `zz-synthetic`.
- **IV**: recycling changes only which approved sentences a lesson uses and which approved,
  generated exercises a pool holds. Sentences that reuse earlier items are drafted and approved
  like any other; nothing new is learner-facing without approval.
- **VI, VII**: selection is pure, deterministic and offline, from the device's outcome history and
  the packs it has installed, and is test-first, with known histories and known installed packs
  (SC-034). Every exercise used comes from a signed, verified pack already on the device. A review
  never waits for a download: it falls back to its own pool. The section review node is a lesson in
  a signed pack and uses the grow-only completions and unlocks; no merge rule changes. Restoring
  completed units' packs reuses the existing resumable, all-or-nothing pack manager and Wi-Fi-only
  rule (FR-038, FR-060, FR-059), and the app never deletes packs on its own (FR-039, FR-105).
- **VIII**: no scheduler, no intervals and no per-learner plan are built: full spaced repetition
  stays a future spec. The additions are one plan field, one lesson kind, two `checkCurriculum`
  codes, one selector, one spine setting, one device table (`pack_deletions`) and a background
  restore loop on the existing pack manager, each required by FR-103 to FR-105. Choosing earlier
  exercises from installed packs is simpler than copying them into every review pack, and has no
  cap that would stop older units returning.
- **Budget**: restores re-use the existing pack storage and download function. They add downloads
  only where a completed unit's packs are missing (a reinstall or a new device), at most once per
  pack per device, so no new service and no paid tier is needed.
- **Children's data**: the section review node, like the unit one, has no streaks or loss framing.

**Re-check after the analysis remediation (2026-12-04)**: **PASS**, no amendment needed. Per-section
approval, one weak-item order, full-length jump-ahead tests, two review passes, the audio flag in
generation and private drafts tighten Principles I, IV and VIII without new machinery. The one change
of substance is IX: problem reports now carry the learner's typed answer. It is learner text, but
it is sent only by an explicit act after being shown, is capped at 200 characters, and is stored
linked to no one (see IX above); the legal review (T148) covers it before launch. Building
jump-ahead tests and review nodes changes row VIII, which is updated and still passes.

**Re-check after the v2.1.0 amendment (Principle X, design system; 2026-11-29)**: **PASS.** The
design system is data in `docs/design/`, so a new theme, token or component style is a data
change. The theme module is generated and drift-checked, so code cannot use a value the design
system does not define. Conformance is enforced by lint, the contrast check and screen tests.
Layouts are free to evolve within it. The fonts and icons are free and bundled, so offline use
is unaffected (Principle VI) and no paid service is added. Two judgement calls are recorded in
Complexity Tracking: a generated module committed alongside its source, and a local lint rule.

**Gate result (v2.0.0)**: **PASS.** There are no unjustified violations. One item has a condition: the
legal sign-off for children's data (R-15). It does not block design. R-14 now blocks only a
future Nigeria launch.

**Re-check after the curriculum amendment (2026-11-29)**: **PASS.** No principle is violated.
Every new rule is over generic structure (levels, units, learning items, exercise types), and
none names a language. All learner-facing text added (can-do statements, meanings, Tips) is
approved content in the signed pack. The teach-before-test check is a pure function under TDD
in the release gate. One judgement call is recorded in Complexity Tracking: per-item history
is stored and synced now, before the features that will mainly use it.

**Post-design re-check (after the v2.0.0 amendment, 2026-11-28)**: **PASS.** Approval is
evaluated by pure, TDD-covered functions in `content-schema`. The backend owns the effective
policy, so reversion is immediate. Packs and the device depend only on approved status, a valid
approval record and provenance. The one judgement call: the user asked for `soro language add`
to scaffold `human`. It scaffolds `shadow` instead, because v2.0.0 makes `shadow` the default
for every language; with no validators, `shadow` means a human approves every item.

**Earlier post-design re-check (after Phase 1, v1.1.0)**: **PASS.** The contracts keep `engine/` free of `ai/` and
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
│   ├── language-bundle.md
│   └── tools-cli.md
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks; not created here)
```

### Source code (repository root)

```text
package.json, pnpm-workspace.yaml, tsconfig.base.json, eslint.config.js
.github/workflows/        # ci.yml (every PR), e2e.yml (nightly/dispatch), evals.yml (dispatch)

engine/                   # pure TS, no platform deps
├── src/{profile,normalize,tokenize,validate,classify,speech,session,sync,generate,progress}/
└── tests/{unit,property,synthetic}/

content-schema/           # zod schemas + JSON Schema export, shared types
└── src/{profile,course,exercise,item,pack,policy,events,bundle,approval-policy,learning-item,tip,curriculum,sentence,spine,plan,template,spot-check}.ts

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
│                         #   ui/theme.generated.ts is generated from docs/design/tokens.json
├── assets/fonts/LICENSES/ # OFL texts for the bundled fonts
├── locales/en/*.json
└── tests/{components,e2e(maestro)}/

tools/                    # `pnpm soro …` CLI: language, spine, plan, course, draft, check, review, policy, report, pack, verify, publish, support, eval
├── src/validators/       # Validator interface, registry, aggregation, subprocess + stub adapters, core checks
└── python/               # pinned Python tools for validators (requirements.txt); never shipped
evals/                    # eval sets (native-verified) + scripts per language/task

docs/design/              # design system (Principle X): tokens.json (source of truth), README.md
                          #   (usage rules), bundle.css (component reference), screens.md (layouts,
                          #   non-binding)

content/
├── languages/            # one bundle per language (contracts/language-bundle.md)
│   ├── yo/{profile,approval-policy,policy-changelog,validators,resources,speech,ai-routing}.json
│   ├── en/{approval-policy,policy-changelog}.json      # base-language copy
│   └── zz-synthetic/     # complete synthetic bundle, with the stub validator
├── courses/yo-from-en/    # approved content: lives in a private repository, pulled in by CI (T157)
│                         #   course.json (sections → units), lessons, exercises, items,
│                         #   learning-items.json, sentences.json, tips.json, plan.json,
│                         #   spot-checks.json (data-model.md)
├── spine/                 # spine.json and spine-rationale.md: private repository too; found with
│                         #   --spine / SORO_SPINE_FILE, else ../spine/ beside --courses
├── templates/templates.json  # approved exercise-template versions (FR-092)
├── policy/regional-age-policy.json
├── fixtures/             # dev and test fixtures (incl. a fixture spine and plans); never shipped
└── drafts/               # git-ignored here: soro draft writes drafts to the private repository
```

**Structure decision**: these are the seven workspace packages from the user's direction plus
`content/` for data. `frontend/` and `backend/` import `engine/` and `content-schema/`. Only
`backend/` and `tools/` import `ai/`, enforced by an ESLint `no-restricted-imports` rule. The
dependency direction is acyclic:
`content-schema ← engine ← {frontend, backend, tools}` and `content-schema ← ai ← {backend, tools}`.
`frontend/` may import **types only** from `ai/interfaces` (for `SpeechSource`), never provider
adapters. The profile and speech source for each language come from its bundle, copied into the
signed `course-config.json`, not from code (research A11, A17). The pack builder, engine and app
depend only on approved status plus provenance and a valid approval record, never on approver
type, so approval policies can change with no code changes.

## Phasing (input to `/speckit-tasks`)

0. **First spikes (run before or alongside Foundation)**:
   - **R-04**: Hermes Unicode normalisation. The engine's correctness on the device depends on it.
   - **R-02**: Supabase anonymous-to-account linking. The backend choice depends on it.
1. **Foundation**: the monorepo, CI and branch protection, `content-schema`, `engine/` (TDD),
   the `zz-synthetic` profile and the Yoruba profile.
2. **P1, User Story 1**: reading/writing exercises, the lesson runner and feedback UI, with local
   progress only.
   - **2A. Curriculum structure** (amended 2026-11-29): the schema changes, the teach-before-test
     build check, per-item recording on the device, the course screen and Tips, and updated dev
     fixtures. The server side of per-item history joins the US4 sync work.
   - **2B. Design system** (amended 2026-11-29): the generated theme module, `ThemeProvider` and
     the theme setting, bundled fonts, safe areas, the no-raw-colour lint rule, a restyle of the
     existing screens and components, and contrast checks in both themes. Every later UI task
     builds on it.
3. **P2, User Stories 4 and 5**: packs, offline use and downloads; Supabase identity and sync;
   accounts; deletion and the web deletion page; the age screen.
4. **P2, User Story 2**: listening, once audio is decided (R-08, R-13). All target-language
   audio is AI-generated text-to-speech, approved clip by clip under the policy in force; there
   are no native-speaker recordings (decided 2026-11-29). If no provider passes R-13 for a
   language, it ships with audio-dependent exercises turned off, through the existing modality and
   replacement rules.
   **Audio for all target-language text** (amended 2026-11-29; FR-079 to FR-084): a follow-up
   block after US3 (tasks.md Phase 7A). Prompts autoplay (not with a screen reader), tiles and
   options play on tap, tapped words show a meaning hint; one approved clip per learning-item
   form and per sentence, required by the pack builder; an "Autoplay audio" setting. Clips may be
   generated from a hidden tone-marked phonetic input from the bundle's g2p adapter. The lesson
   budget is about 1.2 MB, under the 3 MB limit (research A12).
5. **P3, User Story 3**: speaking. The per-word scorer in `engine/speech/`, the `SpeechSource`
   interface, skipping or replacing exercises, and the configuration switch all ship regardless.
   Each source adapter (platform, gateway transcribe, gateway verify) is built only once R-05
   selects it. If R-05 finds no viable source, launch with `source: "none"` in the Yoruba bundle; the rest
   of the loop does not depend on speaking.
6. **Content pipeline**: `tools/` and `ai/`, which run in parallel from phase 2. Language bundles
   and the approval-policy gate (T160–T175) come first, because pack build, the engine test
   helpers and the review functions all read from them. Validator adapters for Yoruba, retrieval
   drafting and the Shadow Mode baseline wait for R-19 (T179).
   **Curriculum design and production** (amended 2026-11-30), in this order:
   - **8b follow-up**: first, and alone, the attempt-sync fix (T270). Then the text-to-speech
     settings and generation cache (T244, T247), then the rest of T233 and T234; sentences and
     templates as data; the exercise generator; drafts made private (T290, before T259); drafting
     moved to items and sentences; review by item and sentence, in two passes.
   - **8c**: the spine, its rationale, the Yoruba course plan and syllabus, with their checks, next to
     the validators and approval-policy work already planned. Spine and plans are approved per
     section. R-12, the drafting budget and the eval sets reopen once the first section's syllabus is
     approved.
   - **8c.1** also holds the plan and syllabus rules for planned recycling (recycled items in the
     plan and `checkPlan`; `RECYCLE_SHARE` and `RECYCLE_UNUSED` in `checkCurriculum`).
   - **8e** (after 8c; 8d continues in parallel): unit shape, guidebook, review node (about 70/30
     with earlier units), section review node, recycling in generation, quality loop, score,
     milestone cards and jump-ahead tests.
7. **Launch gates**: R-15, R-18, the performance checks on the developer's iPhone 15, and the
   screen-reader pass. Before any Android release, the pre-release Android check (T158). R-14 gates only a future Nigeria launch.

**Launch-critical, non-engineering**: native-speaker review. **Decided 2026-11-29**: the project
owner is the primary Standard Yoruba reviewer (`rev-yo-01` in `docs/launch/reviewers.md`), covering
the profile review (T159), the R-12 and R-13 eval sets and ratings, R-05 labelling, approval of all
launch text and audio under `shadow` (Principle IV), and the agreement baseline (T186). **Amended
2026-11-30**: a recorded spot check per unit, covering its items, sentences and clips, is required
before release (FR-097). It may be recorded as `rev-yo-01` (shown as the same person as the
approver) until a second fluent speaker is found; finding one is a pre-launch task (T291). The R-19
licence audit (free, but it may need advice on specific licences) is also on that path.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
|---|---|---|
| Seven workspace packages rather than app plus server | `engine/` must be pure for TDD and agnosticism (I, II, VII) and shared by the app, server and tools. `ai/` must be swappable without touching the engine or app. `tools/` and `evals/` hold content-gate tooling (IV) that is not part of the shipped app. | Putting the engine inside `frontend/` would tie it to React Native and stop the server from using the same merge and validation. |
| Signed lesson packs (Ed25519) | The device must verify approval offline (FR-012) and refuse tampered or unapproved content (IV). | An unsigned "status" field would only be trusted, not verified. |
| Hybrid logical clock in the merge | Device clocks drift, so plain wall-clock last-writer-wins can drop the newer in-progress attempt. | A full CRDT library is more machinery than three data shapes need. |
| Gateway task registry (`learnerFacing`/`producesTargetLanguage`) | Lets future learner-facing AI be added without redesign while enforcing Principle IV. | Ad-hoc checks per endpoint would drift. |
| Separate private repository for approved course content (T157) | This repository is public. Approved course content is Soro's product and must not be published with the code. CI pulls it in for pack builds. | Keeping it here would publish it. A private code repository would need GitHub Pro for branch protection (T008). |
| Engine start-up self-check (T154–T156) | Hermes's Unicode backend differs by platform, and one build mode silently skips normalisation (R-04). Without the check, a broken platform would mis-grade answers without anyone noticing (Principles II, III). | Trusting the platform would leave the Android backend unverified until the pre-release Android check. |
| Language bundles with a loader and scaffold command | Adding a language should need no code changes (Principle I). Without one directory, a language's parts are spread over four locations and easy to miss. | Leaving files where they were: no single place to check, scaffold or test that a language is complete. |
| Declared policy in the bundle plus effective policy in the backend | Reversion must take effect immediately (v2.0.0), but policies must also be versioned, reviewed data. | Git only: reversion would wait for a commit. Database only: policy would not be reviewable or versioned. |
| Python subprocess adapter in `tools/` | The candidate Yoruba tools (yotext, yoruba-g2p, restoration models) are Python. They are free and open source. | Porting them to TypeScript costs more and drifts from upstream. Running them in the app breaks Principle IX and the app size budget. |
| Per-item outcome history, synced (FR-073) | The spec requires it so that spaced repetition, placement and adaptive practice can use early learners' history without a data migration. It also drives the skipped-introduction hint (FR-071). | Recording exercise outcomes only: per-item outcomes could not be rebuilt reliably once content is corrected or withdrawn. Device-only storage: history would be lost on a new device. |
| A teach-before-test check in the release gate (`checkCurriculum`) | FR-071 requires the pack builder to reject lessons that test before teaching. One pure function serves `pack build` and `content verify`. | Author review alone misses ordering mistakes across lessons and units. A run-time check would let the mistake reach learners. |
| Generated theme module committed next to its source (`soro theme generate --check`) | The app needs typed, per-theme semantic values with no primitives and no runtime alias resolution (FR-077, research A21). Committing the output lets Expo Go, Jest and `tsc` run with no build step; the check makes drift a CI failure. | Importing `tokens.json` at runtime would expose primitives to screens. A Metro or Babel transform is more build machinery and does not serve Jest or `tsc`. |
| A local ESLint rule (`soro/no-raw-colors`) | SC-027 needs "no raw colour values in UI code" checked on every pull request. No existing plugin bans colour literals and named colours while allowing the generated module. | Code review alone would miss literals; `no-restricted-syntax` selectors cannot express "any string that parses as a colour" readably. |
| A spine and course plans as separate approved data (FR-086, FR-087; 2026-11-30) | Score, bands and jump-ahead must mean the same in every course, and order must be the maintainer's alone. Binding approval to a content hash makes "nothing is used until approved" checkable; doing it per section (2026-11-30) lets a later section be edited without blocking an approved, released one. | Putting it all in `course.json`: each language would define its own points and order, and drafting could start from an unapproved outline. |
| Sentences and tiles as approved data (FR-090, FR-092; 2026-11-30) | Exercises need no review only if every string in them is already approved (Principle IV). | Cutting tiles out of sentences at generation: the pieces would be neither approved items nor have clips (FR-082). |
| Exercise generation in `engine/`, run at build time (FR-092; 2026-11-30) | It must be pure, deterministic, profile-driven and tested with the synthetic language. Signed packs stay the only thing the device trusts. | Generating on the device: nothing could be verified before release, and older apps would generate differently. Hand-writing exercises: every one would need review. |
| Approved template list (`content/templates/templates.json`; 2026-11-30) | Principle IV counts templates among the components that must already be approved. | Treating template code as approved by its pull request: no record of which version made an exercise. |
| Review and jump-ahead exercise pools in packs (FR-095, FR-102; 2026-11-30; section review pools, FR-103, 2026-12-04) | Review must target weak items offline, with approved and signed exercises only. Pools hold only their own unit's or section's items; the earlier-units part is taken on the device from earlier units' installed, signed packs (2026-12-04), so pack size is unaffected and any earlier unit can return. | A fixed review lesson: it would not target weak items. A server-built one: it would not work offline. |
