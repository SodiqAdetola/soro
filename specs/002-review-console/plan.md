# Implementation Plan: Soro Review Console

**Branch**: `002-review-console` | **Date**: 2026-12-27 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/002-review-console/spec.md`

## Summary

A private review console that runs on the reviewer's Mac and replaces daily use of the `soro`
command line for review work (spec US1 to US10).

- **Two parts** (research D1):
  - **Browser app**: `console/`, an Expo web app exported as static files. It signs the reviewer
    in with their own Soro account (email code) and holds only that session.
  - **Local bridge**: `soro console`, a small Node HTTP server in `tools/` bound to `127.0.0.1`.
    It serves the app and a JSON API, and each API operation calls an existing `soro` command's
    `run(values, ctx)` in-process with the reviewer's own token. Records and refusals are
    therefore identical to the command line (FR-007).
- **Keys stay out of the browser** (FR-004, research D7). Paid runs need an estimate first and
  an explicit confirmation. Only after that does the bridge read the provider key from the
  Keychain, for that one job.
- **Reuse for the preview** (research D2): the app reuses the learner app's exercise components,
  theme and i18n through `react-native-web`. The preview is therefore the real thing (FR-031),
  driven by an in-memory store that records nothing (FR-032).
- **Ready for later hosting** (research D3): review-only screens use only a `ReviewGateway`
  port; owner-only screens use an `OwnerGateway` and are left out of a hosted build. The gaps a
  future hosted adapter must close are recorded in research D3; hosting is not built now.
- **Local server security** (decided 2026-12-27; contracts/local-api.md "Local server
  security"): the server binds to `127.0.0.1` only. It refuses any request whose Host or Origin
  is not the console's own. Every API call must carry a random console token that is new each
  time `soro console` starts, is held only in memory, and reaches the browser through the startup
  URL. Every action that spends money or publishes needs a fresh confirmation in the UI. Each
  refusal has its own test.
- **New tools work**: a handful of new commands and flags that both the CLI and the console use
  (contracts/tools-cli-additions.md): status, budget status, estimates, `--unit`/`--redo-requested`
  synthesis, in-review corrections, spot-check status, accept-answer, names approval. Also two
  optional content-schema provenance fields. No new backend table, function or migration is
  expected (open item O1 may need one small migration).

## Technical Context

**Language/Version**: TypeScript 6.0.x (strict), Node.js 24 for the bridge, the same Expo SDK
(58) and React 19 as `frontend/` for the console.

**Primary Dependencies**:
- Console: `expo`, `expo-router` (web output `static`), `react-native-web`, `react-dom`,
  `react-intl`, `@supabase/supabase-js`, `@soro/engine`, `@soro/content-schema`, and
  `@soro/frontend` subpath exports (exercises, ui, theme, i18n, lesson runner). All free and
  open source.
- Bridge: Node's built-in `node:http` (no framework), zod (already a dependency through
  `content-schema`), the existing `tools/` commands and libs.
- Tests: Vitest (bridge, commands), jest-expo web preset with React Testing Library (console
  UI), Playwright and `@axe-core/playwright` (end to end, accessibility). Free and open source.

**Storage**: none new. The commands keep using the backend (`content_items`, reports, …), the
private repository (plans, sentences, spot checks, packs), the clip cache and the cost log.
The bridge holds only short-lived in-memory state (data-model.md §3). The browser keeps the
session in `sessionStorage`.

**Testing**: see research D16. Test-first for bridge authorisation, estimate and confirmation,
Keychain handling, accept-answer and report resolution (AI safety gate, Principle VII). Parity
tests for every bridge operation against the CLI (SC-005). A secrets scan of the static export
and bridge responses (SC-004). Playwright with axe on every screen, keyboard only (SC-003).

**Target Platform**: macOS (the maintainer's Mac), current Safari, Chrome and Firefox desktop.
Not mobile.

**Project Type**: a local web app (static app plus a local Node bridge) inside the existing
pnpm monorepo.

**Performance Goals**: a decision is recorded and the next entry focused within 1 s (one
backend round trip). A clip starts within 150 ms of `Space`/`→`, by preloading the next two
clips. A unit of 200 entries renders and scrolls without visible lag. These support SC-001 and
SC-002.

**Constraints**: $0 hosting and no new paid service (SC-007). No key in the browser (SC-004).
Private content never written into this repository (SC-009; the existing `.gitignore` and
`content-repository` tests already guard this). Language-agnostic throughout. WCAG 2.2 AA.

**Scale/Scope**: 1 reviewer now, a few later; a few thousand content items per course; about
11 routes (contracts/console-ui.md); about 30 bridge operations (contracts/local-api.md);
9 new or changed commands.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design (below).*

| Principle | How this plan complies | Status |
|---|---|---|
| I. Language-Agnostic Core | No language is named in console or bridge code. Writing direction, mark dimensions and script come from the bundle and profile. E2e tests run on `zz-synthetic`. | Pass |
| II. Data-Driven Language Profiles | Text is shown exactly as stored (NFC, fully marked). Nothing is normalised or simplified for display (FR-019). | Pass |
| III. Teach Strictly, Accept Leniently | Accept-answer pre-fills the learner's typed answer and lets the reviewer add the marks before it is drafted; the accepted answer stored is the fully marked form. Typed-answer leniency is unchanged. | Pass |
| IV. AI Safety Gate | No new approval path: every decision is `content_review_decision` through `review decide`, under the policy in force, with evidence. Corrections and accept-answer drafts are new versions that are re-checked before any approval (research D8, D10). Nothing automatic sets `approved` under `shadow`. Release still goes through `pack build` and `content verify`. | Pass |
| V. Structural i18n | All console copy is in `console/locales/en.json`, linted by `soro locales lint` (extended to the console). Interface, base and target languages stay distinct. | Pass |
| VI. Offline-First | Applies to learners' lessons. The console is an online tool for reviewers, and learner offline behaviour is untouched. The preview stores nothing. | N/A (no effect) |
| VII. Test-First Core Engine | The engine is not changed. Safety-gate-adjacent code (authorisation, confirmation, accept-answer resolution) is written test-first. Everything else ships with tests. | Pass |
| VIII. Simplicity | `node:http` with no framework; in-memory jobs; reuse of commands and of the learner components. Two gateways are justified by FR-005a (Complexity Tracking). | Pass, with justification |
| IX. Security & Privacy | No secrets in the repository or the browser. The provider key is read from the Keychain only for a confirmed job. The bridge is bound to `127.0.0.1` only, refuses a foreign Host or Origin, requires a per-session random console token (in memory only, never stored) on every API call, and needs a fresh UI confirmation for every spend or publish; every refusal is tested (research D5, contracts/local-api.md). Reports carry no identity. Error rates are never stored. Provider calls are made only by the local tools, as today. | Pass |
| X. Accessibility & UX Consistency | WCAG 2.2 AA, keyboard-complete, axe in CI. Built from `docs/design/`, with new desktop components added there first. The mobile-specific 44 × 44 pt target rule does not fit a desktop tool; 24 × 24 CSS px (WCAG 2.5.8) is used instead (Complexity Tracking). | Pass, with justification |
| Platform constraints | The console is an internal tool like `tools/`, not a learner product. Release tooling still blocks unapproved items. | Pass |
| Workflow | Spec Kit flow, PR with CI (tests, lint, types, a11y). | Pass |
| Budget (CLAUDE.md) | No paid service or plan; all dependencies are open source; spend stays under existing caps. | Pass |

**Post-design re-check (after Phase 1)**: still passes. The design added no backend tables and
no automatic approval. The two content-schema fields are optional and audit-only. The only new
complexity is listed below.

## Project Structure

### Documentation (this feature)

```text
specs/002-review-console/
├── spec.md
├── plan.md                         # this file
├── research.md                     # D1–D17, open items O1–O3
├── data-model.md                   # schema additions, view models, bridge state
├── quickstart.md
├── contracts/
│   ├── local-api.md                # the bridge API
│   ├── tools-cli-additions.md      # new commands and flags
│   └── console-ui.md               # routes, keyboard map, states, a11y
├── checklists/requirements.md
└── tasks.md                        # /speckit-tasks
```

### Source Code (repository root)

```text
console/                            # NEW workspace package @soro/console (Expo, web only)
├── app/                            # expo-router routes (contracts/console-ui.md)
│   ├── sign-in.tsx
│   ├── index.tsx                   # dashboard
│   ├── c/[course]/u/[unit]/{text,audio,spot-check}.tsx
│   ├── c/[course]/preview/…
│   ├── reports.tsx
│   └── owner/…                     # owner-only; excluded when SORO_CONSOLE_MODE=hosted
├── src/
│   ├── gateway/
│   │   ├── review.ts               # ReviewGateway port + local adapter
│   │   └── owner.ts                # OwnerGateway port + local adapter (local build only)
│   ├── auth/                       # supabase-js email-code sign-in, sessionStorage
│   ├── review/                     # text and audio review screens, keyboard handling
│   ├── audio/                      # player, preloading, waveform (Web Audio)
│   ├── preview/                    # in-memory store driving the frontend lesson runner
│   └── i18n/
├── locales/en.json
├── tests/                          # jest-expo web
└── e2e/                            # Playwright + axe

tools/src/
├── commands/
│   ├── console.ts                  # NEW `soro console`
│   ├── status.ts                   # NEW `soro status`
│   ├── budget.ts                   # NEW `soro budget status`
│   ├── review.ts                   # + correct, spot-check status, reports accept-answer, decide→resolve
│   ├── draft.ts, synthesize.ts     # + --estimate; synthesize --unit/--redo-requested
│   └── design.ts                   # + plan approve --names
└── console-server/                 # NEW bridge internals
    ├── server.ts                   # node:http, 127.0.0.1 only, Host/Origin, CSP, static files
    ├── console-token.ts            # per-session random token, constant-time check
    ├── auth.ts                     # token check, reviewer row, roles, language scope
    ├── routes.ts                   # zod-validated operations → command.run
    ├── jobs.ts                     # in-memory jobs, token hand-over
    ├── estimates.ts                # estimate store and confirmation
    ├── keychain.ts                 # execFile('security', fixed args)
    └── media.ts                    # confined reads from cache and drafts

frontend/src/
├── lesson/runner/                  # NEW: lesson runner behind injected ports (store, audio, report)
└── package.json "exports"          # NEW subpaths for exercises, ui, theme, i18n, lesson runner

content-schema/src/item.ts          # + humanAuthored.editedFrom, .problemReport
docs/design/                        # + desktop components (console-ui.md "Design system")
```

**Structure Decision**: `console/` is a new pnpm workspace package beside `frontend/`, because
it is a separate app with its own routes and build. The bridge lives in `tools/` because it is
a thin layer over `tools` commands and must share their process, context and libraries. The
learner app gains a storage-free lesson runner and explicit exports; its behaviour is unchanged.

## Phasing (for /speckit-tasks)

1. **Frontend refactor first** (decided 2026-12-27): extract the lesson runner from the learner
   app's storage behind injected ports and add the package subpath exports, with no change in
   behaviour. **Gate**: every existing learner-app test (`pnpm --filter @soro/frontend test`,
   plus `pnpm test`, `pnpm typecheck` and `pnpm lint`) passes before any console work starts.
2. **Foundation**: content-schema fields; bridge skeleton test-first, starting with the security
   refusals (wrong Host, wrong or missing Origin, missing or wrong console token, stale token
   after restart, spend or publish without a fresh confirmation), then auth and language scope,
   static serving; console package, sign-in, console-token hand-over, gateways; design-system
   components added to `docs/design/`.
3. **P1: text and audio review** (US1, US2): review queue and decide operations, `review correct`,
   take choice, media, waveform, keyboard map, parity tests.
4. **P2** (US3 to US6): `status`, `budget status`, estimates and jobs with Keychain, synthesis
   `--unit`/`--redo-requested`, spot-check status and record, reports with accept-answer and
   resolution on approval.
5. **P3** (US7 to US10): design approvals with `--names`, preview (on the runner from phase 1),
   release build and publish, outliers.
6. **Polish**: e2e and axe on every screen, secrets scan, hosted-build exclusion test, docs
   (001 tools-cli.md entries, docs/dev console guide).

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Two gateway ports (`ReviewGateway`, `OwnerGateway`) with one adapter each today | FR-005a/FR-005b: review-only features must be hostable later and owner-only ones never | A single direct client would make later hosting a rewrite and could leak owner-only code into a hosted build |
| Lesson runner extracted from `frontend/` storage behind ports, plus package subpath exports | FR-031: the preview must be the learner experience exactly | Re-implementing exercises in the console would drift from the app and fail "exactly as a learner would" |
| `react-native-web` + `react-dom` in a desktop tool | Needed to render the shared React Native components | Vite + React DOM would need duplicate exercise components (research D2) |
| In-memory job runner in the bridge | Paid runs and builds take minutes | Synchronous requests would time out; a persistent queue is unneeded for one reviewer |
| Pointer targets at 24 × 24 CSS px instead of 44 × 44 pt | Constitution X's 44 pt rule is written for mobile touch; this is a desktop, keyboard-first tool | 44 pt targets would make dense review tables far less efficient; WCAG 2.2 AA (2.5.8) is still met |
