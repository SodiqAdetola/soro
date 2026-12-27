# Quickstart: Validating the Core Learning Loop

This guide lists runnable checks that prove the feature works. It points to the
[contracts](./contracts/) and the [data model](./data-model.md) rather than repeating them.

## Prerequisites

- Node 24 LTS, pnpm 9+, and Docker (for the local Supabase stack).
- The Supabase CLI. Expo Go for quick device runs, and an Expo development build (local or EAS)
  for native features Expo Go cannot run, such as speech recognition, Google sign-in and crash
  reporting.
- Maestro CLI, an Android emulator, and an iOS simulator (16.4+).
- The developer's iPhone 15, used for all manual and release checks (Expo Go first; a development
  build needs a paid Apple Developer Program membership). Before any Android release, a local
  Android emulator and a borrowed real Android device (T158).
- AI provider keys are **not** needed for any step except the optional evals.

## Setup

```bash
pnpm install
supabase start                 # local Postgres, Auth, Storage, Edge Functions
pnpm --filter backend db:reset # migrations + RLS + seed (synthetic + Yoruba sample course)
pnpm soro pack build --course yo-from-en --env local && pnpm soro content verify
pnpm --filter @soro/frontend start:dev   # Expo Go, with the dev fixture course seeded
```

`start:dev` regenerates the theme, rebuilds the dev pack seed (`dev-seed`) and starts Metro in
Expo Go mode (`--go`) with `SORO_APP_VARIANT=dev`, so the fixture course installs on first launch
in Expo Go. `start` is the same without the seed. `start:devclient` is for a development build,
once one exists (Apple Developer Program). The variant is read when Metro starts, so restart it
after switching between `start` and `start:dev`, and clear Expo Go's data for the app (or delete
and reopen it) to seed a fresh install.

## Automated gates (the same checks run in CI on every pull request)

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm a11y && pnpm soro content verify
```

| Check | What passing proves |
|---|---|
| `engine` Vitest + fast-check | NFC idempotence; classification identical for NFC and NFD; merge laws; completions never decrease (SC-003, SC-006, SC-011) |
| `engine` synthetic-language suite | No Yoruba-specific logic (FR-050, FR-051) |
| `backend` pgTAP | RLS: learners see only their own rows; reviewers can only decide on assigned items; deletion cascades (SC-015) |
| `ai` fixture tests | Provider adapters + schema validation, with zero live calls |
| `content verify` | Every item in every pack is approved with an approval record valid under the policy in force when it was approved, signed and NFC, and every pack is ≤ 3 MB (SC-004, SC-021) |
| `content-schema` approval-policy suite and `backend` pgTAP approval tests | `auto_with_audit` cannot be enabled without evidence; audited disagreement reverts to `shadow`; approved items stay approved (SC-022) |
| `tools` synthetic-bundle e2e | The `zz-synthetic` bundle and a freshly scaffolded bundle each run a lesson, a validation run and a pack build with no code changes (SC-023) |
| `soro policy lint`, `soro language export --check` | Bundles are valid, change logs are append-only, every `auto_with_audit` entry carries evidence meeting its bar, every content type in use is declared, and the backend's language export is current. These checks use the repository only; backend drift is reported by the `policy-drift` job as a GitHub issue. |
| `content-schema` curriculum suite and `tools` pack-build tests | A lesson that uses a learning item before its introduction, or introduces it before its prerequisites, is rejected for the Yoruba fixture and for `zz-synthetic`; conforming courses pass (FR-071, SC-024) |
| `engine` per-item outcome suite | Every answer attempt carries one outcome per practised learning item, identical for NFC and NFD input (FR-073, SC-025) |
| `content-schema` unit-shape and `engine` pools suites, `tools` generate and speaking-off e2e | Every unit has a review node, every section a section review node, every later section a jump-ahead test; pools introduce nothing and keep to their limits; planned recycling reaches 30% per core lesson; every unit works with speaking off; the weak-item order and selection are deterministic (FR-093 to FR-096, FR-102 to FR-104, SC-032, SC-034, SC-037) |
| `engine` score suite, `frontend` review, score, milestone, jump-ahead and restore tests | The score never decreases and is the same on every device; reviews never download; a jump-ahead pass completes earlier units with no invented outcomes; completed units' packs are kept and restored (FR-100 to FR-102, FR-105, SC-033, SC-038) |
| `backend` pgTAP problem reports, `frontend` report tests, `tools` spot-check tests | A report holds only what the sheet showed and nothing that links it to a sender; caps keyed to no one; spot checks cover every item, sentence and clip of a unit before release (FR-097, FR-098, SC-035, SC-036) |
| a11y lint + token contrast | Labels, roles, contrast, no colour-only states (SC-009, partial) |
| `soro theme generate --check`, `soro/no-raw-colors` lint, `soro a11y contrast`, frontend screen tests | The theme module matches `docs/design/tokens.json`; no raw colours or primitives in UI code; every semantic pair passes AA in every theme; every screen renders in both themes inside iPhone 15 safe-area insets, and a theme change keeps lesson state (FR-075 to FR-077, SC-026 to SC-028) |

## End-to-end scenarios (Maestro, run nightly or on demand)

Flows are deterministic (decided 2026-12-05; T145): each starts from a fresh install with a seeded
test history, so review and jump-ahead queues are the same every run, and answers use test-only
correctness markers (`option-correct`) that exist in dev and test builds only. A test checks that
release builds never contain them.

| # | Flow | Expected outcome | Spec |
|---|---|---|---|
| 1 | First launch → age screen with a UK DOB of 20 years ago → first lesson | Admitted. The first exercise appears within 60 s, with no sign-up. | US5-1, SC-012 |
| 2 | First launch with region GB and DOB 12 years ago; then a fresh install with region FR (not a launch market) | Both are blocked by a neutral message that shows no cutoff. Relaunch: still blocked. | FR-044, SC-017 |
| 3 | Lesson with "omo" typed for "Ọmọ"; "ọkọ́" (wrong tone) typed for "ọkọ̀"; a word-bank tile placed with the wrong tone (strict by default) | Accepted with an underdot note; then accepted with a tone note (typed answers never require marks; constitution v3.0.0, 2026-12-04); then incorrect for the tile. The correct forms are shown each time. | US1-2, US1-3, FR-017 |
| 4 | Answer wrong, then finish the lesson | The exercise reappears; the next lesson unlocks | US1-5, US1-6 |
| 5 | Download a unit → airplane mode → complete 2 lessons → force-quit mid-lesson → resume → reconnect | Resumes at the same exercise. Completions sync, with nothing lost or duplicated. | US4, SC-005, SC-006 |
| 6 | Kill the app at about 50% of a unit download → relaunch | The download resumes, and no bytes are fetched twice | FR-060, SC-020 |
| 7 | `pnpm soro content withdraw --item <id>` and `correct --item <id2>` → device reconnects | The withdrawn item's exercise is skipped; the corrected text is shown | US4-6, US4-7, SC-016 |
| 8 | Delete a downloaded unit | Storage is freed; completions are unchanged | US4-8, FR-039 |
| 9 | Anonymous progress → create an account with an email code (Mailpit in the local stack) | Same progress, same identity | US5-7, SC-013 |
| 10 | Sign in on a second emulator | Same completions within 1 min | US5-9, SC-014 |
| 11 | Speaking with the microphone permission denied, and with airplane mode on (gateway source) | Speaking exercises are skipped or replaced, with no penalty; no self-assessment or replay is offered; the lesson completes | US3-5, SC-007 |
| 12 | Delete the account in the app; separately, request deletion through the web page | All of the learner's rows are gone, including usage events | US5-12, SC-015, SC-018 |
| 13 | Age band 13–17 → check the settings and the event outbox | Learning events are off by default; no events reach ingest | FR-055 |
| 15 | `us6-course.yaml`: offline, the score chip and guidebook; a report from the feedback panel; u1's review node after its lessons, offline; the jump-ahead test into a1b while it is locked; on a second emulator, the test taken and its result shown; the section review node and its milestone card | Score and guidebook work offline; the report shows what will be sent and is saved; the review needs no download; the jump-ahead pass completes u1 and u2 and unlocks l5; the milestone card appears once | US6, FR-093 to FR-105 |
| 14 | Open the course → start the first lesson → reach the introducing exercise → open Tips mid-lesson | The A1 section and the unit's can-do goal are shown; the unit-start Tip appears once and dismisses in one tap; the new item is marked and its meaning shown; Tips open from the lesson header | US1-1, US1-8 to US1-10, FR-074 |

## Manual and release checks

- **Screen reader**: complete one full lesson with VoiceOver and with TalkBack: VoiceOver on the
  iPhone 15, and TalkBack in the pre-release Android check (T158). Tone-marked words are read with the Yoruba language tag, or with the R-18 fallback
  where no Yoruba voice exists, and feedback is described in words (SC-009, FR-030, R-18).
- **Developer's iPhone 15** (and a real Android device before any Android release, T158):
  - 95% of transition frames render in under 32 ms (SC-019);
  - feedback appears in ≤ 0.5 s;
  - lesson downloads are ≤ 3 MB.

  Record the results in the release checklist (SC-019).
- **Design system on the iPhone 15** (T225; Android in T158): Light, Dark and System, including a
  device appearance change mid-lesson and with the feedback panel open; nothing under the status
  bar, Dynamic Island or home indicator; Yoruba stacked marks in the bundled fonts in airplane
  mode; the largest Dynamic Type size (US1-11 to US1-14).
- **iPad smoke test**: the app runs in iPhone compatibility mode without layout breakage (FR-001).

## Evals (on demand only)

```bash
AI_LIVE=1 pnpm soro eval run yoruba-text-drafting --provider <name>
AI_LIVE=1 pnpm soro eval run yoruba-tts-review
AI_LIVE=1 pnpm soro eval run yoruba-speech-check     # R-05; gates SC-008
```
