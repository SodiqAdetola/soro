# Contract: additions to the `soro` command line

Every console operation calls a `soro` command (contracts/local-api.md). These are the new
commands and flags the console needs. Each is usable from the terminal too, with `--json`, and
is documented in 001 contracts/tools-cli.md when built. Exit codes as today (0 ok, 1 problems,
2 usage).

| Command | What it does | Backend | Research |
|---|---|---|---|
| `soro status --course <id> [--unit <id>]` | Per unit: counts of items, sentences and clips by state, spot-check coverage, released version, ready flag, its section's CEFR level (`CourseStatus`, data-model.md). Read-only. | `content_items` (read, RLS) | D11 |
| `soro draft supersede --course <id> [--drafts <dir>]` | Marks the course's older draft runs superseded where newer runs drafted all their learning items and sentences again (data-model.md "Draft runs in review"). Local files only; no provider call. | – | – |
| `soro draft submit --course <id> --run <runId> [--drafts <dir>]` | Submits a run that was written, and paid for, but not submitted (`DRAFT_WRITTEN`, `RUN_NOT_SUBMITTED`), with no provider call; then marks the runs it replaces. Running it again adds no items, but fills in the file fingerprint and size of clips the backend was sent without (`mediaRecorded`; 2026-12-29), when the file on disk still matches the run's record (else a `MEDIA_HASH_MISMATCH` or `MEDIA_NOT_FOUND` warning). `toReview` lists the items for `soro check` and `soro review assign`. Refused for a superseded run (`RUN_SUPERSEDED`). Takes voicing runs too. Added 2026-12-28. | `content_items` (read), `content_submit_drafts` | – |
| `soro draft pending --course <id> --unit <id> [--drafts <dir>]` | The unit's saved runs, text or clips, with items not in review yet, and what each needs next (`submit`, `check` or `assign`). Read-only; no provider call. Superseded runs are left out. Added 2026-12-28. | `content_items` (read) | – |
| `soro draft --estimate` (for `draft.item` and `draft.sentence`) | Also reports the unit's newest current run of that task with undecided items (`unreviewedDraft`) and with approved items (`approvedDraft`, added 2026-12-27; data-model.md `Estimate`), so the console can ask before drafting a step again. | `content_items` (read) | – |
| `soro budget status [--month YYYY-MM]` | Each cap in force in the month with spent, cap and left, from `ai/config/budgets.json` and the cost log, using the budget guard's own period rules. Read-only, offline. | – | D11 |
| `soro draft … --estimate` | Everything `draft` checks before a provider call (approved section, recycled items, …), then the number of calls and the upper-bound cost from the same per-call estimate the guard uses, with the cap and what is left. Makes no provider call and needs no key. | – | D7 |
| `soro content synthesize … --estimate` | As above for synthesis: what would be voiced, how many clips the generation cache already holds (cost 0), and the upper-bound cost. | – | D7 |
| `soro content synthesize --course <id> --unit <id> [--redo-requested]` | `--unit` selects the unit's approved texts without a current clip in the course or the backend (in review, decided or sent back; 2026-12-28); a cached word clip with no clear pause gets a new take; `--redo-requested` also selects clips whose latest version is `changes_requested`, voiced as a new version. `--items` keeps working. | as `content synthesize` | D9 |
| `soro review correct --item <id> --text <text>` | Submits a new version of an item in review with the edited text (`humanAuthored`, `author` = caller, `editedFrom`), requests changes on the old version ("corrected in review"), runs the checks and assigns the new version to the caller. Prints the new `ValidationResult`. Admin. | `content_submit_drafts`, `content_record_checks`, `content_assign_review`, `content_review_decision` | D8 |
| `soro review spot-check status --course <id> --unit <id>` | The unit's scope, last check, items added and corrected since, and whether checker equals approver (`SpotCheckStatus`). Read-only. | `content_items` (read) | D12 |
| `soro review reports accept-answer --exercise <id> --answer <text> [--reports <uuid,…>]` | Finds the exercise's source and direction, submits the answer (NFC) as a new accepted-answer item (`humanAuthored`, `problemReport`), runs the checks, assigns it to the caller and prints the `ValidationResult`. Admin. | `content_submit_drafts`, `content_record_checks`, `content_assign_review` | D10 |
| `soro review decide` (changed) | After approving an item whose provenance has `problemReport`, resolves those reports (`corrected`, "answer accepted"). | + `problem_reports_resolve` | D10 |
| `soro plan approve --course <id> --names --by <id>` | Appends a `DesignApproval` with the current hash to the plan's `personalNames.approvals`. Refused if the plan fails `plan check`. | – | D13 |
| `soro console [--port <n>] [--courses <dir>] [--drafts <dir>] [--cache <dir>]` | Starts the local bridge on `127.0.0.1` and serves the console (contracts/local-api.md). Refuses to start if the console build is missing (`pnpm --filter @soro/console build`). | – | D1, D5 |

## Content-schema

- `humanAuthored` provenance gains two optional fields: `editedFrom: {version}` and
  `problemReport: {exerciseId, reportIds[]}` (data-model.md §1).
