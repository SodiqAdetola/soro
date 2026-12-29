# Research: Core Learning Loop (Yoruba for English Speakers)

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-11-28

This document has two parts:

- **Part A**: decisions that are settled enough to design against.
- **Part B**: research tasks for anything still uncertain. They are not assumed. Each task has
  exit criteria and names the tasks it blocks. Where design work cannot wait, Part A records a
  **provisional** decision and the research task that must confirm it.

Status values used in Part B: `OPEN` (not started), `SPIKE` (needs hands-on prototype or eval),
`LEGAL` (needs professional legal advice; not an engineering decision).

---

## Part A — Decisions

### A1. Repository and runtime

- **Decision**: The project is a pnpm-workspaces monorepo containing a modular monolith, with these
  packages:
  - `frontend/`
  - `backend/`
  - `engine/`
  - `ai/`
  - `content-schema/`
  - `tools/`
  - `evals/`

  Versioned data lives in `content/`. All code is TypeScript 6.0.x in strict mode, as ES modules (amended 2026-11-28 to match Expo
  SDK 58, which expects TypeScript ~6.0).
  Node.js uses the current LTS release, which is 24.x.
- **Rationale**: The user directed this layout, and it maps directly onto the constitution:
  - `engine/` is pure, which serves Principles I, II and VII.
  - `ai/` is swappable, which serves Principle IV and keeps vendor choices away from the engine
    and frontend.
  - `content/` keeps data separate from code (Product & Platform Constraints).
- **Alternatives considered**:
  - Separate repositories: rejected. They add release coordination overhead for a solo maintainer.
  - Microservices: excluded by the user's direction and by Principle VIII.

### A2. `engine/` stays portable across three runtimes

- **Decision**: `engine/` has no runtime dependencies beyond the ECMAScript standard library. That
  rules out Node built-ins, React Native, and Deno or browser APIs. The engine runs unchanged in
  three places:
  - Hermes, the JavaScript engine in the app;
  - Node, in `tools/` and the tests;
  - Deno, in the Supabase Edge Functions.
- **Rationale**:
  - `String.prototype.normalize('NFC')` is part of ECMAScript and is available in Hermes, Node
    and Deno.
  - The same validation and merge code runs on the device (FR-014, FR-037), on the server (sync
    merge) and in the pack builder.
- **Research**: Confirm that Hermes in the current Expo SDK implements full Unicode normalisation
  (task **R-04**).

### A3. Backend: Supabase (provisional — see R-02, R-03)

- **Decision**: Use Supabase:
  - Postgres with row-level security (RLS);
  - Supabase Auth: anonymous sign-in, email one-time code, Google, Apple, and manual identity
    linking;
  - Storage for lesson packs;
  - Edge Functions for the AI gateway, account operations, the web deletion page backend and
    content updates.

  The project is hosted in a UK region (London), or in an EU region if a needed service is
  unavailable in London.
- **Rationale**: One managed platform covers every account, sync and storage requirement in the
  spec. Postgres and RLS give role-based access for learners, reviewers and admins, which a
  future admin app (spec 002) can reuse.
- **Alternatives considered**: Firebase. A brief comparison is in A3a. The final confirmation
  waits on R-02.

#### A3a. Supabase vs Firebase, compared against the spec

| Requirement | Supabase | Firebase |
|---|---|---|
| Anonymous identity → account (FR-040, FR-045) | Anonymous sign-in, plus `updateUser({email})` / `linkIdentity()` with manual linking enabled. There is an open report that email codes fail for anonymous users (**R-02**). | Anonymous auth plus `linkWithCredential` is mature. Email one-time codes are not a built-in Firebase Auth method: email links are, codes need custom code or Identity Platform. |
| Email code only, no passwords (FR-043) | Built in: email OTP with configurable code length and expiry. | Needs a custom implementation or Identity Platform. |
| Google and Apple sign-in | Built in. | Built in. |
| Role-based access for a future admin app | Postgres RLS plus custom claims, in SQL that can be tested. | Security Rules plus custom claims. Less suited to relational review and provenance queries. |
| Deterministic sync merge on the server | Postgres functions run in transactions, can call the merge logic in an Edge Function, and are idempotent through operation IDs. | Firestore transactions. The merge has to be reimplemented in rules or in Cloud Functions. |
| Data residency in the UK or EU | Choice of project region, including London. | Region chosen per product. Some Auth data is processed globally. |
| Deleting all data on request (FR-048) | One Postgres cascade plus deleting Storage objects, inside one function. | Several products, each with its own deletion step. |
| Vendor lock-in | Postgres is portable. | Proprietary. |

The preliminary verdict is Supabase, mainly because of built-in email codes, relational review and
provenance data, and portability. The verdict is confirmed only when R-02 passes.

### A4. Learner app stack

- **Decision**: Use the current Expo SDK with React Native, the New Architecture, Hermes and
  TypeScript strict mode:
  - `expo-router` for navigation;
  - `expo-sqlite` for progress, the sync queue and the outbox;
  - `expo-file-system` for lesson pack files;
  - `expo-secure-store` for the identity secret, which is stored in the iOS Keychain or Android
    Keystore;
  - `expo-audio` for playback and recording;
  - `expo-image` for WebP images;
  - `expo-localization` for the device region and locale.

  Builds are created with EAS Build.
- **Development workflow**: use Expo Go where possible. Native features the spec needs (for
  example platform speech recognition, Google and Apple sign-in, and crash reporting) use an Expo
  development build (`expo-dev-client`). Features are never restricted to what Expo Go supports.
- **Supported devices**: whatever the Expo SDK in use supports. SDK 58 supports **iOS 16.4+** and
  **Android 7+** (FR-057). There is no separate hardware floor and no installed-size limit.
- **Test devices and launch order**: iOS launches first. All manual testing uses the developer's
  iPhone 15: Expo Go first, then a development build, which needs a paid Apple Developer Program
  membership (a cost). Android runs on an emulator in CI, and a pre-release Android check (local
  emulator plus a borrowed real device, T158) is required before any Android store release.
  Performance is measured on the iPhone 15 (SC-019). See R-01.
- **Alternatives considered**:
  - Bare React Native: more native maintenance for one person.
  - Flutter: user direction is React Native/Expo, and engine sharing with TS backend favours TS.

### A5. Internationalisation

- **Decision**: Use ICU MessageFormat locale files in `frontend/locales/<locale>/*.json`. The
  candidate library is `i18next` with ICU plural and interpolation support; R-11 confirms it.
  - Locale files are linted in CI: no missing keys and valid ICU syntax.
  - A lint rule blocks string literals in JSX (Principle V).
  - Layout uses logical start/end properties only, never left/right.
  - An RTL pseudo-locale is used in tests (FR-052, Principle V).
- **Rationale**: ICU handles plurals for many languages, and pseudo-localisation catches hardcoded
  strings and RTL breakage early.

### A6. Lesson pack format and delivery

- **Decision**: A lesson pack is a directory, one per lesson, containing:
  - `manifest.json`: a list of files with their SHA-256 hashes and sizes, the content item IDs
    and versions, and the approval status and approval-policy reference of every item;
  - `manifest.sig`: an Ed25519 signature over the manifest, made by the release key;
  - `lesson.json`: the exercises;
  - `media/`: audio and images.

  The device verifies the signature and file hashes offline. That is how it checks approval
  status offline (FR-012) and refuses items that are not approved (FR-010). The private release
  key lives only in CI secrets. The public key ships in the app.
- **Atomic, resumable downloads (FR-038, FR-060)**:
  1. Files download into `packs/.staging/<pack>@<version>/`. Each file can be resumed using HTTP
     Range requests.
  2. When every hash matches and the signature verifies, the staging directory is renamed into
     `packs/<pack>/`.
  3. A partial staging directory is never readable as a lesson.

  Updates fetch only the files whose hash changed.
- **Rationale**: A signed manifest makes "approved" something the device can check, rather than
  something it trusts. Hashes make re-fetching only changed files cheap (FR-060).
- **Research**: R-06 checks resumable download support in the current `expo-file-system` API.

### A7. Corrections and withdrawals (FR-013, Principle IV)

- **Decision**: The backend keeps an append-only **content revision feed**. Each entry is
  `{revision, itemId, action: corrected|withdrawn, newVersion?, affectedPacks[]}`.
  - On every reconnect, the device calls `content_updates(since=lastRevision)`.
  - For a correction, it downloads the changed files and swaps them in atomically.
  - For a withdrawal, it writes the item ID to a local `withdrawn_items` table. The lesson runner
    excludes exercises that depend on that item, and they count as skipped.
  - If Wi-Fi-only is on and the device is on mobile data, withdrawals are still applied: they
    are a few bytes of metadata, not a download. Corrected media waits for Wi-Fi (FR-059).
- **Rationale**: Applying a withdrawal is cheap and protects learners at once. Corrections may
  need bytes, so they respect the learner's data setting.

### A8. Sync merge (FR-037, FR-045, FR-046)

- **Decision**: The merge is a pure function in `engine/sync/`, used by both the client and the
  server.
  - **Completions and unlocks** are a grow-only set (a set union), so a completion can never
    revert.
  - **In-progress attempt for each lesson**: last-writer-wins on a hybrid logical clock (HLC),
    with ties broken by `deviceId` in lexicographic order. An HLC is a timestamp that combines
    wall-clock time with a counter, so it stays ordered even when device clocks drift.
  - **Settings**: last-writer-wins per key, using the same HLC, except `micConsent`, which is
    never synced.
  - **Transport**: an idempotent operation log. Each change carries an `opId`, which is a UUIDv7.
    The server ignores `opId`s it has already applied, so retries never duplicate data.
- **Rationale**:
  - The rule is deterministic, so the result does not depend on the order operations arrive in.
  - It can be proved with property-based tests: commutativity, associativity, idempotence, and
    that completions never decrease.
- **Alternatives considered**:
  - Plain wall-clock last-writer-wins: device clock skew can reorder writes.
  - A full CRDT library: more machinery than three data shapes need (Principle VIII).

### A9. Anonymous identity and reinstall (FR-040, FR-041)

- **Decision (R-07, 2026-11-29: iOS reinstall-safe, Android not at launch)**: On first launch the app calls Supabase anonymous sign-in. The
  session's refresh credential is stored in `expo-secure-store`.
  - **iOS**: Keychain items usually survive an uninstall and reinstall. On launch, the app checks
    the Keychain for a stored credential before creating a new identity.
  - **Android**: the candidates are Google Block Store or Android Auto Backup of the encrypted
    credential.
  - Where survival is unavailable, `identity.reinstallSafe = false`. That flag drives the
    at-risk notice (FR-041), which uses neutral wording for 13–17s (FR-044).
- **Research**: R-07 confirms the behaviour on each platform and OS version.

### A10. Age screen (FR-044)

- **Decision**:
  - The country comes from the device region (`expo-localization`) at first launch. This is
    sufficient for the launch markets (UK, US and Canada). R-15 revisits it before any market
    where region spoofing is common.
  - `content/policy/regional-age-policy.json` maps each country to its minimum age, as versioned
    data.
  - The date of birth is held only in component memory, and the age band is computed on the
    device. The stored result is `{admitted, band: '13-17'|'adult', policyVersion, country}`.
  - A blocked result is saved locally as `{admitted:false}` and is never sent to Soro.
  - Admitted results are attached to the identity at sign-in.
  - The cutoff is never shown in the UI copy.

### A11. Speech checking (FR-022–FR-026): durable architecture; the source is chosen by R-05

- **Decision: the architecture is fixed now, and the source is configuration.**
  1. **Per-word scoring always runs in `engine/speech/`** ([engine contract](./contracts/engine-api.md)).
     - **Input**: candidate text (one transcript or several best guesses), or per-word results
       from verification mode, plus the expected phrase or phrases.
     - **Output**: per expected word, `recognised` or `notRecognised`. The attempt is accepted when
       the recognised share is at or above the exercise's threshold. The default is lenient (60%,
       calibrated in R-05).
     - **Method**: candidate and expected text are segmented with the profile's tokenizer,
       normalised with NFC, and the profile's `speech.stripDimensions` (tone for Yoruba) and
       input equivalences are applied. Words are then aligned (Needleman–Wunsch on tokens), and a
       word counts as recognised when its normalised character edit-distance ratio is at or below
       `profile.speech.maxWordEditRatio`.
     - **Properties**: the scorer is language-agnostic and tested against `zz-synthetic`.
  2. **The speech source** is chosen per language in the language bundle's `speech.json`
     (`content/languages/<languageCode>/speech.json`, research A17; amended 2026-11-28, was
     `ai/config/routing.json`). The value is
     `{source: "platform" | "gatewayTranscribe" | "gatewayVerify" | "none", locale?, onDeviceOnly?}`.
     A bundle without the file has `source: "none"`.
     - `tools/pack build` copies the resolved speech setting into the signed course configuration
       (`course-config.json`). The app knows the source offline, and cannot be tricked into
       using another source.
     - The backend gateway reads the same setting, through the generated
       `languages.generated.json`, to choose the provider and model.
     - Changing the source is a configuration change plus a release. It is never a frontend or
       engine code change.
  3. **Sources**, all behind one frontend interface `SpeechSource` (types from `ai/interfaces`):
     - **(a) `platform`**: iOS Speech framework or Android SpeechRecognizer, through an Expo native
       module (R-05a picks the module). Returns candidate text.
     - **(b) `gatewayTranscribe`**: audio is sent to `ai-gateway/speech-check`, which calls
       `SpeechToText.transcribe`. Returns candidate text.
     - **(c) `gatewayVerify`**: audio plus the expected phrases are sent to the gateway, which
       calls `SpeechToText.verify`, and an audio-capable model returns per-word judgements. The
       engine still applies the threshold and alignment, so scoring stays consistent.
     - **`none`**: speaking exercises are removed from sessions, and the option to speak instead of
       typing is hidden (FR-025).
  4. **Availability**: `SpeechSource.isAvailable()` checks the microphone permission, consent,
     connectivity when the source needs it, and whether the platform recogniser supports the
     locale. Any `false` or failure means the exercise is skipped or replaced (FR-025, the same
     as "can't speak now"). There is no self-assessment and no replay.
  5. **Audio** is held only in memory or a temporary file until scored, then deleted. It is never
     played back (FR-026).
- **Privacy rule fixed now**:
  - Every off-device source MUST guarantee zero retention and no training on learner audio.
    Otherwise it is disqualified.
  - Platform recognisers can send audio to Apple or Google when on-device recognition for the
    locale is unavailable. Android versions before 12 have no on-device recogniser API.
    That API arrived in Android 12.
  - So `platform` is allowed only in `onDeviceOnly` mode, unless R-05 confirms that the
    off-device processing terms meet the rule.
- **Rationale**: Keeping scoring in the engine means every source is judged the same way, and the
  scorer gets TDD and synthetic-language tests (Principle VII). Keeping the source in
  configuration lets each language use the simplest source that passes R-05.

### A12. Audio and images (FR-058)

- **Decision (provisional, R-08)**:
  - **Audio**: AAC-LC, mono, 48 kbps, 24 kHz, in `.m4a`. Hardware decoding on both platforms is
    reliable.
  - **Slow playback**: playback rate 0.7 with pitch correction (since 2026-12-28, 0.7 of the
    learner's playback speed: "Playback speed" under R-08 results). `expo-audio` supports it on both
    platforms (R-08 results, 2026-11-29); the native-speaker listening test is pending. The
    fallback is a separate pre-rendered slow file, which costs about 1.4× the audio size.
  - **Images**: WebP at quality 75, at most 512 px on the longest side, displayed with
    `expo-image`.
  - **Audio source (decided 2026-11-29)**: all target-language audio is AI-generated by the
    text-to-speech provider R-13 selects, at authoring time in `tools/` (never at runtime), through
    `TextToSpeech.synthesize` (A14). There are no native-speaker recordings. Each clip is an
    `audio` content item approved under the policy in force; a rejected clip is regenerated.
  - **Coverage (decided 2026-11-29)**: every target-language text shown has audio: one clip per
    learning-item form, reused, and one per sentence (FR-082). Prompts autoplay, tiles and
    options play on tap, and a tapped word in a sentence shows its meaning and plays (FR-079 to
    FR-081).
  - **Pronunciation input (FR-084)**: a clip is generated from the marked text by default. When
    a clip is rejected for wrong tones, it is regenerated from a tone-marked phonetic
    transcription (IPA or the provider's phoneme format) made by the grapheme-to-phoneme adapter
    named in the language bundle's `tts.json` (`g2p`; for Yoruba, yoruba-g2p, once R-19 clears
    it). The input used is recorded in the clip's provenance (`speechInput`).

  - **Audio lifecycle and cost (decided 2026-11-29; T244–T251)**:
    - Audio is generated **only in the content pipeline** (`tools/`), never at runtime. The app
      and the backend never call a text-to-speech provider for learners; the `tts.synthesize`
      task is tools-only and the gateway refuses it.
    - **Generation cache**: each clip's fingerprint is a SHA-256 of the displayed text (NFC),
      the `speechInput`, the provider, model, voice and every setting in `tts.json`. Any existing
      clip with the same fingerprint is reused, and a provider is called only for a new
      fingerprint. There is one clip per learning-item form, reused across lessons. Rebuilding
      packs never regenerates audio.
    - **Masters**: each approved clip keeps a high-quality master (the provider's uncompressed
      output, stored as FLAC) in a **private** Storage bucket, never in this public repository,
      plus the compressed pack version. Re-encoding (for example a new bitrate) uses the masters
      and makes no provider calls.
    - **Records**: the database (`audio_clips`) holds each clip's fingerprint, approval,
      provenance and storage locations; the files live in Storage.
    - **Regenerating** (a new voice, provider or setting) creates a new version that goes
      through approval: `soro audio regenerate --language <code> --where provider=<old>`.
    - **Cost logging** records every provider call per clip; a cached reuse costs nothing.

  Rough budget for one lesson (revised 2026-11-29 for audio on all target-language text,
  FR-079 to FR-082, at the measured 8.2 KB/s including the `.m4a` header, R-08 results):
  - about 30 sentence clips (prompts, sentence options, listening prompts, Tip examples)
    × 2.5 s × 8.2 KB/s ≈ 615 KB;
  - about 40 word clips (one per learning-item form and per tile or option word in the lesson;
    each pack carries its own copy) × 0.8 s, about 7 KB each with the header ≈ 280 KB;
  - about 6 images × 40 KB ≈ 240 KB;
  - JSON under 50 KB.

  That is about 1.2 MB, under the 2.5 MB warning and the 3 MB limit (FR-058). Slow playback uses
  the playback rate, so it adds no files. If a real lesson (R-08 "Pending") comes close to the
  warning, the first lever is fewer distinct tile words per lesson, not lower audio quality.
- **Alternatives considered**:
  - Opus: smaller files, but support on iOS through `expo-audio` is uncertain.
  - MP3: larger files at the same quality.

### A13. Crash reporting and usage events (FR-054–FR-056)

- **Decision (provisional, R-09)**:
  - **Crash reports**: Sentry, using its EU data region, with PII scrubbing on, no session
    replay, no performance tracing of user content, and IP addresses not stored. Breadcrumbs are
    limited to navigation and route names, never answer text.
  - **Learning events**: first-party. They are batched from a local SQLite outbox to a
    `usage_events_ingest` Edge Function and stored in Postgres in the same UK or EU region.
  - **Gating**: the client gates events on `settings.learningEvents`. Its default comes from the
    age band. The server rejects events for identities whose age band is 13–17 unless the
    learner has opted in. When the setting is turned off, the outbox is purged (FR-055).
  - **Retention**: scheduled `pg_cron` jobs delete events after 13 months and crash data after 90
    days, configured in Sentry (Assumptions).
- **Alternatives considered**:
  - PostHog EU: capable, but a second analytics vendor where a single table is enough.
  - Firebase Analytics: its advertising ties conflict with FR-054.
  - Self-hosted GlitchTip: an alternative to Sentry if R-09 finds blockers.

### A14. AI layer (`ai/`)

- **Decision**:
  - **Interfaces**:
    - `TextGenerator.generate<T>(task, input, schema)`: structured output validated with zod
      against `content-schema`;
    - `SpeechToText.transcribe(audio, languageCode)` and
      `SpeechToText.verify(audio, expectedPhrases, languageCode)`. Both return results that
      `engine/speech/` scores per word;
    - `TextToSpeech.synthesize(text, speechInput, languageCode, voice)`, where `voice` is the
      bundle's `tts.json` (tools-only; contracts/ai-interface.md). The adapters are Google
      (Gemini-TTS, primary for Yoruba) and ElevenLabs (Eleven v3, fallback), decided 2026-11-29.
  - **Providers** are adapters registered by name. The per-task provider choice lives in
    configuration, never in code that the engine or frontend import: the defaults are in
    `ai/config/routing.json`, and a language bundle's `ai-routing.json` overrides them for that
    language (research A17).
  - **Prompts** live in `ai/prompts/<task>/<version>.md`, with frontmatter recording the task,
    version, output schema and owner. They are immutable once used: a change means a new
    version.
  - **Provenance**: every output is wrapped as
    `{value, provenance:{provider, model, promptId, promptVersion, timestamp, requestId, costUsd}}`.
  - **Cost and limits**: each call is logged with its cost. A budget guard enforces limits per
    day, per task and per environment, and fails closed with a typed `BudgetExceeded` error.
  - **Runtime calls** (speech checking now; learner-facing tasks later) go only through
    `backend/functions/ai-gateway`. `tools/` may call providers directly using developer-machine
    or CI secrets.
  - **Gateway policy**: every task is registered with
    `learnerFacing: boolean, producesTargetLanguage: boolean`. A task with both flags true is
    refused at the gateway unless its output path is "composed from approved components". That
    enforces Principle IV for future learner-facing AI features without redesign.
- **Rationale**: Adding answer explanations, conversation practice or personalisation later
  means registering a new task and prompt. The interfaces do not change.

### A15. Content pipeline (`tools/`) and approval statuses

- **Stages** (FR-085; amended 2026-11-30, recorded here 2026-12-05): content is made in four stages:
  curriculum design by the maintainer (spine and plan), raw content drafted by AI and approved
  under the policy (items, sentences, accepted answers, audio), exercises generated
  deterministically from approved content (`soro course generate`, with review, section review and
  jump-ahead pools), and personalisation on the device (re-queued exercises and review nodes chosen
  from the item history). The statuses below apply to stage 2.

- **Decision** (amended 2026-11-28 for constitution v2.0.0):
  - The status lifecycle is
    `drafted → auto_checked → (in_review → approved | changes_requested) | approved (automated)`,
    then `corrected` or `withdrawn`. The full state machine and the ApprovalRecord are in
    [data-model.md](./data-model.md).
  - Each transition is a row in `content_review_events`, with the actor kind (`human` or
    `automated`), the actor (reviewer ID, or policy ID and version), the policy in force, the
    validation result, and, for human decisions, the agreement with the automated verdict.
  - **Automated validation** runs on every draft: the core checks plus the bundle's validators
    (research A19). It produces a score, a verdict and per-check results.
    - Under `human` and `shadow`, it never approves anything.
    - Under `auto_with_audit`, an `approve` verdict lets `content_auto_approve` approve the item,
      and a sample of those approvals is audited (research A18).
  - Status changes go through backend functions with RLS roles (`reviewer`, `admin`). `tools/` CLI
    commands call those same functions, so the future admin app (spec 002) uses the same surface.
  - **The pack builder, `content verify` and the device depend only on `approved` status, a valid
    approval record and provenance, never on approver type.** That is what lets a policy change
    with no code changes (FR-064).
  - **Where content lives** (2026-11-28): this repository is public, so approved course content
    (`content/courses/`) moves to a separate private repository before the first approved item is
    committed (T157). CI checks it out with a read-only credential for pack builds. Drafts,
    language bundles (including `zz-synthetic`), policy, dev fixtures and schemas stay here.

### A16. Testing and CI

- **Decision**:
  - **engine/**: Vitest with fast-check. Property tests cover NFC idempotence, merge laws, and
    classification invariance under switching between combining and precomposed characters.
    Every engine suite also runs against `content/languages/zz-synthetic/profile.json`.
  - **Bundles**: the synthetic language has a complete bundle with a `stub` validator. An
    end-to-end test proves that a full lesson, a validation run and a pack build work for it, and
    for a second bundle scaffolded by `soro language add`, with no code changes (SC-023).
  - **ai/**: Vitest with recorded fixtures. A test guard fails if any network call is attempted.
  - **content-schema/ and tools/**: Vitest.
  - **backend/**:
    - pgTAP tests for RLS policies and SQL functions;
    - Deno tests for Edge Functions against a local Supabase stack (`supabase start`).
  - **frontend/**: Jest (`jest-expo`) and React Native Testing Library for component tests,
    which is Expo's supported path; Vitest does not support React Native well.
  - **End-to-end**: Maestro flows for:
    - completing a lesson offline;
    - syncing;
    - creating an account;
    - deleting an account;
    - the age screen.

    Maestro is chosen over Detox because it has the lighter setup and can toggle airplane mode
    on Android (R-10).
  - **Accessibility**:
    - `eslint-plugin-react-native-a11y`;
    - RNTL checks that every interactive element has a role and label;
    - a design-token contrast check script (WCAG 2.2 AA);
    - Maestro screen-reader-label assertions.

    Gaps in automated RN accessibility checks are covered by a manual checklist (R-10).
  - **CI**: GitHub Actions runs `typecheck`, `lint`, `test`, a11y checks and `content:verify` on
    every pull request.
    - Maestro runs nightly and on demand on an Android emulator. Before the iOS release, the
      flows are also run on the developer's iPhone 15, and before any Android release on a real
      Android device (T158, FR-057).
    - Evals run through `workflow_dispatch` only.

### A17. Language bundles (FR-065 to FR-067)

- **Decision**: all language-specific configuration lives in one directory per language,
  `content/languages/<languageCode>/` ([contracts/language-bundle.md](./contracts/language-bundle.md)):
  - `profile.json`, moved from `content/profiles/<code>.json`;
  - `approval-policy.json` and `policy-changelog.json`;
  - `validators.json`, `resources.json`, `speech.json` (moved from the `speech` block of
    `ai/config/routing.json`) and `ai-routing.json`.

  Further points:
  - One loader, `loadBundle`, validates every part with content-schema, and fails closed on
    required parts. Missing optional parts get safe defaults (FR-066).
  - The pack builder copies the learner-facing parts (profile and speech) into the signed
    `course-config.json`. The app reads them only from there.
  - The backend reads a generated export.
  - `soro language add` scaffolds a bundle, and `docs/languages/adding-a-language.md` is the
    checklist.
  - The language-literal lint (T028) extends to every package.
- **Rationale**: adding a language should be a data, licence and review exercise (Principle I).
  With one bundle per language, everything is in one place to check, review in one pull request,
  and test with the synthetic language.
- **Alternatives rejected**:
  - keeping files spread across `content/profiles/`, `ai/config/` and `tools/` config: it is easy to
    miss a part when adding a language;
  - one global configuration keyed by language: every language's change touches a shared file.

### A18. Approval policies and Shadow Mode (FR-061 to FR-064; constitution v2.0.0)

- **Decision**:
  - **Modes**: `human`, `shadow` or `auto_with_audit` per language and content type. They are
    declared in the bundle and versioned, with an append-only change log.
  - **Content types are data** (amended 2026-11-28): a bare kind, or a finer dotted type such as
    `text.word`. They are matched exactly, with no inheritance, so an undeclared or mistyped type
    fails closed. The content type is part of the item version. Validators match content types
    by prefix, which only adds checks. Reports group by exact type.
  - **Launch**: `shadow` everywhere, for `yo` and for `en` (the base-language copy).
  - **Pure policy logic** (`content-schema/src/approval-policy.ts`), under TDD as part of the
    safety gate (Principle VII):
    - `policyInForce(history, language, kind, at)`;
    - `automatedVerdict(validation, policyVersion)`;
    - `isApprovalValid(record, history)`;
    - `canEnableAutoWithAudit(report, bar, bundle)`;
    - `shouldRevert(audits, bar)`.
  - **Declared vs effective**: the bundle holds the declared policy. The backend's
    `approval_policy_state` holds the effective mode, so an automatic reversion takes effect in
    the same transaction as the audit that triggers it, with no commit needed. The maintainer's
    `soro policy sync` writes reversions back into the bundle change log through a pull request.
  - **No production credentials in CI** (amended 2026-11-28):
    - CI runs `soro policy lint`, which checks only the repository.
    - Drift between the backend and `main` is found by the scheduled `policy-drift` backend job.
      It reads the public repository over HTTPS, and opens or closes GitHub issues with an
      Issues-only token kept in Supabase secrets.
    - Publishing is a maintainer action with their own admin session, and the backend re-checks
      the evidence it cites.
    - An earlier draft ran `soro policy sync --check` and `policy publish` in CI. That was
      rejected, because it needed production access from CI.
  - **Agreement**: every human decision on an item that has a validation result records the
    automated verdict, the human decision and whether they agreed. Reports give agreement,
    false-approve rate (automation said approve, the human rejected), the confusion matrix and the
    sample size, per language, content type and check.
  - **The bar** (minimum agreement, minimum sample, maximum false-approve rate and audit window) is
    data in the policy. The false-approve rate is part of the bar because it is the error that
    reaches learners. Evidence must come from the same threshold that would be enabled, and from
    after any reversion.
  - **Audit sampling**: a seeded, recorded draw at `auditRate`, so the sample is reproducible.
    Audit rejection leads to correction or withdrawal through the existing flow (FR-013).
- **Rationale**: measure automation against native-speaker judgement before trusting it, and stop
  trusting it as soon as audits disagree (constitution v2.0.0).
- **Alternatives rejected**:
  - storing the effective policy only in git: reversion would wait for a commit;
  - storing it only in the database: the policy would not be reviewable or versioned with content;
  - content types inheriting from a parent (`text.word` falling back to `text`): a typo would
    silently inherit a possibly looser policy;
  - a fixed enum of finer content types in the schema: every new type would need a code change.

### A19. Validators, external resources and Yoruba candidates

- **Decision**:
  - **Interface**: validators implement one language-agnostic `Validator` interface in
    `tools/src/validators/` ([contracts/language-bundle.md](./contracts/language-bundle.md)).
    Adapters are registered by name and configured per bundle, so the same adapter can serve
    another language with different resources and options.
  - **Python tools** run only inside `tools/`, through a small subprocess adapter
    (`python -I -m …`, JSON over stdin and stdout, with a timeout). They are pinned in
    `tools/python/requirements.txt` and never shipped in the app. CI uses recorded fixtures, so it
    needs no Python and makes no network calls.
  - **Candidate Yoruba resources**, recorded in `content/languages/yo/resources.json` with audit
    status `pending` until R-19 clears them:
    - **yotext**: orthography validation (adapter `yotext-orthography`).
    - **yoruba-g2p** (reported as MIT; R-19 confirms): pronunciation data. It is an informational
      check only (weight 0), and **not** a judge of tone correctness.
    - **a diacritic-restoration model**, as a cross-check (adapter
      `diacritic-restoration-crosscheck`): strip the marks, restore them, and flag any word where
      the restored form disagrees with the draft. The specific model is chosen in R-19, which
      must also clear its training data.
    - **the Yankari corpus**: retrieved example sentences as drafting context, and evidence that a
      word is attested (`corpus-attestation`).
    - **Wiktionary**: lookup only. Its share-alike terms exclude it from content generation.
    - The existing AI tone and diacritic check (`ai-tone-diacritics`, through `ai/`).
  - **Not used**: the Oxford Dictionaries API. It lists no Yoruba features, and it is a paid
    service (CLAUDE.md budget rule).
  - **Drafting with retrieval**: `soro draft` may include retrieved corpus examples as prompt
    context, and records their IDs in provenance. This is expected to improve drafts. It does
    **not** guarantee grammatical correctness; correctness comes from the approval policy.
- **Rationale**: these tools are free and open source, and their cost does not grow with usage.
  They give independent automated signals whose agreement with native reviewers Shadow Mode can
  measure before any of them is trusted.

### A20. Curriculum structure (FR-069 to FR-074; added 2026-11-29)

- **Decision**:
  - **Reference**: the Council of Europe's *Common European Framework of Reference for Languages:
    Learning, teaching, assessment — Companion Volume* (2020) is the reference for section levels
    (A1–C2) and for the style of each unit's can-do statement. It is language-independent, which
    fits Principle I. Soro writes its own can-do statements; a unit may cite the Companion Volume
    scale it adapted (`Unit.cefrRef`), but no descriptor text is copied until R-19 confirms the
    Companion Volume's terms of use.
  - **Hierarchy as data**: Course → Section (one CEFR level) → Unit (one can-do goal) → Lesson →
    Exercise, stored in the course files (data-model.md). Order is authored, never computed.
  - **Learning items** (words, phrases, grammar points) with an introducing unit, a meaning and
    prerequisites. Exercises declare `practises` and `introduces`.
  - **Teach before test** is a pure, language-agnostic function, `checkCurriculum`, in
    `content-schema/src/curriculum.ts`, run by `soro pack build` and `soro content verify`. It
    uses one exercise-demand mapping (recognition vs recall/production) shared with the FR-004
    stage-mix warning. It is tested against a Yoruba fixture and the synthetic language. It is
    part of the content gate, so its tests are written first.
  - **Tips** are approved content items grouped per unit, shown at unit start or on demand,
    never inside an exercise. They are packed with every lesson of their unit, so they work
    offline without a new download type.
  - **Per-item history**: the engine attributes each answer's outcome to the learning items the
    exercise practises (`attributeItemOutcomes`). The device appends one row per item, and sync
    adds them to a grow-only server table (`learning_item_outcomes`). The shape (item, outcome,
    dimensions, HLC, device) is what spaced repetition, placement and adaptive practice need, so
    those future specs read it without a data migration. In this feature it also drives the
    "new" hint when an introduction was skipped.
- **Rationale**: a coherent path from essential to advanced language needs explicit structure and
  an automated check, not author discipline alone. Keeping every rule over generic structure
  (levels, units, items, exercise types) keeps the engine and pack builder language-agnostic.
  Recording per-item outcomes from the first release avoids losing early learners' history.
- **Alternatives rejected**:
  - inferring learning items from tokenised content: grammar points and multi-word phrases cannot
    be inferred reliably, and inference would differ by language;
  - checking teach before test only at run time: an author's mistake would reach learners;
  - storing only exercise outcomes and deriving item outcomes later: that needs every past
    exercise definition, and breaks when content is corrected or withdrawn;
  - Tips as a separate download: one more pack type and offline state for little gain;
  - building spaced repetition now: out of scope (YAGNI). It is a future spec.
- **Built since (2026-12-05, Phase 8e)**: each unit's review node and each section's section review
  node, chosen on the device from the per-item history, weakest first, with about 30% from earlier
  units' installed packs (FR-095, FR-103); planned recycling in every core lesson (FR-104); and a
  jump-ahead test at the start of each later section (FR-102). These are no longer future specs.
- **Future specs (recorded, not built here)**: full spaced repetition, scheduling reviews per item
  over time for each learner, and a placement test beyond the jump-ahead test.
  Candidate schedulers, both to be licence-audited under R-19 before use:
  - **FSRS** (Free Spaced Repetition Scheduler, from the open-spaced-repetition project), which
    has TypeScript implementations (for example `ts-fsrs`). Its cost does not grow with usage
    and it can run on the device;
  - **Duolingo's half-life regression** model, published with its code and data (reported as MIT
    licensed).

### A21. Design system, themes and safe areas (FR-075 to FR-078; constitution v2.1.0; added 2026-11-29)

- **Decision**:
  - **Source of truth**: `docs/design/tokens.json`, with usage rules in `docs/design/README.md`
    and each component's intended styling in `docs/design/bundle.css` (Principle X).
    `docs/design/screens.md` is a non-binding layout reference, updated whenever a built layout
    changes (FR-078).
  - **Generated theme module**: `pnpm soro theme generate` reads `tokens.json` and writes
    `frontend/src/ui/theme.generated.ts`. It contains **semantic tokens only**, already resolved
    per theme (`light`, `dark`, and any theme added later under `color.themes`), plus the type
    styles (family and weight mapped to the bundled font names), spacing, radii, sizes and the
    `shadow-raised` value per theme. Primitives never reach the app. The file is committed, so
    Metro, Jest and `tsc` need no extra step. The frontend's `prestart`, `preios`, `preandroid` and
    `pretest` scripts regenerate it, and `pnpm lint` runs `soro theme generate --check`, which fails
    CI if the file differs from what `tokens.json` produces. The generator rejects an alias to an
    unknown primitive, a semantic token missing a value for a declared theme, and a semantic
    token that points at another semantic token.
  - **Runtime**: `ThemeProvider` at the root resolves the learner's preference (`system`, `light`
    or `dark`; device `settings` key `theme`, default `system`) against React Native's
    `useColorScheme()`, and `useTheme()` returns `{ scheme, color, type, space, radius, size,
    shadow, motion }`. Components build styles from `useTheme()`, never from module-level
    constants, so a theme change restyles in place without remounting and without losing lesson
    state (FR-075, SC-028). The status bar style follows the resolved scheme.
  - **Lint**: a local ESLint rule, `soro/no-raw-colors`, bans colour literals (hex, `rgb()`,
    `rgba()`, `hsl()`, `hsla()` and CSS named colours) in `frontend/app/**` and `frontend/src/**`,
    except in the generated module. It also bans importing `docs/design/tokens.json` or
    `frontend/src/ui/tokens.ts` from the frontend. Only `transparent` is allowed (SC-027).
  - **Contrast**: `soro a11y contrast` reads `tokens.json` directly and checks a fixed list of
    semantic pairs, taken from the README's rules, in **every** theme the file declares: 4.5:1 for
    `text`/`text-muted` on `bg`, `surface` and `surface-sunken`, each `on-*` on its fill, each
    status colour on its `-subtle` ground, `accent-text` and `link` on `bg` and `surface`; 3:1 for
    `border-strong` and `focus` on every surface (SC-026). A new theme is checked automatically.
  - **Fonts**: Noto Serif Display (500, 600), Instrument Sans (400, 500, 600) and Noto Sans
    (400, 500) are bundled from the `@expo-google-fonts/*` packages, which hold the static OFL
    font files (the wrappers are MIT). They are loaded once at the root with `expo-font`'s
    `useFonts`, with the splash screen held until they are ready. They ship inside the app
    bundle, so nothing is fetched at runtime and offline lessons render identically (FR-077). Each
    weight is a separate family name (React Native cannot synthesise weights reliably for custom
    fonts on iOS), so the generator maps (family, weight) to a registered name. The OFL texts are
    kept in `frontend/assets/fonts/LICENSES/`. Stacked marks are checked on the iPhone 15 (T225)
    and on Android in T158.
  - **Glyph coverage** (checked 2026-11-29, `tools/tests/font-coverage.test.ts`): Noto Sans and
    Noto Serif Display cover every letter and mark each production language profile declares
    (for Yoruba: the tone marks, the dot below and the precomposed underdot letters), with mark
    positioning. **Instrument Sans does not** (it lacks the dot below and ọ, ẹ, ṣ). Target-language
    text must therefore never be set in an interface style, including Yoruba quoted inside
    interface copy; the test fails if a target style moves to the interface family. No bold is
    applied to target text, because a weight the bundle lacks would fall back to a system font.
  - **Design-system additions made for the app** (2026-11-29, in `docs/design/` first, per
    Principle X): `motion-press`, `motion-sheet` and `motion-celebrate` (the README's durations as
    tokens); and `on-brand`, `on-brand-muted` and `celebrate-edge`, because `bundle.css` used the
    primitives `paper`, `indigo-200` and `brass-700` directly. `bundle.css` now uses the semantic
    tokens.
  - **Dynamic Type**: every text style keeps `allowFontScaling`. Target styles keep their tall line
    heights scaled in proportion, never clamped.
  - **Safe areas**: `react-native-safe-area-context`'s `SafeAreaProvider` at the root, and a
    shared `Screen` component that paints `bg` and pads the insets. Bottom sheets and bottom bars
    opt out of the bottom edge, let their background run under the home indicator, and pad their
    content by the inset (FR-076). Tests render every screen with iPhone 15 metrics (59 pt top,
    34 pt bottom).
  - **Icons**: Lucide (`lucide-react-native`, ISC licence, with `react-native-svg`, MIT), 24 pt
    with a 2 pt stroke, as the README proposes. Icons sit beside words and are hidden from screen
    readers. Its React Native entry is ES modules (`.mjs`), so Jest maps it to the package's CommonJS
    build (`frontend/jest.config.ts`); Metro bundles the ES build.
- **Rationale**: generating the module keeps one source of truth while giving the app typed,
  per-theme values with no JSON parsing or alias resolution at runtime. Committing it with a
  `--check` gate is the same pattern as other generated artefacts, and works in Expo Go. A
  per-theme semantic layer means a new theme (for example high contrast) is a data change only.
- **Alternatives considered**:
  - Importing `tokens.json` in the app and resolving aliases at runtime: it would ship
    primitives that screens could reach, and adds start-up work.
  - A Babel or Metro transform that inlines tokens at bundle time: more build machinery for one
    developer, and it would not help Jest or `tsc`.
  - A styling library with theming (for example Tamagui, Restyle or NativeWind): a large
    dependency and a second styling vocabulary next to the design system's own.
  - Loading fonts from Google Fonts at runtime: breaks offline rendering (FR-077).
- **Cost**: none. All fonts are OFL; Lucide, `react-native-svg`, `expo-font` and the
  `@expo-google-fonts/*` packages are free and open source.

---

## Part B — Research tasks

| ID | Status | Question | Exit criteria | Blocks |
|---|---|---|---|---|
| R-01 | DONE (2026-11-28, see "R-01 results") | Which Expo SDK is current, and what are its minimum OS versions? Which of the planned modules run in Expo Go, and which need a development build? | Expo's official SDK table records the iOS and Android minimums. Checked 2026-11-28 at docs.expo.dev/versions/latest: SDK 58 (React Native 0.88) supports Android 7+ and iOS 16.4+, and needs Xcode 26.4+ and Node 22.13+. A blank Expo app with the planned modules is pinned in `frontend/package.json` and runs on the developer's iPhone 15 in Expo Go. The modules that need a development build are listed. There is no installed-size limit (FR-058 amended). | Frontend scaffold |
| R-02 | DONE for email (2026-11-28); Google and Apple UNTESTED, built against mocks (see "R-02 results" and "R-02 additions") | Does Supabase convert an anonymous user to an email-code account without losing the user ID? There is a reported bug where codes expire or are rejected after `updateUser({email})`. Do Google and Apple `linkIdentity()` and sign-in to an *existing* account (merge path) work on the current version? | A prototype with these steps: anonymous sign-in → write progress → link email via code → same `user.id`, progress intact. The same for Google and Apple. For "sign in to an existing account", document the merge flow (client pushes its anonymous op-log to the new session, server merges, anonymous user deleted). If the email-code link is broken, choose a workaround (e.g. a server-side link Edge Function using the admin API plus our own code verification) or switch to Firebase. | Accounts implementation, confirmation of the backend choice |
| R-03 | DONE (2026-11-29, see "R-03 results"); production SMTP provider deferred to T226 | Supabase limits and configuration: whether email-code expiry, length and rate limits can be configured; email delivery (custom SMTP in the UK/EU); auth rate limits; Edge Function region; whether `pg_cron` is available; storage egress cost for packs. | A configuration table with chosen values that meet the Assumptions (10-min expiry, 5 attempts, 5 codes/hour), or the custom enforcement needed. | Accounts, retention jobs |
| R-04 | PARTIAL (2026-11-28) | Does Hermes in the current Expo SDK implement `String.prototype.normalize` fully (NFC/NFD), including for Yoruba combining sequences (e.g. ọ́ = ọ + U+0301)? | The engine test suite passes inside a Hermes test harness, not only in Node. **Done for the Apple backend** (see "R-04 results" below). **Android deferred** to the pre-release Android check (T158), because Hermes uses a different Unicode backend there. Until then, the engine start-up self-check (T154–T156) fails closed if normalisation is broken. | Engine on device |
| R-05 | SPIKE | Speech checking for Yoruba. Candidates are evaluated **in this order**: **(R-05a)** platform recognisers: the iOS Speech framework and Android SpeechRecognizer, whether they support `yo` / `yo-NG`, on the device or off it, on the developer's iPhone 15 (Android recognisers in the pre-release Android check, T158), and which Expo module exposes them; **(R-05b)** AI speech-to-text models through the gateway: cloud services and open models with Yoruba support (Whisper variants, Meta MMS, community fine-tunes); **(R-05c)** verification mode: audio-capable models given the recording plus the expected phrases, returning per-word results. | **Same test set for every candidate**: ~150 learner-style recordings (heritage and non-heritage, varied accents) of ~50 target phrases, with per-word labels, plus a native-speaker set of clearly different phrases and deliberately mispronounced or substituted words. **Scores for each candidate**: per-word accuracy (recognised and not-recognised rates, SC-008); overall acceptance and rejection rates; p50 and p95 latency on the developer's iPhone 15 over mobile data; cost per 1,000 checks; where audio is processed; and **whether audio is retained or used for training** (zero retention is required). Also calibrate the default threshold and `maxWordEditRatio`. **Selection rule**: per language, choose the simplest source in a→b→c order that passes SC-008 and the privacy rule. If none passes, set `source: "none"` in `content/languages/yo/speech.json`: speaking is not offered at launch, and is enabled by configuration later. **SC-008 is committed only after this.** R-05 is repeated **per language**: each new language's bundle starts with no speech source until its own R-05 passes (`docs/languages/adding-a-language.md`). Any speech corpus used for evaluation (e.g. ÌròyìnSpeech) is first cleared by R-19. **Recordings of real people (decided 2026-11-29)**: the evaluation set may use recordings of learners and native speakers. The "no native-speaker recordings" decision covers lesson audio only; these are test data, never packed, shipped or used to generate content or train models. They are stored outside this public repository (in the private content repository, T157, or private UK/EU storage), each speaker gives written consent before recording, and the consent terms and storage are documented in `evals/speech/README.md`. | Speaking (User Story 3) |
| R-06 | DONE locally (2026-11-29, see "R-06 results"); hosted CDN and on-device kill UNTESTED | Does the current `expo-file-system` API support resumable, Range-based downloads that survive the app being killed? Do Supabase Storage and its CDN honour Range requests? | A prototype: kill the app at 50% of a 3 MB pack; it resumes on relaunch with no re-fetched bytes (SC-020). | Offline downloads |
| R-07 | DONE from documentation (2026-11-29, see "R-07 results"); on-device runs pending | Does the anonymous identity survive reinstall? On iOS, the Keychain behaviour across uninstall on iOS 16.4–current. On Android, Google Block Store vs Auto Backup for one small credential, and behaviour on devices without Google Play services. | A behaviour matrix for each platform and OS version. Decide `reinstallSafe` detection. | FR-041 |
| R-08 | PARTIAL (2026-11-29, see "R-08 results"; native-speaker listening test and a real lesson's size pending) | Does `expo-audio` support playback rate with pitch correction on both platforms? AAC-LC 48 kbps mono quality on phone speakers; recording format for speech checking. | A listening test with a native speaker: slow mode is intelligible and natural. Measured lesson size for a real 15-exercise lesson. | Audio pipeline |
| R-09 | OPEN | Crash reporting: Sentry EU region, PII scrubbing, size impact of the RN SDK on the app, and confirmation that it contains no ad or tracking components. GlitchTip as a fallback. | A configuration document and an app-size delta. A DPIA input describing what a crash report contains. | Crash reporting |
| R-10 | OPEN | E2E and accessibility tooling: Maestro with Expo dev builds in GitHub Actions, airplane-mode toggling on Android emulators, iOS simulator network conditioning; what automated RN accessibility checks can and cannot catch. | A working CI job running one flow, plus a written list of the accessibility checks that stay manual. | CI |
| R-11 | DONE (2026-11-28, see "R-11 results"; on-device confirmation pending) | i18n library: i18next + ICU plugin vs FormatJS on Hermes. Does Hermes support `Intl.PluralRules`, or is a polyfill needed? What is the bundle cost? | A plural and interpolation demo running in Hermes, and a bundle-size delta. | Frontend copy |
| R-12 | DECIDED for Yoruba drafting (2026-12-26, see "R-12 results") | AI text provider comparison for Yoruba. Candidate providers are evaluated on drafting sentences, distractors and accepted alternatives. The eval set is ~300 items verified by native speakers (Standard Yoruba). | Per provider: tone-mark accuracy, underdot accuracy, grammaticality (rated by native speakers), structured-output validity rate, and cost per 100 items. A recommendation per task (drafting, pre-review checks), with the eval scripts committed in `evals/`. | Content pipeline provider config (the per-language choice goes in the bundle's `ai-routing.json`). Retrieval-augmented drafting (research A19) is evaluated as a variant once R-19 clears a corpus. |
| R-13 | SPIKE (informal pass 2026-11-29, see "R-13 results"; formal blind check pending) | Yoruba text-to-speech provider. **Soro does not use native-speaker recordings (decided 2026-11-29): all target-language audio is AI-generated.** R-13 compares AI text-to-speech providers and voices only: for example ElevenLabs, 9jaLingo, and any others that support Yoruba and permit commercial use. Each candidate's licence and commercial terms are cleared by R-19 before its clips are generated for the eval, and a paid provider is flagged to the maintainer, with its cost, before adoption (CLAUDE.md "Budget"). | A short blind check of sampled clips per candidate by the primary reviewer (`rev-yo-01`), plus a second listener when one is available (decided 2026-11-29), provider and voice hidden, scoring **tone accuracy**, **vowel (underdot) accuracy**, **naturalness** and **clarity at slow speed** (0.7×, R-08). The set includes isolated words as well as sentences, since every learning-item form gets its own clip (FR-082), and MUST include tone minimal pairs and underdot pairs: **a voice that fails them fails, regardless of naturalness**. **Pronunciation input (FR-084)**: record which candidates accept phoneme or IPA input (and in which format), and for those, rate the same items generated from the marked text and from the g2p adapter's tone-marked transcription, comparing tone accuracy with and without it (the g2p adapter is used only once R-19 clears it). Also recorded per candidate: cost per 1,000 clips (or per character), licence and output-ownership terms, and whether it can be called from `tools/` only (no runtime calls). **Selection rule**: per language, the cheapest candidate whose ratings pass the bar set in `evals/tts/<code>/` before rating starts. **If none passes**, the language ships with audio-dependent exercises turned off (listening exercises excluded, audio-dependent speaking exercises replaced, by the existing modality and replacement rules; FR-010, FR-028, FR-032) until a provider passes. Every generated clip is then a content item approved under the policy in force (`shadow` at launch), like text; a rejected clip is regenerated with adjusted text, settings or voice, never recorded; and provenance records the provider, voice and settings (data-model.md `ContentItem.provenance`). | Launch content, pack building |
| R-14 | LEGAL | **Future Nigeria launch only.** Soro is not offered in Nigerian storefronts at launch. Nigeria Data Protection Act (NDPA) 2023 and the GAID 2025: if Soro launches in Nigeria, Nigerian learners' data stored in a UK or EU region is a cross-border transfer. Questions: which lawful basis applies (adequacy, an NDPC-approved transfer instrument, consent, or contract necessity); whether a DPIA must be filed with the NDPC; whether Soro must register as a data controller; and the obligations of the age screen under NDPA child-data rules. Sources suggest the NDPC has not published a formal adequacy list. | Written advice from a Nigerian data-protection practitioner, a DPIA draft, a privacy notice, and any transfer instrument. It also sets the Nigerian age policy (18+, or verified parental consent). **This blocks only a future Nigeria launch.** It does not block the UK, US or Canada launch. | Future Nigeria launch |
| R-15 | LEGAL | UK Age Appropriate Design Code, plus US COPPA and Canadian PIPEDA, as they apply to a 13+ service with a neutral age screen. Check: the age-screen design; teen defaults; the wording of account invitations for teens; and that using the device region to determine the country is acceptable in the launch markets. **Country determination must be revisited before launching in any market where region spoofing is common.** | A sign-off from the legal check, or a list of changes needed. | Launch |
| R-16 | OPEN | Content signing key management: where the Ed25519 release key lives (a GitHub Actions secret or a KMS), how it is rotated, and how the app handles more than one trusted public key. | A key-rotation runbook. The app accepts a list of public keys. | Pack building |
| R-17 | DECIDED (2026-11-29, see "R-17 results"); page built, not yet deployed | Web deletion page (Google Play requirement): a hosting choice (static page on Supabase Storage or another static host in the UK or EU) and the email-code ownership check. | A deployed page that meets Google Play's account-deletion requirements. | Play Store submission |
| R-19 | LEGAL / OPEN | **Licence audit, per language, plus language-independent references.** Before integrating any corpus, dictionary, model or tool, confirm its licence and commercial-use terms (and share-alike and attribution duties). For Yoruba this includes: the Yankari corpus; each ÌròyìnSpeech release (the text corpus release is reported as CC BY-NC 4.0, and the audio as distributed by ELRA under its own licence); yotext; yoruba-g2p (reported as MIT); any diacritic-restoration model **and its training data**; and Wiktionary (CC BY-SA). **Language-independent (added 2026-11-29)**: the CEFR Companion Volume's terms of use (whether its level names and can-do descriptors may be quoted or adapted in a commercial app, and the attribution required; research A20); and, before any future spaced-repetition spec, FSRS and its TypeScript implementation, and Duolingo's half-life regression code and data (reported as MIT). These are recorded in `docs/curriculum/licence-audit.md`, not in a language bundle. | `resources.json` in the language's bundle records, for each resource: the licence ID and source, `commercialUse`, `shareAlike`, attribution duties, `audit.status` (`cleared` or `excluded`), the auditor and date, and `allowedUses`. The evidence is in `docs/languages/<code>/licence-audit.md`. **Anything non-commercial or share-alike is excluded from content generation** (no `draftingContext` use). Lookup-only use is allowed only where the terms permit it. | **All integration tasks for that language**: validator adapters, drafting retrieval and the agreement baseline (for Yoruba: T178, T180 on real data, T186) |
| R-18 | SPIKE | How do VoiceOver (on the developer's iPhone 15) and TalkBack (in the pre-release Android check, T158) read text tagged as Yoruba? Is a Yoruba voice available, and what happens without one: is the text read with an English voice, spelled out, or skipped? Are tone marks and underdots read sensibly? | A behaviour matrix (platform × OS version × voice available or not) covering words, tone-marked words and feedback strings. A chosen fallback for when no Yoruba voice exists, for example a spoken description from locale strings ("ọkọ̀, with a low tone on the last vowel") alongside a button to play the approved audio. **SC-009 depends on this.** | SC-009, the screen-reader release check |

### R-12 results (2026-12-26; T134)

**Decision (2026-12-26, the maintainer as `rev-yo-01`)**: **Google `gemini-4-neon`** drafts
Yoruba text (`draft.item`, `draft.sentence`, `draft.alternatives`), routed in
`content/languages/yo/ai-routing.json`, on the soro project's Gemini API key (Keychain
`soro-gemini-api-key`) and paid tier, through `ai/src/providers/google/text.ts`.

**Scope, changed from the row above (decided 2026-12-26)**: Google only, two candidates
(`gemini-3.8-flash` and `gemini-4-neon`), and an eval set of **40 items** from units u01–u02 of
the approved `yo-from-en` plan (revision `rev-yo-01`, verified by `rev-yo-01`), not ~300. The set
is built from course content, so it lives in the private soro-content repository
(`evals/text/yo/`), with the run reports. It holds 23 words and phrases (drafted from the English
alone, scored against the approved forms), 13 sentences written for the eval (other correct answers
asked for), and 2 free-sentence calls. Both models ran with Google's default settings (thinking
left at each model's default), `draft.sentence` version 2 and `draft.alternatives` version 2. The
pre-review check (`check.toneDiacritics`) was not evaluated and stays unrouted (no budget: it
fails closed).

**Results** (live run 2026-12-26, 80 calls, every output valid on the first try or a retry):

| | `gemini-3.8-flash` | `gemini-4-neon` |
|---|---|---|
| Words and phrases: tone and underdot marks right, of words written | 100% (49 of 50 words written) | 100% (49 of 50) |
| Words and phrases: exactly the approved form | 20 of 23 | 22 of 23 |
| Missing words; placeholders ("…") left out | 1 (the *o* of *Ǹlẹ́ o*); 2 | 1 (the same); 0 |
| Other correct answers offered (36 items) | on 1 item | on 8 items |
| Valid structured output | 100% | 100% |
| Cost of the run | $0.304034 | $1.749348 |
| Cost per 100 calls: `draft.item` / `draft.sentence` / `draft.alternatives` | $5.71 / $3.86 / $0.31 | $13.75 / $12.93 / $3.38 |
| Mean latency: `draft.item` / `draft.sentence` / `draft.alternatives` | 103 s / 69 s / 7 s | 58 s / 49 s / 16 s |

**Total cost of the run: $2.053379** (80 calls, from each response's reported token use, as
logged by the budget guard). The run's stop was raised to $3 for it (the maintainer, 2026-12-26);
the $5 monthly drafting cap also applied. Prices, from Google's pricing page read 2026-12-26
(Standard paid tier, output including thinking tokens): `gemini-3.8-flash` $0.75 input and $3.75
output per million tokens through 2026-12-31, then $1.50 and $7.50; `gemini-4-neon` $3.00 and
$15.00 (`ai/config/text-providers.json`).

**Why Neon (`rev-yo-01`'s judgement)**: Flash mixed casual and respectful forms in one sentence
(*Káàárọ̀* with *yín* and *ẹ̀yin*), mislabelled *ẹ ǹlẹ́ o* as the friendly greeting, and so skipped a
planned recycled item (the respectful *Ẹ ǹlẹ́*; `soro draft` would refuse that batch,
`RECYCLE_UNUSED`). Neon kept one register per sentence, used every planned item, and its other
correct answers were useful (for example *Bísí ni orúkọ mi*, *kí lorúkọ rẹ?*). Both marked every word
they wrote correctly, so marks did not separate them; register, planned-item use and useful
alternatives did. Neon costs about 5.8 times as much per run.

**What changed after the run (decided 2026-12-26)**:
- **Scorer**: missing words, extra words and left-out placeholders are reported apart from wrong
  marks; a dropped word no longer counts as a tone or underdot error. The first report gave
  83% / 96% "tone accuracy"; rescored on the same outputs, both are 100%.
- **`draft.alternatives` 3**: accepted answers may use any correct, natural Yoruba, including words
  not yet taught and contractions (*Ẹ kú ọ̀sán*, *kí lorúkọ*), because they are what learners may
  type. Under version 2 neither model could offer the plan's "also accept" forms (0%), since they
  use untaught words. Anything shown to learners (`draft.item`, `draft.sentence`) still uses taught
  items only.
- **Personal names**: sentences may use only the plan's approved names (Adé, Bísí, Túndé, Kẹ́mi,
  Tọ́lá, Fúnmi; `personalNames`, `draft.sentence` 4). Neon had brought in *Adé*, which the unit did
  not list.
- **Budget**: the drafting cap (the three tasks together, evals included) is $5 a month, **$15 in
  January 2027 only** (the launch drafting month), then $5 a month again from February 2027. It
  fails closed (`ai/config/budgets.json`).

**Limits of this result**: 40 items from two units, judged by one reviewer, not blind. Rate
limits: Google's rate-limits page lists no figure for either model, so calls are paced under the
project's measured 10 a minute. Re-run the suite (`soro eval run yoruba-text-drafting`) if the model,
its price or the prompts change materially.

### R-13 results (2026-11-29, informal pass; T135)

**Informal pass by `rev-yo-01`** (the project owner, the primary Yoruba reviewer): Google
text-to-speech, using **Gemini-TTS with an English voice** given **fully marked Yoruba text** and a
**style instruction asking for a Yoruba accent**, produced correct tones and vowels, including the
tone triple ọkọ / ọkọ̀ / ọkọ́ and the vowel pairs e/ẹ and o/ọ. It also costs less than ElevenLabs.
This pass was not blind, so it does not replace the formal check.

**Decision**:
- **Primary Yoruba candidate: Google text-to-speech (Gemini-TTS)**. **Fallback: ElevenLabs Eleven
  v3**, the only ElevenLabs model that lists Yoruba.
- Both are adapters behind `TextToSpeech` (T245, T246). The provider and every voice setting are
  data in the bundle's `tts.json` (T244), so switching is a bundle change only.
- A **short formal blind check** of sampled clips (by `rev-yo-01`, plus a second listener when one
  is available) is still required before any launch content is approved. The test set includes
  tone minimal pairs and underdot pairs. A voice that fails them fails, however natural it sounds.

**Pricing and terms, checked 2026-11-29**. Google's pricing page did not render for the fetch
tool, so the Google figures come from Google's own pages as indexed by search, not a direct read.
Re-check them on the console before the first paid call.

| | Google Gemini-TTS (`gemini-2.5-flash-tts`, Cloud Text-to-Speech) | ElevenLabs Eleven v3 |
|---|---|---|
| Price | $0.50 per million input text tokens, $10.00 per million output audio tokens; audio is about 25 tokens per second | API $0.08 per 1,000 characters (the same on every plan); in the web app, 1 credit per character |
| Free allowance | **None** for Gemini-TTS on Cloud Text-to-Speech (the pricing table lists no free tier). For comparison, Chirp 3: HD has 1 million characters a month free, then $30 per million, and Standard voices have 4 million free. The Gemini API's free tier for the preview TTS model is not used: free-tier data terms differ, and it is not the Cloud endpoint. | Free plan: 10,000 credits a month, **no commercial licence** (commercial use starts on Starter) |
| Plans | Pay as you go on a Cloud billing account | Starter $6/month (30k credits; commercial licence), Creator $22 (121k), Pro $99 (600k), Scale $299 (1.8M), Business $990 (6M); paid-plan credits roll over for up to two months |
| Style instruction | Yes: a natural-language prompt steers accent, pace and tone | No prompt; voice settings (stability, similarity, style) |
| Phoneme or IPA input | Not confirmed for Gemini-TTS. Chirp 3: HD supports custom pronunciations in IPA or X-SAMPA, but takes no style prompt. **R-13 tests this.** | Not stated on the models page for v3. **R-13 tests this.** |
| Yoruba | Not a listed locale; the candidate uses an English voice (`voiceLocale` `en-US`) with marked Yoruba text | Listed for Eleven v3 and v3 Conversational only (not v4, Multilingual v2 or Flash) |
| Commercial and output terms | Not confirmed from the pages read; Google Cloud Service Terms and the generative AI terms are to be cleared in R-19 (T179) | Not stated on the pricing and models pages (help centre and terms not reachable). To clear in R-19 before use. Zero retention is documented only for a medical speech-to-text model. |

**Estimated cost** (Gemini-TTS): a 2.5 s sentence clip is about 63 audio tokens, about $0.0006; a
0.8 s word clip about $0.0002. One unit (about 8 lessons, with clips reused by fingerprint, about
300 distinct clips) is about **$0.15**. The R-13 eval (a few hundred clips, with retries) is under
**$1**. ElevenLabs v3 would be about $0.08 per 1,000 characters, so the same unit (about 6,000
characters) is about $0.50, but needs at least the Starter plan ($6/month) for commercial use.

**Decision (2026-11-30, the maintainer)**: Google text-to-speech is approved for real use,
starting with R-13, within a **$5 a month cap** in the AI layer's budget guard (fails closed).
ElevenLabs is not subscribed; its adapter stays fixture-tested only, as the fallback. The
maintainer confirms Google's price in the Cloud console before the first paid call.

**Flag (CLAUDE.md "Budget")**: both are **paid**. Gemini-TTS has no free allowance, and
ElevenLabs commercial use needs a paid plan. **No live call to either provider is made until the
maintainer approves the cost.** All adapter tests use recorded fixtures, and CI runs with
`AI_LIVE=0`.

Sources: Google Cloud Text-to-Speech pricing (cloud.google.com/text-to-speech/pricing), the
Gemini-TTS and Chirp 3: HD docs (docs.cloud.google.com/text-to-speech/docs), the Gemini API pricing
page (ai.google.dev/gemini-api/docs/pricing); ElevenLabs pricing (elevenlabs.io/pricing,
elevenlabs.io/pricing/api) and models (elevenlabs.io/docs/models).

### R-13 voices and the Gemini API (2026-12-05; T135, T245, T298)

**Voices (the maintainer, 2026-12-05)**: three **designed voices** made with Gemini voice design in
the soro Google Cloud project. All three passed the maintainer's informal tone test (ọkọ / ọkọ̀ /
ọkọ́ against oko). This informal test **counts as R-13's candidate selection**. The formal blind
check of the real clips (T135), against the fixed pass bar (`evals/tts/yo/bar.json`), is still
required before release.

| Key | Character | Role | Voice ID | Accent |
|---|---|---|---|---|
| `tola` | Tola | London cousin | `voice_hnw6tcazuaqa` | male; MLE (Multicultural London English) English accent, native Yoruba accent |
| `kemi` | Kẹ́mi | New York friend | `voice_wmcmaeay74ry` | female; New York English accent, native Yoruba accent |
| `bisi` | Bísí | native tutor | `voice_zhc5qgocq71n` | female; Nigerian accent |

Style for all three: "Speak clearly and naturally, at a slightly slow pace." Design descriptions
and the recreation steps are in `docs/audio/voice-characters.md`.

**One voice per item (FR-106)**: each form and sentence is assigned one voice by rendezvous
hashing of its item ID (T298), and keeps it. There is still one clip per item: no extra cost or
review. Within lessons, learners hear the three voices mixed across items.

**API (read 2026-12-05 from Google's docs, aistudio.google.com/docs/speech-generation,
/docs/voice-design and /api-reference/interactions-api)**:
- `POST https://generativelanguage.googleapis.com/v1beta/interactions`, key in `x-goog-api-key`.
  Body: `model`, `input` (one `user_input` with a `text` part, which is read verbatim, and a
  `speech_metadata` annotation carrying the `style`), `response_format`
  (`{ "type": "audio", "mime_type": "audio/wav", "sample_rate": 24000 }`),
  `generation_config.speech_config: [{ "voice": "<designed voice ID>" }]`, and `store: false`.
- Interactions are stored by default (55 days on the paid tier); Soro sends `store: false`,
  because it keeps its own masters and needs nothing stored by Google.
- The audio is in the `model_output` step's `audio` content (`data`, base64; default WAV, 24 kHz
  mono 16-bit PCM). Usage is reported in `usage` (`total_input_tokens`,
  `output_tokens_by_modality`); how audio tokens appear there for TTS is not documented, so the
  adapter falls back to the clip length at 25 tokens per second.
- No full TTS response example is published, so the adapter's fixtures are **built from the
  documented shape, not recorded**. The first approved live call is saved as a real fixture.
- **Designed voices expire**: a stored voice is deleted after **one year without use** (each
  synthesis resets the clock); at most 200 per project. A recreated voice gets a new ID and may
  sound slightly different, so its clips are regenerated and approved again.

**Price (Gemini API pricing page, aistudio.google.com/docs/pricing, read 2026-12-05;
`gemini-3.8-flash-tts`, Standard, paid tier)**: input **$0.50** per million text tokens and output
**$9.00** per million audio tokens **through 31 December 2026**; from **1 January 2027, $1.00 and
$18.00** (the page says $0.00225, then $0.0045, per 10 s of audio). Audio is 25 tokens per second.
No separate charge for designed voices is listed. The free tier exists, but its data is used to
improve Google's products, so Soro uses the paid tier only. At 2027 prices a 2.5 s sentence clip
costs about $0.0011 and a unit of about 300 clips about $0.35; the $5 monthly cap (fails closed)
still applies on top of the maintainer's Google spend cap. Prices are data in
`ai/config/tts-providers.json`.

**First paid calls (2026-12-05)**: 17 calls through `soro tts smoke`, $0.0294065 in all, costed
from the `usage` each response reported (for example "ọkọ" in Tola's voice: 4 text tokens, 21 audio
tokens, $0.000191). A one-word clip costs about $0.0002 to $0.0003; the 41-word reference script about
$0.005 (about 22 s of audio). The real response has no `id`, no `user_input` step and no
`sample_rate` on the audio, and reports audio tokens in `output_tokens_by_modality`. The project's
Tier 1 limit is **10 requests a minute**.

**No style; generateContent (the maintainer, 2026-12-05)**: with a style prompt, Tola and Kẹ́mi
used a Yoruba accent in their English. With an empty style, the maintainer confirmed in AI Studio
that all three voices have the right English accent and pass the tone test. The adapter now sends
exactly what AI Studio's "Get code" sends: `generateContent` on v1beta, the text alone,
`temperature` 1 (the reference says temperature is ignored on Gemini 3.6 Flash and newer; it is
sent to match), `responseModalities: ["AUDIO"]` and the voice ID in
`speechConfig.voiceConfig.voice`. The repeat smoke run (27 calls, $0.0239475) confirmed the field;
the audio came back as `audio/wav` (24 kHz, 16-bit mono). The design descriptions in
docs/audio/voice-characters.md are the intent: the voices were made from Gemini-enhanced versions,
so the reference clips are the authoritative record of each voice.

**Pronunciation of target-language clips (the maintainer, 2026-12-26; T300, T301)**: a word spoken
alone gives the model little context, and the 2026-12-05 smoke run's words in "Ọ̀rọ̀ náà ni: …"
were the better reference. So each learning-item form is spoken inside a per-language
`carrierPhrase` with a pause before the word, and everything before the word is trimmed at the
pause (the last silent stretch of at least 200 ms in 10 ms frame energy, 30 dB under the loudest
frame), keeping 40 ms of the pause and fading in over 10 ms; the cut is recorded in provenance. No
clear pause means no trimmed clip: it fails safely and goes to review. Sentences already carry
context and are spoken whole. An optional pronunciation-only `lessonStyle` is sent only with
target-language lesson clips, never with base-language lines, because a style on English lines
gave the voices a Yoruba accent (2026-12-05). The Gemini docs describe style as natural language in
the prompt, and `speechConfig.languageCode` as optional (the model detects the language when it is
absent); whether it accepts a Yoruba code is checked by T301 before it is ever set. `temperature`
and `takes` are per language. The text gate refuses anything but the approved, NFC form with the
profile's marks before a call.

**T301 results (2026-12-26; 72 calls, $0.143007)**: in soro-content
`evals/tts/yo/pronunciation-2026-12-26/`. (1) The Gemini API **accepted**
`speechConfig.languageCode: "yo-NG"` (HTTP 200 for all 18 variant D calls); whether it helps is for
the listening check. (2) Sent as a line before the text, the **lesson style was read aloud**: B, C
and D clips are 9–13 s where A's are 1–2 s (for example "Ẹ káàárọ̀ mà." in Tola's voice: 30 audio
tokens in A, 231 in B). The trimmed B–D word clips still start at the last pause before the word,
but B–D sentences include the spoken instruction. No language sets `lessonStyle` until a format
that is not spoken is found. **Resolved (the maintainer, 2026-12-26)**: variant A passed every
check for all three voices and is the Yoruba default and the default for new languages; B–D are
not re-run. Google's speech-generation guide says Gemini 3.8 TTS treats the text "strictly as a
verbatim transcript" and puts styling in a `speech_metadata` annotation on the Interactions API,
which `generateContent` lacks; so a `lessonStyle` is sent only there. A clip longer than 2 s plus
0.2 s a letter is flagged (`CLIP_TOO_LONG`): in T301 the longest clean clip was 0.56 of that
limit and the shortest with spoken style 1.98 times it. (3) The carrier trim found a clear pause in 71 of 72 word clips
(including all of B–D); Bísí's "ọkọ" in A had none and failed safely. Pauses were 0.25–0.65 s.

**Supersedes** the 2026-11-29 table above for Google: the provider is now the Gemini API (not
Cloud Text-to-Speech), with designed voices, not an English prebuilt voice with an accent prompt.

### R-01 results (2026-11-28, T012)

- **SDK pinned**: Expo SDK 58 (`expo ~58.1.0`, React Native 0.88.1, React 19.3.0) in
  `frontend/package.json`. Per docs.expo.dev/versions/latest, SDK 58 supports **Android 7+** and
  **iOS 16.4+**, and builds need Xcode 26.4+ and Node 22.13+.
- **Scaffold**: a blank TypeScript app with the planned modules, installed with `expo install` so
  their versions match the SDK. `expo-doctor` passes 18/18 checks, and
  `expo export --platform android` produces a 1.5 MB Hermes bytecode bundle.
- **TypeScript**: the SDK 58 template and `expo-doctor` expect TypeScript ~6.0.3. Decided
  2026-11-28: the whole repository uses TypeScript ~6.0.3 (plan amended).
- **Expo Go or development build** (from each module's SDK 58 reference page):

  | Module or feature | Expo Go? | Notes |
  |---|---|---|
  | expo-router, expo-file-system, expo-audio, expo-image, expo-localization | Yes | "Included in Expo Go". |
  | expo-sqlite | Yes | SQLCipher is not supported in Expo Go (not planned). |
| expo-network (added in Phase 4, T077/T080) | Yes | "Included in Expo Go" (SDK 58 reference, checked 2026-11-29). Phase 4 needs no development build: the `File.open()`/`FileHandle` API and `Paths.availableDiskSpace` are part of expo-file-system, also included. |
  | expo-secure-store | Yes | `requireAuthentication` is not supported in Expo Go (not planned). |
  | expo-apple-authentication | Yes, iOS only | Testable in Expo Go on iOS. Android uses the web flow. |
  | Google sign-in | **No** | Expo's guide says these libraries need custom native code and a development build. |
  | Crash reporting (Sentry) | Not stated | Expo's Sentry guide does not mention Expo Go. Plan on a development build, and confirm in R-09. |
  | Platform speech recognition (`expo-speech-recognition`) | **No** (development build) | Its README lists versions only up to SDK 57. Confirm SDK 58 support in R-05a. |

  So the core lesson loop (User Stories 1, 2 and 4) can be developed in Expo Go. Crash reporting
  and speaking need an `expo-dev-client` development build. Google sign-in uses Supabase's
  browser flow, which is expected to work in Expo Go (see "R-02 additions"); only a native Google
  sign-in would need a development build.
- **iPhone 15 run in Expo Go (2026-11-28)**: passed. `frontend/App.tsx` is a self-check screen
  (replaced in T038). It reported SDK 58.0.0 and **6/6 checks passed**: expo-sqlite (in-memory
  query), expo-secure-store (set/get/delete), expo-file-system (write, read and delete of a
  Yoruba string in documents), expo-localization, expo-audio (player created and released) and
  Hermes NFC (ọ + U+0301 composes). expo-image rendered a local asset. The iOS and Expo Go
  versions were not recorded.
- **How to run it in Expo Go**:
  - Start with `npx expo start --go`. Because `expo-dev-client` is installed, plain `expo start`
    targets a development build. Since 2026-11-29 the `start`, `start:dev`, `ios` and `android`
    scripts pass `--go`; `start:dev` also rebuilds and bundles the dev seed (checked by exporting
    the iOS bundle: the dev bundle carries the seed, the production one does not).
  - Scanning the QR code with the Camera opened a Safari redirect, which then failed: "You need to
    be signed in to Expo Go and Expo CLI". There are two fixes:
    - sign in to the same free Expo account with `npx expo login` and in Expo Go;
    - or run `npx expo start --go --offline` and enter `exp://<LAN IP>:8081` manually in Expo Go.

    Which fix was used was not recorded. Contributors need one of the two.
- **Later**: a development build needs a paid Apple Developer Program membership, and Xcode 26.4+
  or EAS Build. That cost will be flagged when it is needed.

### R-02 results (2026-11-28, T011)

Run against a hosted Supabase project in London (eu-west-2), with `@supabase/supabase-js` 2.119.2
and custom SMTP (see R-03 notes). The prototype is `spikes/r02-supabase-linking/`. Every step was
run once; all 17 checks passed.

| Step | Checks | Result |
|---|---|---|
| Anonymous sign-in, then a progress row | the user is anonymous; RLS lets it insert and read its own row | PASS |
| Link an email with `updateUser({ email })`, then `verifyOtp({ type: 'email_change' })` | the code is accepted; **the `user.id` is unchanged**; the user is no longer anonymous; the email is set; the anonymous progress is still readable | PASS |
| A second anonymous user signs in to the now-existing account (`signInWithOtp`, `shouldCreateUser: false`, then `verifyOtp({ type: 'email' })`) | the session switches to the existing account's `user.id`; that account still sees its own progress; the second anonymous user's rows are **not** visible | PASS |
| Google `linkIdentity()` | — | **UNTESTED** (deferred by the developer) |
| Apple `linkIdentity()` | — | **UNTESTED**: needs an Apple Developer account (App ID, Services ID, signing key) |

Findings:

- **The reported email-code bug ([supabase#25787](https://github.com/supabase/supabase/issues/25787))
  did not reproduce.** Converting an anonymous user to an email-code account keeps the same
  `user.id` and its data.
- **Signing in to an existing account does not carry anonymous progress over**, as expected. The
  merge flow is: before switching sessions the client keeps its anonymous op-log; after sign-in
  it pushes the op-log to the new session; the server merges it with the A8 rules
  (`merge-anonymous`, T095); then a service-role function deletes the anonymous user, which
  otherwise stays behind as an orphan.
- **Table privileges must be granted explicitly.** On this project, RLS policies alone gave
  "permission denied for table" until `grant select, insert … to authenticated` was run. Every
  backend migration must grant the API roles only the privileges each table needs, alongside its
  RLS policies. This is also the safer default.
- Anonymous users use the `authenticated` role, so policies that must exclude them need to check
  the `is_anonymous` JWT claim.

**Decision**: A3 (Supabase) is **confirmed** for anonymous identity, email-code linking and the
existing-account merge path. No workaround is needed. Google and Apple linking remain a risk for
accounts (User Story 5). The spike's `oauth-link` step must be run for Google, and for Apple once
the Apple Developer membership exists, before T094 starts. If either fails, revisit the workaround
options above.

### R-03 notes (2026-11-28, from the R-02 spike)

- **Email delivery**: the spike uses custom SMTP through Resend's free tier
  (`smtp.resend.com`, port 465, username `resend`, an API key as the password), with the test
  sender `onboarding@resend.dev`. That sender only delivers to the Resend account owner's
  address, so it is suitable for the spike only. **Production needs** a verified sending domain,
  a check that the provider's processing region and terms meet the UK/EU data rule, and a review
  of Resend against other providers.
- The first send failed with "Error sending email change email". **The cause is unconfirmed**: the
  Resend log was not checked. The failure went away after the SMTP username and API key were
  re-entered.
- **Code format**: this project issued **8-digit** numeric codes, not the 6 digits the Supabase
  docs describe. The spec's assumption ("numeric and short enough to type easily") still holds,
  but the app's code field must accept the configured length rather than assume 6.
- **Expiry**: Supabase's default is 1 hour. The spec assumes 10 minutes, so set
  *Authentication → Sign In / Providers → Email → Email OTP expiration* to 600 seconds. This
  setting also governs the other email links.
- **Still open**: the per-code attempt limit (5 wrong attempts) and the request limit (5 codes per
  hour per learner) were not tested. Supabase enforces at most one code request per 60 seconds
  and project-wide email rate limits; per-learner limits may need custom enforcement.

### R-02 additions (2026-11-29, T094)

- **T094 is built against mocks and stays open.** `frontend/src/identity/oauth.ts` implements
  Google (Supabase's browser OAuth flow: `linkIdentity` / `signInWithOAuth` with
  `skipBrowserRedirect`, `expo-web-browser` `openAuthSessionAsync`, then
  `exchangeCodeForSession`) and Apple (`expo-apple-authentication`, then `linkIdentity` /
  `signInWithIdToken` with a hashed nonce). Both are hidden in the app until their check passes:
  `SORO_OAUTH_PROVIDERS` (for example `google`) sets `extra.oauthProviders`, empty by default.
- **Google in Expo Go: expected to work, not yet verified.** The browser flow needs no native
  module. Google only ever redirects to Supabase's own `https://<ref>.supabase.co/auth/v1/callback`;
  Supabase then redirects to the app's `redirectTo`, which in Expo Go is an `exp://…/--/auth-callback`
  URL (`Linking.createURL`). On iOS `openAuthSessionAsync` uses `ASWebAuthenticationSession`, which
  captures the redirect by its scheme, and Expo Go owns `exp://`. Expo's warning that Expo Go cannot
  test OAuth applies to flows where the provider itself must accept the app's custom-scheme
  redirect (for example `expo-auth-session` with Google directly), which is not the case here.
  The local config allows `exp://**` and `soro://auth-callback` (`additional_redirect_urls`); the
  hosted project needs the same in **Authentication → URL Configuration**. Native Google sign-in
  (`@react-native-google-signin`, ID token) would need a development build, so it is not used.
- **Apple is required before iOS release.** App Store Review Guideline 4.8 (Login Services)
  requires an app that offers a third-party or social login, such as Google, to also offer an
  equivalent privacy-focused login option. Sign in with Apple is the option Apple accepts without
  argument, so Soro offers it alongside Google. It needs the paid Apple Developer Program, which
  iOS release needs anyway (a development or store build). If Google were dropped, email codes
  alone (Soro's own account system) would not trigger 4.8.
- **Free setup for the Google check** (the developer, about 20 minutes):
  1. Google Cloud Console (free): create a project; **OAuth consent screen** → External, leave it
     in *Testing* and add your own Google account as a test user (no verification needed).
  2. **Credentials → Create OAuth client ID** → type **Web application**; authorised redirect URI
     `https://<project-ref>.supabase.co/auth/v1/callback`.
  3. Supabase dashboard → **Authentication → Sign In / Providers → Google**: enable, paste the
     client ID and secret. Check **Allow manual linking** is on.
  4. **Authentication → URL Configuration → Redirect URLs**: add `http://localhost:3000/callback`
     (the spike), `exp://**` (Expo Go) and `soro://auth-callback` (later builds).
  5. Run the spike: `cd spikes/r02-supabase-linking && pnpm spike oauth-link google`, and record the
     result above.
  6. In the app: start Expo with `SORO_OAUTH_PROVIDERS=google` and the backend variables, then on
     the iPhone 15 in Expo Go use Settings → Account → Create an account → Continue with Google.
     If both pass, tick T094 for Google; Apple waits for the membership.

### R-03 results (2026-11-29, T089)

| Setting | Spec | Where | Value |
|---|---|---|---|
| Code length | short, numeric | `auth.email.otp_length` (6 to 10); hosted: Email provider settings | 6 locally; the hosted project issued 8. The app and the deletion page accept 6 to 10 digits. |
| Code expiry | 10 minutes | `auth.email.otp_expiry` | 600 s, locally and on the hosted project (Email OTP expiration). |
| Wrong attempts per code | 5 | **custom** | Supabase has no per-code attempt limit. The `email-code` and `web-deletion` functions record wrong codes in `email_code_events` and lock the latest code after 5 (`email_code_locked`). |
| Codes per learner per hour | 5 | **custom** | Supabase only limits one code per 60 s per user (`max_frequency`) and email sends project-wide. `email_code_take_request` allows 5 per address per hour and returns the wait (`RATE_LIMITED`, `retryAfterSeconds`; FR-043). |
| Project-wide email sends | – | `auth.rate_limit.email_sent` | 30 per hour (needs custom SMTP; the built-in sender allows 2). |
| Counter privacy | – | decided 2026-11-29 | Counters are keyed by an HMAC-SHA-256 of the normalised address (`EMAIL_HASH_KEY` secret), never the address; rows are deleted after 24 hours by `pg_cron` (`email-code-events-prune`, hourly). |
| Email confirmations | – | `enable_confirmations` | **On**: with it off, `updateUser({email})` sets the address with no code. `double_confirm_changes` off: an anonymous learner has no old address. |
| Templates | codes, not links | `supabase/templates/*.html` | `{{ .Token }}` only. The hosted project needs the same templates. |
| `pg_cron` | retention jobs | extension | Available on every plan, including free (Supabase Cron); used since 0003. |
| Edge Function region | UK/EU | per request | **Pinned to London** (decided 2026-11-29): the app and the CLI send `x-region: eu-west-2` on every function call; the deletion page uses `?forceFunctionRegion=eu-west-2`, which needs no CORS change. Enforced by `tools/tests/function-region.test.ts`. A pinned region does not fail over during a regional outage. |
| SMTP | UK/EU processing | custom SMTP | Spike used Resend's free tier (see R-03 notes). **Deferred to T226**: a verified sending domain and a provider whose processing region and terms meet the UK/EU rule. |

### R-07 results (2026-11-29, T091; from documentation, on-device runs pending)

| Platform | Store | Uninstall then reinstall | New device | Notes |
|---|---|---|---|---|
| iOS 16.4 to current | Keychain (`expo-secure-store`, `AFTER_FIRST_UNLOCK`) | **Kept** (same bundle ID and team) | Restored from an encrypted iCloud or computer backup, because the item is not `ThisDeviceOnly` | Expo documents this as expected Keychain behaviour; Apple DTS confirmed it for iOS 17.5 (2024). An iOS 10.3 beta that deleted items on uninstall was reverted. Lost on erase without a backup. |
| Android 7 to current | Keystore (`expo-secure-store`) | **Lost**: the app's Keystore keys are deleted on uninstall | Lost | `expo-secure-store` excludes its data from Auto Backup by default, because restored data could not be decrypted. |
| Android with Google Play services | Google Block Store | Kept (same device) | Kept when the new device is set up from the old one or a Google backup | Needs a native module, so a development build. Not available without Play services. |
| Android without Play services | – | Lost | Lost | No supported mechanism. |

**Decision** (the developer, 2026-11-29): `reinstallSafe` is a platform flag
(`platformReinstallSafe`, `frontend/src/identity/bootstrap.ts`): **true on iOS**, **false on
Android at launch**, so Android learners see the at-risk notice (FR-041). Block Store is revisited
at T158. **Pending**: the probe in `spikes/r07-reinstall/` on the iPhone 15 (Expo Go, free: tests
Expo Go's reinstall) and on a Soro development or TestFlight build once the Apple Developer
membership exists.

### R-17 results (2026-11-29, T099)

- **Hosting** (decided by the developer): GitHub Pages from this public repository, free.
  `.github/workflows/deletion-page.yml` publishes `backend/deletion-page/` on pushes to `main`
  that touch it, filling in the backend address from the `SORO_BACKEND_URL` repository variable.
  GitHub Pages is served from GitHub's global CDN; the page stores and processes nothing itself.
  All data handling happens in the `web-deletion` function and the London database.
- **The page**: static, no cookies, analytics, third-party fonts or scripts; a Content Security
  Policy allows only its own files and the backend. It explains the steps, what is deleted and
  what is kept (an anonymised record that a deletion happened, and the hashed rate-limit counters
  for 24 hours), as Google Play requires.
- **Ownership check**: an email code from Supabase Auth (`signInWithOtp` with
  `shouldCreateUser: false`). The answer to a code request is the same whether or not the address
  has an account. Rate limits are the same per-address counters as the app (R-03).
- **To deploy** (T226, with the production backend): set the `SORO_BACKEND_URL` repository variable; in the
  repository's Settings → Pages choose *GitHub Actions* as the source; set the function's
  `WEB_DELETION_ORIGIN` secret to `https://<owner>.github.io`; deploy `web-deletion`; then put
  the page URL in the Play Console's data-deletion field.

### R-04 results (2026-11-28, T010)

- **Hermes version tested**: Expo SDK 58 uses React Native 0.88.1, which depends on
  `hermes-compiler` 260318099.0.5. That npm package contains only the compiler, and the newest
  prebuilt Hermes CLI on GitHub (v0.13.0, 2024) is far older. So the harness builds the `hermes`
  CLI from source at the matching tag, `hermes-v260318099.0.5`
  (`engine/tests/hermes/build-hermes.sh`).
- **Harness**: `pnpm test:hermes` (`engine/tests/hermes/run.ts`) bundles every engine test file
  with esbuild, swaps `vitest` for a small compatible shim (`vitest-shim.ts`), runs the bundle in
  Hermes and fails on any failed test or crash. The same files also run in Node under Vitest.
  This was checked with deliberately failing tests and a file that throws at load time.
- **Result on macOS (Apple CoreFoundation backend)**: all 33 checks in
  `engine/tests/hermes/platform-normalize.test.ts` pass in both Hermes and Node. They cover NFC
  composition (ẹ, ọ, ṣ, é); ọ́, ẹ̀ and ọ̄, which have no precomposed form; canonical reordering when
  the tone mark is typed before the underdot; syllabic nasals ń, ǹ, ḿ and m̀; upper case; whole
  phrases; NFD; `RangeError` for an unknown form; case mapping of Ọ, Ẹ, Ṣ and Ọ́; and fast-check
  properties (NFC idempotence, NFC∘NFD = NFC, NFD∘NFC = NFD).
- **Why Android is still open**: Hermes picks its Unicode implementation at build time.
  - Apple platforms (iOS and the macOS CLI) use `PlatformUnicodeCF.cpp`, which calls
    CoreFoundation. The CLI result therefore stands for iOS's backend.
  - Android uses `PlatformUnicodeJava.cpp`, which calls `java.text.Normalizer` through JNI. That
    path cannot run in the CLI.
  - A `HERMES_UNICODE_LITE` build uses `PlatformUnicodeLite.cpp`, where `normalize()` and case
    conversion are unimplemented stubs that **silently return the input unchanged**. React Native
    app builds are not expected to use Lite, but nothing stops a misconfigured build from doing so.
- **Decided next steps** (2026-11-28):
  1. **Android is deferred** to the pre-release Android check (T158): the harness bundles run
     inside the app on a borrowed real Android device. The harness bundles are plain scripts, so
     a debug screen can evaluate them and show the results.
  2. **Engine start-up self-check** (T154–T156): the engine checks that known decomposed Yoruba
     strings normalise to their composed forms. If not, validation returns `ENGINE_UNAVAILABLE`
     and the app shows an error instead of grading. It never mis-grades silently.
  3. **Fallback**: if Android normalisation proves faulty, use a pure-JS NFC implementation,
     vendored into `engine/src/normalize/` as plain ECMAScript so the engine keeps its
     dependency rule (A2).
  4. **CI**: `pnpm test:hermes` runs when `engine/` changes, with the Hermes build cached
     (T153). On Linux it exercises Hermes's ICU backend, not the device backends.
- **Extra data point, Linux CI (2026-11-28)**: on the first run of `.github/workflows/hermes.yml`
  (PR #1, `ubuntu-latest`), Hermes was built from `hermes-v260318099.0.5` with ICU. All 33 checks
  in `platform-normalize.test.ts` passed. This covers **only the Linux (ICU) backend**. The iOS
  (CoreFoundation) result stands as recorded above, and Android (Java) is still deferred to T158.

### R-06 results (2026-11-29, T069)

- **`expo-file-system` 58.0.15 cannot resume after the app is killed.** The SDK 58 API has
  `File.downloadFileAsync` (no resume) and `DownloadTask` with `pauseAsync()`/`resumeAsync()` and
  a persistable `DownloadPauseState`, but that state exists only after an explicit pause, and its
  own documentation says the JS task "is not restored if the app is terminated or relaunched".
  The legacy `createDownloadResumable` has the same limit (resume data comes from `pause`). A
  force-quit or crash at 50% would therefore restart from zero (fails SC-020).
- **Decision**: the pack manager (T077) downloads each file with its own HTTP Range requests in
  64 KB chunks, appending each chunk to `packs/.staging/<pack>@<version>/<file>` as it arrives.
  On relaunch it resumes each file from its size on disk. At most the one chunk in flight when the
  app dies is lost; it never reached the disk, so no byte that has *arrived* is fetched again
  (SC-020). A finished file whose SHA-256 does not match the manifest is deleted and fetched again
  (contracts/lesson-pack.md rule 2). Files already present with a matching hash are never
  fetched (FR-060). The chunk transport is plain `fetch` plus `File.open(FileMode.Append)`, so it
  does not depend on platform resume data.
- **Supabase Storage honours Range** (local stack, storage-api from Supabase CLI 3.4.0, through a
  signed URL with a 300 s TTL as the `pack-download-url` function issues): a full GET returns 200
  with `Accept-Ranges: bytes`; `bytes=0-99` returns 206 with `Content-Range: bytes 0-99/3145728`;
  an open-ended range returns 206; a range past the end returns 416.
- **Kill test** (`spikes/r06-resumable-download/run.mjs`): a 3 MB object; the downloader was
  `SIGKILL`ed at 1,572,864 bytes and relaunched; the two runs received 3,145,728 bytes in total,
  so **0 bytes were fetched twice**, and the SHA-256 matched.
- **Still to check**: the hosted project's CDN (re-run the spike against it once it exists), and a
  real force-quit on the iPhone 15 during a download (Maestro `us4-resume-download.yaml` and the
  manual check in `docs/launch/device-checks.md`). Signed URLs expire after 300 s, so a resumed
  download asks `pack-download-url` for fresh URLs; the manager does this on every resume.

### R-08 results (2026-11-29, T105; from the module source, listening test pending)

- **Pitch correction: supported on both platforms by `expo-audio` 58.0.12** (read from the
  installed module's native source).
  - **iOS**: `setPlaybackRate(rate, quality)` sets the player item's `audioTimePitchAlgorithm`.
    `shouldCorrectPitch` defaults to true, and the algorithm defaults to `.timeDomain`; passing
    `'high'` selects `.spectral`, Apple's highest-quality setting for speech. With pitch
    correction off it falls back to `.varispeed` (pitch drops with the rate). The rate range is
    0 to 2.
  - **Android**: `setPlaybackRate` sets ExoPlayer `PlaybackParameters(rate, pitch)` with pitch
    1.0 while `preservesPitch` is true, which is the default. The rate range is 0.1 to 2. There is
    no quality setting.
  - **Decision**: slow playback is rate **0.7** with `shouldCorrectPitch = true` and quality
    `'high'` (`frontend/src/lesson/audio.ts`). **No pre-rendered slow files**:
    `tools/src/commands/pack-build.ts` is unchanged, so packs carry one file per clip.
- **Playback speed (2026-12-28, T304; FR-107)**: normal play is the learner's speed (0.75, 0.9 or 1;
  0.9 by default) through the same `setPlaybackRate(rate, 'high')`, so pitch is kept. Slow play is
  about 0.7 of that speed, rounded up to 0.05 and never below 0.6: 0.6, 0.65 and 0.7. No extra files in packs.
- **Size (measured locally)**: a 2.32 s speech clip (macOS `say`) encoded with `afconvert` as
  AAC-LC, mono, 48 kbps, `.m4a`, is 19,123 bytes, about **8.2 KB/s** including the container
  (`afconvert` kept the source's 22.05 kHz rate rather than the planned 24 kHz). That is above the
  6 KB/s audio-only figure in A12, because a short clip carries a fixed `.m4a` header. Reworked
  budget: about 25 clips × 2.5 s × 8.2 KB/s ≈ **510 KB** of audio, so about 0.8 MB per lesson with
  images and JSON, still well under the 3 MB limit (and the 2.5 MB warning).
- **Pending** (needs people or content that does not exist yet):
  - **Native-speaker listening test**: normal play at 0.9× and 0.75×, and slow mode at 0.7×, 0.65×
    and 0.6× (T304), on the iPhone 15's speaker and
    headphones, rated for intelligibility and naturalness, including tone. It needs approved
    Yoruba audio, which waits on R-13 (AI text-to-speech only; decided 2026-11-29).
  - **A real lesson's size**: measured on the first real 15-exercise lesson pack once its audio
    is approved.
  - **Android**: playback at 0.7× on an emulator in CI is checked by the US2 Maestro flow
    (`frontend/tests/e2e/us2-listening.yaml`); a real Android device is heard at T158.
  - The recording format for speech checking belongs to US3 (T111 onwards).
- If the listening test finds `.timeDomain`/`.spectral` or ExoPlayer's time-stretch unnatural
  for tone, the fallback stays as A12 describes: pre-rendered slow files (about 1.4× the audio
  size) built by `soro pack build`.

### R-11 results (2026-11-28, T039)

- **Hermes `Intl` in Expo SDK 58**: from the Hermes source at the pinned tag
  (`hermes-v260318099.0.5`, `lib/VM/JSLib/Intl.cpp`), Hermes defines `Intl.Collator`,
  `Intl.DateTimeFormat`, `Intl.NumberFormat` and `Intl.getCanonicalLocales`, and nothing else.
  **`Intl.PluralRules` and `Intl.Locale` are missing**, so ICU plurals need a polyfill whichever
  library is used.
- **Polyfill**: `@formatjs/intl-pluralrules` (with per-locale plural data, about 0.5 KB gzip per
  locale) is enough on its own. It does not need the `Intl.Locale` polyfill (240 KB minified),
  and `Intl.getCanonicalLocales` is native. The app imports `polyfill.js`, which installs only
  when `Intl.PluralRules` is missing.
- **Bundle cost** (esbuild, minified / gzip, the same plural-and-interpolation message):

  | Option | Library | Plus the PluralRules polyfill (en) |
  |---|---|---|
  | i18next + i18next-icu + react-i18next | 98.8 KB / 31.6 KB | +65 KB / +23.7 KB |
  | FormatJS `react-intl` | 51.8 KB / 15.2 KB | +65 KB / +23.7 KB |

- **Hermes demo**: `intl-messageformat` with the polyfill formats
  `{count, plural, one {# lesson} other {# lessons}} for {name}` correctly ("1 lesson for A",
  "5 lessons for B") in the Hermes CLI built by the R-04 harness. The CLI is built without
  `Intl`, so the demo supplied a minimal `Intl.NumberFormat` stand-in; the app's Hermes has the
  real one.
- **Decision**: **FormatJS `react-intl`**. It is about half the size, ICU MessageFormat is its
  native format (the locale files are ICU anyway), and the locale lint (T040) uses the same
  FormatJS parser. i18next's extra features (namespaces, lazy loading, backends) are not needed
  (Principle VIII). Set up in `frontend/src/i18n/index.ts`; locale files are flattened to
  `<file>.<key>` message IDs, and keys are type-checked against the English files.
- **Whole-app bundle** after T038–T047: `expo export --platform ios` gives a 3.6 MB Hermes bytecode
  bundle (R-01's blank app was 1.5 MB on Android), and `expo-doctor` passes 18/18.
- **Still to confirm on the developer's iPhone 15** (Expo Go): that a plural message renders on
  the home screen in the real app. This is a manual check, not yet done.

### Sources consulted for this research (2026-11-28)

- Expo SDK reference and support table:
  [docs.expo.dev/versions/latest](https://docs.expo.dev/versions/latest/) and
  [v57.0.0](https://docs.expo.dev/versions/v57.0.0); Superwall's Expo guide
  ([superwall.com](https://superwall.com/docs/installation-via-expo)).
- Supabase anonymous sign-in and linking:
  [auth-anonymous](https://supabase.com/docs/guides/auth/auth-anonymous),
  [identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking), and the reported
  email-code issue [supabase/supabase#25787](https://github.com/supabase/supabase/issues/25787).
- NDPA and GAID on cross-border transfer:
  [IAPP](https://iapp.org/news/a/from-principles-to-practice-operationalizing-nigerias-data-protection-act-through-the-gaid),
  [Legal500](https://www.legal500.com/developments/thought-leadership/cross-border-data-transfers-an-overview-of-legal-requirements-and-compliance-mechanisms-in-nigeria/),
  [DLA Piper](https://privacymatters.dlapiper.com/2025/06/nigeria-ndpc-issues-gaid-key-compliance-insights/),
  and the [NDPC GAID PDF](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf).
  These are secondary summaries. R-14 requires reading the primary text and getting legal advice.
- Curriculum (research A20): the Council of Europe's CEFR Companion Volume (2020), on the
  Council of Europe's CEFR pages ([coe.int/lang-cefr](https://www.coe.int/en/web/common-european-framework-reference-languages));
  the open-spaced-repetition FSRS project ([github.com/open-spaced-repetition](https://github.com/open-spaced-repetition));
  Duolingo's half-life regression code ([github.com/duolingo/halflife-regression](https://github.com/duolingo/halflife-regression)).
  Their terms are as reported (2026-11-29) and have **not** been verified here; R-19 confirms them.
- Yoruba resources (research A19, R-19): the licence statements recorded for Yankari,
  ÌròyìnSpeech, yoruba-g2p and Wiktionary are as reported to the project (2026-11-28). They have
  **not** been verified here. R-19 must confirm each one from its primary source before use.
