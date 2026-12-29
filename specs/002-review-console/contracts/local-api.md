# Contract: the local bridge API (`soro console`)

The bridge is started with `pnpm soro console [--port 4317] [--courses <dir>] [--drafts <dir>]
[--cache <dir>]` and serves the console at `http://127.0.0.1:<port>/` and this API at
`/local/v1/`. Design decisions: research D1, D4–D7.

## Local server security (decided 2026-12-27)

Checked in this order on **every** request; the first failure ends it, and nothing else runs.

1. **Loopback only.** The server binds to `127.0.0.1` only, never `0.0.0.0` or `::`.
2. **Host.** `Host` must be exactly `127.0.0.1:<port>` or `localhost:<port>`, else
   `421 WRONG_HOST`. This applies to static files too (stops DNS rebinding).
3. **Origin.** On any request that carries an `Origin` header, it must be the console's own
   origin (`http://127.0.0.1:<port>` or `http://localhost:<port>`), else `403 WRONG_ORIGIN`.
   Every non-GET request to `/local/v1/` must carry `Origin`; one without it gets
   `403 WRONG_ORIGIN`.
4. **Per-session console token.** Each start of `soro console` generates a new random token
   (32 bytes from `crypto.randomBytes`, base64url). It exists only in the server's memory: never
   written to disk, logged (beyond the one startup line below), or stored in the repository.
   `soro console` prints the URL to open with the token in the fragment:
   `http://127.0.0.1:<port>/#console-token=<token>`. The fragment is never sent to the server;
   the app reads it, keeps it in `sessionStorage` and removes it from the address bar at once.
   Every `/local/v1/` request (GET included) must send `X-Soro-Console-Token: <token>`; missing
   or wrong gets `401 CONSOLE_TOKEN`. Comparison is constant-time. Restarting the server
   invalidates the old token. Media is fetched with the header and played from a `blob:` URL,
   so no request goes without it. Static files (the app's own public code) need Host and Origin
   checks only.
5. **Reviewer session**: below ("Auth").
6. **Fresh confirmation for spending and publishing.** Every operation that can spend money
   (`POST /jobs` for drafting or synthesis) or publish (`POST /releases/publish`) needs its own
   confirmation in the UI, every time: a dialog showing the estimate or release plan, confirmed
   by an explicit action. There is no "don't ask again". The request carries the single-use
   `estimateId` or `buildId` that the dialog showed, plus `confirmed: true`. The bridge refuses a
   missing, reused, expired or changed one (`409 CONFIRMATION_REQUIRED`, `409 ESTIMATE_STALE`).
   A retry needs a new estimate or build and a new confirmation.

**Tests (written first)**: for each refusal, a request that fails only that check is refused
with its code and runs nothing (no command, no backend call, no Keychain read): wrong `Host`;
wrong `Origin`; missing `Origin` on a POST; missing console token; wrong console token; token
from a previous server start; paid job or publish without confirmation, with a reused
`estimateId`/`buildId`, and with an expired one. Plus: the server is not reachable on a
non-loopback address; the token never appears in any response, log line other than the startup
line, or file the server writes.

## Rules for every request

- **Security checks** above, first.
- **Auth**: `Authorization: Bearer <the reviewer's Supabase access token>`. Missing or invalid:
  `401 SIGN_IN`. Not in `content_reviewers`: `403 NOT_A_REVIEWER`. Owner-only operation without
  the admin role: `403 MAINTAINER_ONLY`. A language outside the caller's languages:
  `403 LANGUAGE_NOT_ALLOWED`.
- **Bodies** are JSON, validated with zod; invalid: `400 VALIDATION` with the failing paths.
- **Responses** are `{ ok, data?, errors: Issue[], warnings: Issue[] }`: the command's `Outcome`
  unchanged, so a refusal carries the same code as the CLI (FR-007). A command that ran and
  found problems returns HTTP 200 with `ok: false`; HTTP errors are for the bridge's own checks.
- **No response ever contains** a provider key, the service-role key, another user's token, or
  a file-system path outside the configured roots.
- Each operation lists the `soro` command it calls with `run(values, ctx)`; `ctx.env` is a copy
  with `SORO_ADMIN_ACCESS_TOKEN` set to the caller's token (and, for a confirmed paid job only,
  the provider key and `AI_LIVE=1`).

`R` = review-only (part of `ReviewGateway`, research D3). `O` = owner-only (`OwnerGateway`,
maintainer, local build only).

## Session and dashboard

| Method and path | G | Command | Notes |
|---|---|---|---|
| `GET /config` | – | – | The backend's public address and publishable key, for sign-in. The only operation before sign-in (console token still required). Added in T030. |
| `GET /session` | R | – | `Session` (data-model.md). |
| `GET /courses` | R | – | Courses on disk whose target language is in the caller's languages. |
| `GET /courses/:courseId/status` | R | `status --course` (new) | `CourseStatus`. |
| `GET /budget` | O | `budget status` (new) | `BudgetStatus`. |
| `GET /doctor` | O | `doctor` | `SystemReport`. A fault it finds is its answer, not a refusal. Added 2026-12-29. |
| `GET /content/saved` | O | – | `SavedState` of the automatic save. Added 2026-12-29. |

**Automatic save** (added 2026-12-29): after any operation that can change the private content
repository (decisions, corrections, runs, pulls, lessons, spot checks, design approvals, content
corrections and withdrawals), the bridge runs `content pull` and `content save` in the background,
one at a time. The call it follows never waits for it or fails because of it.

## Text review (pass 1)

| Method and path | G | Command | Notes |
|---|---|---|---|
| `GET /courses/:courseId/units/:unitId/review?pass=text` | R | `review queue --by item\|sentence --pass text` | `TextReviewEntry[]`, unit order. |
| `POST /decisions` `{courseId, target: {sentence\|learningItem\|item: id}, version?, pass, decision: approve\|requestChanges, note?, except?: id[]}` | R | `review decide` | `requestChanges` needs a non-empty `note` (the command's own refusal, `USAGE`). Per-part results returned (FR-017). `courseId` finds a sentence's or learning item's parts and scopes the language; `version` picks one take of an item (added in T038). |
| `POST /corrections` `{courseId, itemId, text}` | O | `review correct` (new) | Returns the new version and its `ValidationResult`. For a released item, use `/content/correct`. |

## Audio review (pass 2)

| Method and path | G | Command | Notes |
|---|---|---|---|
| `GET /courses/:courseId/units/:unitId/review?pass=audio` | R | `review queue --pass audio` | `AudioReviewEntry[]`. |
| `GET /media/clip/:itemId/:version` | R | – | The clip bytes from the clip cache (or drafts). `404 CLIP_MISSING` if absent. Language-scoped. |
| `GET /media/master/:itemId/:version` | R | – | The untrimmed master of a trimmed word clip, for the cut view. |
| `POST /takes/choose` `{itemId, version, note?}` | R | `review decide --item` per version | Approves that version; requests changes on the other takes in review ("another take chosen"). |
| `POST /takes/request` `{itemId, note}` | R | `review decide --item` per version | Asks for a new take of a clip with several: sends back every take in review, with the reason. A clip with one take uses `POST /decisions` with `requestChanges`. |

## Drafting and synthesis (paid; two steps)

| Method and path | G | Command | Notes |
|---|---|---|---|
| `POST /estimates` `{operation, courseId, unitId \| sentenceId \| learningItemId, direction?, count?, replace?, redoRequested?}` | O | `draft --estimate` / `content synthesize --estimate` (new flags) | `Estimate`. `replace: true` drafts a unit's sentences again; without it they are added to (added 2026-12-28). No provider call, no key read. |
| `POST /jobs` `{estimateId, confirmed: true, replaceUnreviewed?, replaceApproved?}` | O | `draft` / `content synthesize`, then `check`, `review assign` to the caller | Refused unless the estimate exists, is unexpired, its inputs are unchanged and it still fits (`409 ESTIMATE_STALE`, `409 OVER_CAP`). A run that would supersede an undecided draft needs `replaceUnreviewed: true` (`409 UNREVIEWED_DRAFT`), and one that would draft an approved step again needs `replaceApproved: true` (`409 APPROVED_DRAFT`; added 2026-12-27). Reads the Keychain only here. `409 JOB_RUNNING` if a paid job is running. A job whose run was saved but could not be submitted, checked or assigned ends `RUN_NOT_SUBMITTED`, naming the refusal (added 2026-12-28). |
| `POST /content/pull` `{courseId}` | O | `content pull --course` | Added 2026-12-27: brings approved items and drafted records into the course files, which drafting sentences and voicing read; the draft page runs it before estimating those steps. A superseded run's content items are never brought in. |
| `POST /courses/:courseId/units/:unitId/lessons` | O | `content pull`, `unit texts`, `course generate --unit` | `{made, textsToReview}`. No AI, no cost. Until the unit's goal and scenario are approved it puts them in review and makes nothing (`made: false`). Refused only for what is wrong with this unit. Added 2026-12-29. |
| `GET /jobs?courseId&unitId` | O | – | `{jobs: Job[]}`: the caller's jobs for the unit since the console started, newest first, so a page opened again shows a run still going or how the last one ended. Added 2026-12-28. |
| `GET /courses/:courseId/units/:unitId/saved-runs` | O | `draft pending` | `{runs: [{runId, task, createdAt, items}]}`: runs saved, and paid for, with items not in review yet. Empty while a paid job runs. Added 2026-12-28. |
| `POST /courses/:courseId/units/:unitId/saved-runs` | O | `draft submit`, `check`, `review assign` to the caller, as each item still needs | `{runs, assigned}`. No provider call, no key, no cost, so no estimate. `409 JOB_RUNNING` while a paid job runs. Added 2026-12-28. |
| `GET /jobs/:jobId` | O | – | `Job`. The poll's token replaces the job's token (research D6). |

## Spot checks

| Method and path | G | Command | Notes |
|---|---|---|---|
| `GET /courses/:courseId/units/:unitId/spot-check` | R | `review spot-check status` (new) | `SpotCheckStatus`. |
| `POST /courses/:courseId/units/:unitId/spot-check` `{result: passed\|problemsFixed, note?}` | R | `review spot-check record` | `--reviewer` is the caller's reviewer ID, never sent by the browser. |

## Problem reports

| Method and path | G | Command | Notes |
|---|---|---|---|
| `GET /reports?languageCode=&status=open` | R | `review reports list` | `ReportGroup[]`. |
| `POST /reports/resolve` `{exerciseId, reportIds, resolution: noAction, note}` | R | `review reports resolve` | Dismiss. `corrected`/`withdrawn` resolutions are set by the operations below. |
| `POST /reports/accept-answer` `{exerciseId, reportIds, answer}` | O | `review reports accept-answer` (new) | Returns the new item and its `ValidationResult`; approve with `POST /decisions` `{item}`. Approval resolves the reports (research D10). |
| `POST /content/correct` `{itemId, text}` then resolve | O | `content correct`, `review reports resolve --resolution corrected` | |
| `POST /content/withdraw` `{itemId, reason, exerciseId?, reportIds?}` | O | `content withdraw` (+ resolve `withdrawn`) | `reason` required. |

## Error-rate outliers

| Method and path | G | Command | Notes |
|---|---|---|---|
| `GET /courses/:courseId/error-rates?month=YYYY-MM` | O | `report error-rates --outliers` | Ended months only. Never cached or stored by the bridge. |

## Design approvals

| Method and path | G | Command | Notes |
|---|---|---|---|
| `GET /design/spine` | O | `spine check` | `DesignView[]` for sections and settings. |
| `GET /design/plans/:courseId` | O | `plan check` | `DesignView[]` for sections and the names list. |
| `POST /design/approve` `{kind, courseId?, id?}` | O | `spine approve` / `plan approve` / `plan approve --names` (new) | `--by` is the caller's reviewer ID. Same refusals (`DESIGN_NOT_APPROVED`, `SYLLABUS_INCOMPLETE`, …). |

## Course preview

| Method and path | G | Command | Notes |
|---|---|---|---|
| `GET /courses/:courseId/preview/outline` | R | – | Generated course outline (`course.json`) from disk. |
| `GET /courses/:courseId/preview/lessons/:lessonId` | R | – | The lesson, its exercises and the approved items they use, as a pack would carry them. Clips via `/media/clip`. |

Preview never calls a write operation (FR-032); the browser's preview store is in memory. It
runs as a new learner with no history, so review nodes use their no-history fallback (FR-031).

## Publish

| Method and path | G | Command | Notes |
|---|---|---|---|
| `POST /releases/build` `{courseId}` | O | job: `course generate --check`, `pack build --env prod`, `content verify` | Returns a `ReleasePlan` with `buildId`. Stops at the first failing step. |
| `POST /releases/publish` `{buildId, confirmed: true}` | O | `pack publish` | Its own confirmation every time; refused if the build is stale or the working tree changed since. |
