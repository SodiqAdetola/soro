# Contract: `backend/` functions

`backend/` runs on Supabase. Functions are either Postgres RPCs (security-definer functions that
check roles explicitly) or Edge Functions (`/functions/v1/<name>`).

- **Auth**: every function requires a Supabase JWT, except the web-deletion endpoints.
- **Roles**: `learner`, `reviewer` and `admin`, taken from `app_metadata.role`.
- **Clients**: the app, `tools/`, and the future admin app (spec 002) all use these same
  functions. CLI-only operations are not allowed.
- **CI holds no backend credentials.** No database URL, no service-role key and no admin session.
  CI runs only the local Supabase stack for tests. Every operation on the production backend is
  run by a signed-in maintainer or reviewer, or by a scheduled backend job.

## Identity and accounts

| Function | Kind | Role | Input → Output | Spec |
|---|---|---|---|---|
| Supabase Auth `signInAnonymously` | Auth | – | → session | FR-040 |
| `register_identity` | RPC | learner | `{ageBand, agePolicyVersion, country, deviceId, reinstallSafe}` → `{identityId}` | FR-040, FR-044 |
| Email code: `signInWithOtp` / `verifyOtp`, or linking via `updateUser({email})` (R-02) | Auth | learner | email → code → session (same user ID when linking) | FR-043, FR-045 |
| Google and Apple: `linkIdentity` / `signInWithIdToken` | Auth | learner | provider token → session | FR-043 |
| `merge_anonymous_into_account` | Edge | learner (authenticated as the target account) | `{anonymousRefreshProof, ops[]}` → `{merged: true}`. Applies the anonymous op-log through the engine merge, then deletes the anonymous identity. | FR-045 |
| `delete_my_identity` | Edge | learner | `{confirm: true}` → `{deleted: true}`. Transactional, with nothing partly deleted. | FR-048, FR-049 |
| `web_deletion_request` | Edge (public) | – | `{email}` → sends a code; `{email, code}` → deletes. Rate-limited. | FR-049 |
| `support_recover_account` | Edge | admin | `{requestId, verifiedIdentityId, newEmail}` → `{ok}`. Recorded in `support_recovery_requests`. | FR-043 |

## Sync

| Function | Kind | Role | Input → Output |
|---|---|---|---|
| `sync_push` | RPC | learner (owner) | `{ops: SyncOp[]}` → `{appliedOpIds[], serverHlc}`. Idempotent by `opId`. Uses the engine merge semantics. |
| `sync_pull` | RPC | learner (owner) | `{sinceHlc}` → `{completions[], unlocks[], attempts[], settings[], itemOutcomes[], serverHlc}` |

The `SyncOp` kinds are: `completeLesson`, `unlockLesson`, `putAttempt`, `putSetting` and
`recordItemOutcomes` (added 2026-11-29, FR-073). Every op carries `{opId, hlc, deviceId}`, where
`opId` is a UUID and `hlc` is the engine HLC string (`<wallMs:15>.<counter:5>.<deviceId>`), whose
last part must equal `deviceId`. Implemented in `0004_sync_rpc.sql` (T074, T209):

- **Validation**: every op must have exactly the fields of its kind; IDs must match
  `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`; at most 500 ops per call and 50 items per
  `recordItemOutcomes`. `putAttempt.state` is null (a cleared attempt) or the engine
  `AttemptState` fields only, never the saved answers. `putSetting.value` is a scalar. A batch
  with any invalid op is rejected whole (`VALIDATION`) and applies nothing.
- **Writes only through `sync_push`**: learners can read their own progress rows and cannot
  insert, update or delete them directly, so the validation cannot be bypassed.
- **Idempotence**: `sync_ops_applied` is keyed by (identity, `opId`); an op already applied is
  acknowledged and skipped. `micConsent` settings are acknowledged and never stored.
- **Cursor**: every row records the server clock (`server_hlc`, one tick per push, taken under a
  per-identity lock). `sync_pull(sinceHlc)` returns rows changed after it and `serverHlc`, the
  cursor for the next pull, so a row that arrives late with an old device HLC is never missed.
- **Parity**: `backend/tests/functions/sync-parity.test.ts` pushes random multi-device op logs
  in random batches, shuffled and repeated, and checks that `sync_pull` equals the engine's
  `applyOps`. The one difference: two writes with the same HLC and different values (which a
  correct device never produces) keep the stored value, where the engine picks by canonical JSON.
- **Errors** from RPCs: the exception message is the code (`VALIDATION`, `FORBIDDEN`) and the hint
  is its locale key.
`recordItemOutcomes` carries `{courseId, lessonId, exerciseId, inputKind, items: [{outcomeId,
learningItemId, outcome, dimensionIds}]}` and inserts into `learning_item_outcomes`, ignoring
`outcomeId`s already present (a grow-only set). Its payload schema rejects any field that could
carry answer text.

## Content delivery and updates

| Function | Kind | Role | Output |
|---|---|---|---|
| `list_packs(courseId)` | RPC | authenticated | `[{packId, packVersion, lessonId, totalBytes}]`, latest version per pack |
| `pack-download-url` | Edge | authenticated | `{packId, packVersion, paths[]}` or `{courseId, courseVersion, paths[]}` → `{urls: {path: url}, expiresInSeconds: 300}`. Paths are confined to the pack's directory. |
| `latest_outline(courseId)` | RPC | authenticated | `{courseId, courseVersion}` or null (T190) |
| `content_updates(sinceRevision)` | RPC | authenticated | `[{revision, itemId, action, newVersion, affectedPacks}]` after the cursor, oldest first, at most 1000 |

## Content review and administration

These functions serve `tools/`. The review console (spec 002) uses them only through `tools/`: its
local bridge runs the same `soro` commands with the reviewer's own session, so it adds no
function and no other way in.

| Function | Role | Effect |
|---|---|---|
| `content_submit_drafts` | admin (maintainer session) | Inserts items as `drafted` with provenance. Media must come with its file's `sha256` and `bytes` (`0015_media_records.sql`, 2026-12-29). |
| `content_record_media` | admin | Fills in the `sha256` and `bytes` of a media item submitted without them, once; it never replaces a value (`CONFLICT`). Added 2026-12-29. |
| `content_record_checks` | admin | `drafted → auto_checked`. It stores the ValidationResult (score, verdict and per-check results) in the item's approval record and in a `validation` event. It never approves. |
| `content_record_recheck` | admin | A new ValidationResult for an item in `auto_checked` or `in_review`, after its record or a check was fixed. It replaces the result in the approval record and appends a `validation` event; the status does not change. Anything decided is `CONFLICT`. Added 2026-12-29. |
| `content_auto_approve` | admin | `auto_checked → approved`, with `approver: {kind: automated, policyId, policyVersion}`, **only if** `approval_policy_state.effective_mode` for the item's language and content type is `auto_with_audit`, the verdict is `approve` under that version's threshold, and no check failed or errored. Otherwise it returns `FORBIDDEN` and the item stays for human review. It samples the item into `content_audit_queue` at `audit_rate`, using a seeded, recorded draw. |
| `content_assign_review` | admin | `auto_checked → in_review`, with a reviewer assigned: the item's latest version and, since `0013_assign_takes.sql` (spec 002 T048), every other take of it (`provenance.take`) waiting for review, so the reviewer can choose between takes. |
| `content_review_decision` | reviewer (assigned to the item's language) | `in_review → approved \| changes_requested`, with a note. It records the human approver and the policy in force (`policy: {policyId, policyVersion, mode}`, sent by `tools/` from the bundle; from 0009 `content_policy_check` compares it with `approval_policy_state` on the server and refuses a mismatch with `POLICY_MISMATCH`, T181, T182), and, when a validation result exists, `automated_verdict`, `human_decision` and `agreed` (FR-062). Approving a correction appends a `corrected` revision. |
| `content_audit_decision` | reviewer (item's language) | Confirms or rejects a sampled automated approval and records agreement. Afterwards it recomputes agreement over the policy's `auditWindow`. If it is below the bar, it sets `effective_mode = shadow` in the same transaction and appends an `autoRevert` row to `approval_policy_changes` (FR-063). Already approved items are unchanged. |
| `content_agreement_report` | reviewer, admin | Agreement rate, false-approve rate, confusion matrix and sample size per language, content type and check, over a window. Returns a `reportId` that can be cited as evidence. |
| `content_policy_state` | reviewer, admin | Declared and effective policy per language and content type. |
| `policy-drift` (Edge, scheduled) | none: `pg_cron` daily, plus a `pg_net` call from the reversion transaction | Compares `main`'s bundles (public HTTPS, no credentials) with `approval_policy_state` and `approval_policy_changes`. It opens, updates and closes `policy-drift` GitHub issues with a repository-scoped, Issues-only token kept in Supabase secrets, and sets `synced_to_bundle` (contracts/language-bundle.md). |
| `policy_publish` | admin (maintainer session; never CI, never the service-role key) | Publishes a declared policy version from a bundle. Moving to `auto_with_audit` is refused (`EVIDENCE_INSUFFICIENT`) unless the cited `reportId` meets the bar and was produced under the same threshold, after any reversion. It writes `approval_policy_changes`. Signature (T182): `policy_publish(policy, changes)`, the bundle's `approval-policy.json` and this version's change-log entries. |
| `content_correct` | admin | Creates version v+1 in `drafted`, which is validated and approved again under the policy in force. Once it is approved, a `corrected` revision is appended. |
| `content_withdraw` | admin | Sets `withdrawn`, appends a `withdrawn` revision, and records the reason. |
| `content_audit` | reviewer, admin | Shows an item's history and provenance. |

### Problem reports and error rates (FR-098, FR-099; added 2026-11-30)

These use the existing Postgres project only: no new service and no scheduled cost.

| Function | Kind | Role | Input → Output |
|---|---|---|---|
| `report_problem` | RPC | learner | `{reportId, languageCode, courseId, lessonId, packVersion, exerciseId, itemIds[], reason, typedAnswer}` → `{accepted: true}`. Exactly these fields. `reportId` is a **UUIDv4** (it encodes no time); other values are refused. `typedAnswer` is the learner's typed answer to that exercise, NFC, at most 200 Unicode code points counted after NFC (the same count as the answer field and the `typed_answer` column check), or null when the answer was not typed (tiles, choices, speech) or none was given; it is exactly what the report screen showed. Idempotent on `reportId`. Only the date of receipt is kept. The caller's identity, device and HLC are **neither stored nor used**: no quota row, log or other record ties a report to who sent it. Rate limits are keyed to no one: the device sends at most 20 a day (counted on the device, data-model.md `report_outbox`), and the server refuses with `RATE_LIMITED` past 100 open reports for one exercise or 2,000 reports in a day in all. |
| `problem_reports_list` | RPC | reviewer (own languages), admin | `{languageCode?, status}` → reports grouped by exercise: reason counts, item IDs, the typed answers sent (each with its reason), first and last date. Nothing identifies a learner. |
| `problem_reports_resolve` | RPC | reviewer (own languages), admin | `{exerciseId, reportIds[], resolution: corrected\|withdrawn\|noAction, note}` → resolves them. Corrections themselves go through `content_correct` / `content_withdraw`. |
| `content_item_error_rates` | RPC | admin (the maintainer's own session) only | `{courseId, month, excludeLessonIds[]}` → `[{learningItemId, learners, answers, errorRate}]`. `month` is `YYYY-MM`, a whole calendar month (UTC) that has **ended**; a current or future month, or any other window, is refused (`VALIDATION`), so overlapping periods cannot be compared. Aggregated from `learning_item_outcomes` whose `hlc` falls in that month; skipped outcomes and `excludeLessonIds` (jump-ahead tests) are left out. Only identities whose **synced** `learner_settings` `learningEvents` value is `true` when the query runs are counted; an identity with it `false` or with no synced value is never counted (no age-band guess), so an opt-out applies to past outcomes too. Items answered by fewer than **10** distinct counted learners in the month are omitted; the minimum is fixed, not a parameter. Reviewers, learners and every other role are refused. No identity in the output, no per-learner rows, nothing stored, never published. |

## Runtime AI and usage events

| Function | Role | Input → Output | Notes |
|---|---|---|---|
| `ai-gateway/speech-check` | learner | multipart audio + `{exerciseId, languageCode, mode: transcribe\|verify}` → `{candidates[]}` or `{phraseIndex, words[]}`, or `{unavailable: true}`. Per-word scoring is done by the engine (on the device, or in the gateway with the same engine code). | The audio is streamed to the provider and never written to storage. The provider runs with zero retention (A11). The cost is logged in `ai_calls`. The budget guard returns `unavailable` when the budget is exceeded. |
| `usage_events_ingest` | learner | `{events[]}` → `{accepted, rejected}` | Validates each event against its allow-list. Rejects all events for an identity aged 13–17 that has not opted in (FR-055). |

## Error model

Every function returns `{error: {code, messageKey}}`. `messageKey` is a locale key; functions
never return user-facing English (Principle V).

The codes are: `RATE_LIMITED`, `OFFLINE_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`,
`BUDGET_EXCEEDED`, `VALIDATION`.
