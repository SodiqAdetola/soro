# Contract: `backend/` functions

`backend/` runs on Supabase. Functions are either Postgres RPCs (security-definer functions that
check roles explicitly) or Edge Functions (`/functions/v1/<name>`).

- **Auth**: every function requires a Supabase JWT, except the web-deletion endpoints.
- **Roles**: `learner`, `reviewer` and `admin`, taken from `app_metadata.role`.
- **Clients**: the app, `tools/`, and the future admin app (spec 002) all use these same
  functions. CLI-only operations are not allowed.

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
| `sync_pull` | RPC | learner (owner) | `{sinceHlc}` → `{completions[], unlocks[], attempts[], settings[], serverHlc}` |

The `SyncOp` kinds are: `completeLesson`, `unlockLesson`, `putAttempt`, `putSetting`. Every op
carries `{opId, hlc, deviceId}`.

## Content delivery and updates

| Function | Kind | Role | Output |
|---|---|---|---|
| `list_packs` | RPC | authenticated | `[{packId, packVersion, lessonId, totalBytes}]` |
| `pack_download_url` | Edge | authenticated | Signed URLs per file (short TTL) |
| `content_updates` | RPC | authenticated | `[{revision, itemId, action, newVersion, affectedPacks}]` since the cursor |

## Content review and administration

These functions serve `tools/` now and spec 002 later.

| Function | Role | Effect |
|---|---|---|
| `content_submit_drafts` | admin (tools CI identity) | Inserts items as `drafted` with provenance. |
| `content_record_checks` | admin | `drafted → auto_checked` with flags (it never approves). |
| `content_assign_review` | admin | `auto_checked → in_review`, with a reviewer assigned. |
| `content_review_decision` | reviewer (assigned to the item's language) | `in_review → approved \| changes_requested`, with a note. |
| `content_correct` | admin | Creates version v+1 in `in_review`. Once it is approved, a `corrected` revision is appended. |
| `content_withdraw` | admin | Sets `withdrawn`, appends a `withdrawn` revision, and records the reason. |
| `content_audit` | reviewer, admin | Shows an item's history and provenance. |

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
