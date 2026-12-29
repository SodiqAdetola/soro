# Data Model: Soro Review Console

**Feature**: [spec.md](./spec.md) | **Research**: [research.md](./research.md)

The console adds **no new backend table and no new stored file**. It reads and writes the data
feature 001 already defines (001 data-model.md), through existing and new `soro` commands. This
document lists:

1. the two content-schema additions;
2. the view models the bridge returns to the browser (contracts/local-api.md);
3. the bridge's in-memory state;
4. how console actions map to the existing approval state machine.

## 1. Content-schema additions (stored)

Both are optional fields on the `humanAuthored` provenance (`content-schema/src/item.ts`). The
backend's `content_provenance_ok` ignores them (research D8, D10), so no migration.

| Field | Type | Set by | Meaning |
|---|---|---|---|
| `editedFrom` | `{ version: int ≥ 1 }` | `soro review correct` | This version is a reviewer's edit of that version of the same item (FR-016). |
| `problemReport` | `{ exerciseId: id, reportIds: uuid[] (≥1) }` | `soro review reports accept-answer` | This accepted answer came from these learner reports; approving it resolves them (FR-028a). |

Validation: `reportIds` are UUIDv4 (as `report_problem` requires); `editedFrom.version` is lower
than the item's own version.

### Backend tables (added 2026-12-29, `0016_system_faults.sql`)

| Table | What it holds | Changes |
|---|---|---|
| `content_item_faults` | One row for each item version held back by a failed integrity check, with the checks and when it was reported and resolved | Opened and resolved only by the functions that record checks |
| `content_event_annotations` | Decisions made while a fault distorted their checks, with the reason | Append-only; accepted only where the event's own recorded checks show a fault |
| `content_shadow_checks` | Verdicts of checks being measured (`check_id`, `verdict`, `result`, `provenance`), beside the item version | Append-only; change no status |
| `content_decision_archive` (0017) | Decisions kept after their content was cleared, with their check results, under a label ("before Unit 1 reset"); no content text of their own | Append-only; no API adds a row; `content_agreement_report` counts them and says how many (`archived`) |

A check's kind comes from `checkKindOf` (content-schema) and `content_check_kind` (SQL), which a test
keeps equal. Draft and course records are upgraded by `tools/src/lib/record-migrations.ts`
(docs/dev/record-formats.md).

## 2. View models (bridge → browser; never stored)

All target-language text is passed through exactly as stored (NFC, fully marked; FR-019). Every
list is already limited to the caller's languages (FR-002).

### Session

`{ reviewerId, userId, languages: string[], isMaintainer: boolean, expiresAt }`

`isMaintainer` = `app_metadata.role === 'admin'`. It only hides owner-only screens; the backend
enforces roles on every call.

### CourseStatus (dashboard, `soro status`)

```
{ courseId, languageCode, units: UnitStatus[] }
UnitStatus { unitId, title, sectionId, sectionLevel?: CefrLevel, sectionApproved: boolean,
  counts: { items: StateCounts, sentences: StateCounts, clips: StateCounts },
  spotCheck: { at?: date, coversCurrentScope: boolean },
  released: { packVersion?: int } , ready: boolean, generated: boolean,
  sentencePlan?: { target, enough },
  heldBack?: { items, sentences, clips }, redrafts?: int,
  texts?: 'none'|'drafted'|'inReview'|'changesRequested'|'approved',
  lessons?: 'none'|'made'|'outOfDate' }
CourseStatus.lessonsBlocked?: 'templates'
StateCounts { drafted, inReview, changesRequested, approved, voiced, released }
```

- `inReview` counts `auto_checked` and `in_review` (both wait for a human under `shadow`).
- A learning item or sentence is counted in a state only when **every** part is in it;
  otherwise it counts under the least advanced part's state.
- `voiced` (items and sentences only): every clip of its target text is approved.
- `sentencePlan` (added 2026-12-28): how many sentences the course plan wants for the unit, and how
  many are enough (001 data-model.md "sentenceRules"). With fewer, the unit's next step is to draft
  more.
- `ready`: what the pack build would accept for this unit (research D14).
- `sectionLevel` (added 2026-12-27, for the dashboard's section headers): the section's CEFR
  level, from course.json for a generated unit and from its spine section for a plan unit; absent
  when the spine cannot be read. Neither the spine nor the plan names its sections, so status
  carries no section name.
- `heldBack` (added 2026-12-29): work a system fault holds back; it is in no other count.
- `redrafts`: approved words and phrases with a newer draft in review. The course keeps the approved
  record until all of the new one is approved.
- `texts`: the unit's goal and scenario together (their least advanced state).
- `lessons`: made, and still what would be made from the approved content; `lessonsBlocked` when no
  unit's can be made because no exercise template is approved.
- Units are the course plan's, in plan order, when there is a plan (FR-012; added 2026-12-27): a
  unit not yet in `course.json` (`soro course generate`) has `generated: false`, its plan can-do as
  `title`, `ready: false`, and `sectionApproved` only when its plan section is approved as it
  stands with its spine section (the check `soro draft` makes). Generated units keep their own
  status; course units not in the plan follow.

### SystemReport (`soro doctor`; added 2026-12-29)

`{ at, healthy, counts: { fault, attention, note }, problems: [{ code, level, message, count,
examples: string[], fix? }] }`

`fault`: the system is wrong and something will not work. `attention`: something waits for someone.
`note`: worth knowing, nothing to do. `healthy` means no fault. `fix` is a command that is safe to
run. The report is worked out each time and never stored.

### SavedState (added 2026-12-29)

`{ state: 'idle'|'saving'|'saved'|'failed', at?, error?: { code, message? } }`: whether the last
changes are committed and pushed in the private content repository.

### BudgetStatus (`soro budget status`)

`{ month: 'YYYY-MM', caps: [{ tasks: string[], limitUsd, spentUsd, leftUsd, reached: boolean }] }`

Amounts in US dollars to 6 decimal places, as the cost log records them.

### TextReviewEntry (pass 1)

```
{ kind: 'learningItem' | 'sentence', id, unitId, languageCode,
  parts: Part[], validation: ValidationSummary, allPartsInReview: boolean }
Part { role: 'form'|'meaning'|'sentence'|'translation'|'acceptedAnswer'|'tile',
  direction?: 'targetToBase'|'baseToTarget', itemId, version, text, languageCode,
  writingDirection: 'ltr'|'rtl', lang,   // from the language's profile (added in T043)
  status, validation: ValidationResult }
ValidationSummary { score, verdict, failedChecks: string[] }
```

### AudioReviewEntry (pass 2)

```
{ ownerKind, ownerId, text: { itemId, version, text },
  takes: Take[], flags: { checkId, verdict, details: string[] }[] }
Take { itemId, version, takeIndex?, of?, status, voiceName, voiceKey?, provider, model,
  clipUrl, masterUrl?, trim?: { sourceSeconds, pauseStartSec, pauseEndSec, cutSec, fadeMs } }
```

A clip has one entry: a word that is also a sentence's tile is listed under the word (2026-12-29;
listed twice, its second decision was refused as already made). `flags` holds each check that did
not pass and what it said; the console puts it in plain words (`console/src/review/audio/problem.ts`).

`clipUrl` and `masterUrl` are bridge paths (`/local/v1/media/…`), never file-system paths.

### SpotCheckStatus (`soro review spot-check status`)

```
{ unitId, scope: { learningItemIds, sentenceIds, audioItemIds },
  last?: SpotCheck,               // 001 data-model.md SpotCheck
  addedSince: string[],           // IDs in scope not covered by `last`
  correctedSince: string[],       // covered IDs with a newer approved version
  sameAsApprover: boolean }       // worked out, never typed
```

### ReportGroup (problem reports)

As `problem_reports_list` returns it (001 contracts/backend-api.md), plus, when the course is on
disk, the exercise's prompt, expected answer and source (sentence or learning item, direction),
and `pendingAnswer?: { itemId, version, status }` when an accepted answer from these reports is
awaiting review.

### DesignView

`{ kind: 'spineSection'|'spineSettings'|'planSection'|'names', id, hash,
   approvals: DesignApproval[], approvedAsItStands: boolean, changedSince?: Diff }`

`Diff`: the fields changed compared with the last approved version, read from the private
repository's git history (the commit whose content hash matches the latest approval), as
`[{ path, before, after }]`, where `path` is a JSON path within the section, names list or spine
part. Absent when the part is approved as it stands, or when it has never been approved (then
everything is new).

### Estimate

```
{ estimateId, operation: 'draft.item'|'draft.sentence'|'draft.alternatives'|'synthesize',
  courseId, unitId, produces: { count, kinds },
  calls, cachedFree, estimateUsd, cap: { tasks, limitUsd, spentUsd, leftUsd },
  fits: boolean, expiresAt, unreviewedDraft?: { runId, createdAt, undecided },
  approvedDraft?: { runId, createdAt, approved },
  adds?: { have, target, sentBack } }
```

- `unreviewedDraft` (added 2026-12-27): for `draft.item` and `draft.sentence`, the unit's newest
  current draft run of that task with items not decided yet (drafted, auto-checked or in review,
  or never submitted). A job for it needs `replaceUnreviewed: true` as well as `confirmed: true`,
  else `409 UNREVIEWED_DRAFT`; the new run then supersedes it.
- `approvedDraft` (added 2026-12-27, after an approved unit was drafted again by mistake): for
  `draft.item` and `draft.sentence`, the unit's newest current draft run of that task with
  approved content items (`approved`: how many). Drafting again would create replacements for
  them, so a job for it needs `replaceApproved: true` as well, else `409 APPROVED_DRAFT`. The
  console asks for it through the step's "Draft again" confirmation.

- `adds` (added 2026-12-28): for `draft.sentence` without `replace`, the run adds to the `have`
  sentences the unit has, towards `target`, and takes the place only of the `sentBack` ones. It
  supersedes no run, so `unreviewedDraft` and `approvedDraft` are absent. `calls` counts its
  batches, and `estimateUsd` covers every attempt of each.

### Draft runs in review (added 2026-12-27)

Review groups content items by sentence and learning item from the course's `sentences.json` and
`learning-items.json`, then from the draft runs in `<drafts>/<courseId>/` for those not in the
course yet: the newest run of each record (by `createdAt`, then run ID). An older run whose records
newer runs all drafted again, or a sentence run when its unit has a newer one that replaces rather
than adds (`adds: true` in its file, with the sent-back sentences it takes the place of in
`replacesSentenceIds`; added 2026-12-28), is marked in its file `supersededBy: <runId>, supersededAt`; its
records are never reviewed, counted or pulled, and neither are its content items, even approved
ones (`content pull` leaves out items only superseded runs list, and reports how many as
`superseded`; added 2026-12-27), so a unit drafted again after approval is never in the course
twice. `soro draft` marks them after each run is submitted (a refused run replaces nothing), and
`soro draft supersede` marks them for runs already written. `soro status` counts the current
drafted records, so a plan unit not generated yet shows its drafts in review.

**Shared tiles** (added 2026-12-28): word and name tiles have IDs from their text, so runs share
them. A run submits only the items the backend does not have; one it has, waiting or approved, is
reused as it stands, and one whose latest version was rejected or withdrawn is submitted as a new
version.

### Job

`{ jobId, operation, state: 'running'|'succeeded'|'failed', startedAt, progress?: { done, total },
   outcome?: Outcome, actualUsd?, result?: { produced, checked, assigned } }` (`Outcome` as
`tools/src/lib/command.ts`).

- `succeeded` only when the run produced items and every one was checked and put in the caller's
  review queue (added 2026-12-27). A run whose record cannot be read fails with
  `RUN_RECORD_MISSING`, one that produced nothing with `NOTHING_PRODUCED`; `result` says how far it
  got. The record is the file the command reports writing.
- `actualUsd`: the job's tasks' entries appended to the cost log since the job started (the log
  stamps whole seconds, so it is not compared by time).

### ReleasePlan

`{ packs: [{ packId, unitId, fromVersion?, toVersion, items, sentences, clips }],
   refused: [{ unitId, issues: Issue[] }], buildId }`

## 3. Bridge in-memory state (lost on restart, by design)

| State | Key | Lifetime | Notes |
|---|---|---|---|
| Console token | – | until the server stops | 32 random bytes, new each start, never written anywhere. Required on every API call. |
| Token cache | SHA-256 of token | 60 s | Result of `/auth/v1/user` + reviewer row. The token itself is not kept. |
| Estimates | `estimateId` (random UUID) | 10 min | With a hash of the inputs; single use: consumed by one confirmed run. |
| Jobs | `jobId` | until restart | At most one paid job running. Holds the caller's newest token while running. |
| Release builds | `buildId` | 30 min | The built output awaiting publish confirmation. |

Nothing the bridge holds is written to disk except what the commands themselves write (drafts,
cost log, `spot-checks.json`, plans, packs), exactly as from the CLI.

## 4. Console actions on the approval state machine

The state machine is 001 data-model.md "Approval state machine", unchanged.

| Console action | Transition(s) | Through |
|---|---|---|
| Approve (text part or take) | `in_review → approved` | `review decide` |
| Reject with reason / request new take (every take in review) | `in_review → changes_requested` | `review decide --request-changes` |
| Pick take *n* | take *n* `in_review → approved`; other takes in review `→ changes_requested` ("another take chosen") | `review decide` per version |
| Correct (in review) | old `in_review → changes_requested` ("corrected in review"); new version `drafted → auto_checked → in_review` | `review correct` (submit, check, assign) |
| Correct (released) | `approved → (v+1) drafted → …` | `content correct` |
| Withdraw | `approved → withdrawn` | `content withdraw` |
| Accept answer | new item `drafted → auto_checked → in_review`; approval later as above resolves its reports | `review reports accept-answer`, then `review decide` |
| Draft / synthesize | new items `drafted → auto_checked → in_review` (assigned to the caller) | `draft` / `content synthesize`, then `check`, `review assign` |

Under `human` and `shadow`, nothing in the console can set `approved` automatically; only a
reviewer's explicit decision does.
