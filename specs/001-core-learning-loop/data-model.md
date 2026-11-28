# Data Model: Core Learning Loop

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-11-28

The model is split into three layers:

1. **Content data**: versioned files in `content/`, whose formats are defined in `content-schema/`.
2. **Server data**: Postgres in Supabase, with row-level security (RLS).
3. **Device data**: SQLite plus lesson-pack files on the device.

Every target-language key is a `languageCode` (a BCP 47 tag such as `yo`, or `zz-synthetic` for
the test language).

---

## 1. Content data (`content-schema/`, stored in `content/`)

### LanguageProfile — `content/profiles/<languageCode>.json`

| Field | Type | Rules |
|---|---|---|
| `languageCode` | string | Unique, and valid BCP 47 (`zz-*` reserved for synthetic test languages). |
| `version` | semver | Bumped on any change. Packs record the profile version they were built against. |
| `script` | ISO 15924 code | e.g. `Latn`. |
| `direction` | `ltr` \| `rtl` | |
| `segmentation` | `space` \| `none` \| `custom` | `none` means character-level tokens. `custom` names a generic segmenter strategy, never a language. |
| `segmenter` | `{ strategy: "separators", separators: string[] }` | Required when, and only when, `segmentation` is `custom`. Names a generic strategy; `separators` splits on the declared characters. |
| `dimensions[]` | Dimension | Ordered. Each has `id`, a `labelKey` (locale key) and a `marks[]` definition (below). |
| `dimensions[].kind` | `tone` \| `letter` \| `length` \| `custom` | `letter` covers underdots and spelling. Classification is driven by `marks`, not by `kind`. |
| `dimensions[].marks` | `{ combining: string[], baseLetters?: string[], unmarkedValue?: string }` | For tone: the combining codepoints (e.g. U+0301 high, U+0300 low), with `unmarkedValue: "mid"`. For underdots: combining U+0323, or base-letter pairs. |
| `dimensions[].toneBearing` | `{ vowels: string[], syllabicNasals: string[] }` (optional) | Yoruba: vowels `a e ẹ i o ọ u`; syllabic nasals `n m`. |
| `inputEquivalences[]` | `{ typed: string, canonical: string, dimension: id }` | e.g. `{typed:"o", canonical:"ọ", dimension:"underdot"}`. These apply only when that dimension is `lenient` or `ignore`. |
| `speech` | `{ stripDimensions: id[], maxWordEditRatio: number, defaultAcceptThreshold: number }` | Per-word matching parameters (research A11). For Yoruba: strip `tone`, ratio calibrated in R-05, default threshold 0.6. |
| `reviewBaseline` | string | e.g. `"Standard Yoruba"` (Principle IV). |
| `screenReaderLang` | BCP 47 | The language tag applied to target-language text for screen readers (FR-030). |

The profile is validated by a zod schema, which is also exported as JSON Schema. The engine
refuses a profile that fails validation.

### Course, Unit and Lesson

- **Course** `{courseId, targetLanguage, baseLanguage, version, units: UnitRef[]}`. `courseId` is
  unique. For launch: `yo-from-en`.
- **Unit** `{unitId, order, stage: recognition|mixed|production, lessons: LessonRef[]}`.
- **Lesson** `{lessonId, unitId, order, exerciseIds[10..15], defaultStrictness}`. The rule that
  a lesson has 10–15 exercises is enforced at build time (FR-003).

### Exercise

| Field | Type | Rules |
|---|---|---|
| `exerciseId` | string | Unique within the course. |
| `type` | enum | One of the 14 types in FR-006, FR-007 and FR-008: `wordBankBuild`, `typeTranslation`, `typeMissingWord`, `selectMissingWord`, `chooseTranslation`, `matchPicture`, `matchPairs`, `typeWhatYouHear`, `chooseWhatYouHear`, `buildWhatYouHear`, `listenRepeat`, `readAloud`, `speakTranslation`, `dialogueRespond`. |
| `direction` | `targetToBase` \| `baseToTarget` | Only where applicable. |
| `modality` | `readWrite` \| `listening` \| `speaking` | Derived from `type`. Used for skips and settings (FR-027, FR-028). |
| `promptItemIds[]` | ContentItem refs | |
| `optionItemIds[]` | ContentItem refs | Tiles, options, distractors. |
| `accepted[]` | `{ text: string, itemId }` | At least one. All are approved content (FR-019). |
| `strictness` | `{ [dimensionId]: strict\|lenient\|ignore }` | An author-set value wins. Otherwise the default from FR-017 applies: `lenient` for typed exercises (`typeTranslation`, `typeMissingWord`, `typeWhatYouHear`) at every stage; `strict` for exercises where the marks are shown (tiles, choice, matching). |
| `accessibleAlternative` | `{ kind: text\|skip, itemId? }` | Required when `modality = listening` (FR-032). |
| `speech` | `{ acceptThreshold?: number }` | Speaking exercises only. Falls back to the profile's `defaultAcceptThreshold` (FR-022). |
| `replacementExerciseId` | ExerciseRef | Speaking exercises only. **Required** for audio-dependent speaking types (`listenRepeat`, `dialogueRespond`), and optional for the others. The referenced exercise MUST NOT depend on hearing audio (for example `readAloud` or a text-based exercise for the same item) (FR-032). It is used when the learner cannot listen ("can't listen now" or listening turned off). When speech is unavailable, a non-speaking replacement is used; a speaking replacement, or a missing one, means the exercise is skipped (FR-025). |
| `dependsOnItemIds[]` | derived | The union of all item references. Used for withdrawals (FR-013). |

### ContentItem

| Field | Type | Rules |
|---|---|---|
| `itemId` | string | Stable across versions. |
| `version` | integer | Increases on each correction. |
| `languageCode` | string | `en` for base-language copy inside exercises. |
| `kind` | `text` \| `audio` \| `image` | |
| `text` | string | Stored as NFC. Build fails if `text !== text.normalize('NFC')`. |
| `mediaPath`, `sha256`, `bytes` | | For audio and image items. |
| `provenance` | `{ origin: aiDrafted\|humanAuthored, provider?, model?, promptId?, promptVersion?, author?, createdAt }` | Required (Principle IV). |
| `review` | `{ status, reviewerId?, reviewedAt?, baseline }` | `status` follows the state machine below. |
| `withdrawn` | boolean | True means the item is never presented. |

**Review state machine**:

```text
drafted ──auto-checks──▶ auto_checked ──assign──▶ in_review ──approve──▶ approved
                                                     │                      │
                                                     └─request changes─▶ changes_requested ─edit─▶ drafted
approved ──correct (new version, re-review)──▶ in_review (v+1) ──approve──▶ approved (v+1) [revision feed: corrected]
approved ──withdraw──▶ withdrawn [revision feed: withdrawn]
```

Only `approved`, non-withdrawn items can enter a pack. AI checks can move an item to
`auto_checked` with flags, but **never** to `approved`.

### LessonPack (on disk; the contract is in [contracts/lesson-pack.md](./contracts/lesson-pack.md))

The manifest has this shape:

```text
{packFormat, packId, packVersion, courseId, lessonId, profile: {languageCode, version}, builtAt, releaseKeyId, totalBytes, files[], items[]}
```

- `files[]` entries are `{path, sha256, bytes}`.
- `items[]` entries are `{itemId, version, status:"approved"}`.

`manifest.sig` is an Ed25519 signature over the canonical JSON.

### Speech routing — `ai/config/routing.json` → signed `course-config.json`

Speech routing is set per language, as
`speech.<languageCode> = {source: platform|gatewayTranscribe|gatewayVerify|none, locale?, onDeviceOnly?}`.
`tools/pack build` copies it into each course's signed configuration, so the app knows the source
offline. Launch value for Yoruba: set by R-05. If no source passes, it is `none`.

### RegionalAgePolicy — `content/policy/regional-age-policy.json`

The file has this shape:

```text
{version, countries: {GB:{minAge:13}, US:{minAge:13}, CA:{minAge:13}}, default:{admit:false}}
```

The teen band is `13–17`. The launch markets are the UK, US and Canada only. Adding a market
(Nigeria, after R-14) is a data change to this file, not a code change.

---

## 2. Server data (Postgres, Supabase)

All tables have RLS enabled. Roles come from `auth.jwt()->app_metadata.role`, which is one of
`learner` (the default), `reviewer` or `admin`. Anonymous users are `learner`, with
`is_anonymous = true`.

| Table | Key fields | Access | Notes |
|---|---|---|---|
| `learner_identities` | `id` (= `auth.users.id`), `created_at`, `age_band` (`13-17`\|`adult`), `age_policy_version`, `country`, `reinstall_safe` | The owning learner can read and write. An admin can read. | No date of birth is stored (FR-044). Deleting a row cascades to everything below. |
| `lesson_completions` | (`identity_id`, `lesson_id`), `first_completed_hlc` | Owner | A grow-only set. Rows are never deleted except when the account is deleted. |
| `lesson_unlocks` | (`identity_id`, `lesson_id`) | Owner | A grow-only set. |
| `lesson_attempts` | (`identity_id`, `lesson_id`), `state jsonb`, `hlc`, `device_id` | Owner | Last-writer-wins by (`hlc`, `device_id`). |
| `learner_settings` | (`identity_id`, `key`), `value jsonb`, `hlc`, `device_id` | Owner | Per-key last-writer-wins. `micConsent` is never stored here. |
| `sync_ops_applied` | `op_id` (UUIDv7) PK, `identity_id`, `applied_at` | Function only | Makes sync idempotent (no duplication). Pruned after 30 days. |
| `content_items` | `item_id`, `version`, `language_code`, `kind`, `text`, `media_path`, `provenance jsonb`, `review_status`, `withdrawn` | Read: reviewer, admin. Write: through functions only. | Mirrors the content files for review and audit. |
| `content_review_events` | `id`, `item_id`, `version`, `from_status`, `to_status`, `actor_id`, `actor_role`, `note`, `at` | Append-only. Insert through functions. Read: reviewer, admin. | Audit trail for Principle IV. |
| `content_revisions` | `revision` bigserial, `item_id`, `action` (`corrected`\|`withdrawn`), `new_version`, `affected_packs text[]`, `at` | Read: anyone authenticated (`content_updates` RPC). Insert: admin function. | The revision feed (FR-013). |
| `packs` | `pack_id`, `pack_version`, `lesson_id`, `storage_path`, `bytes`, `manifest_sha256`, `released_at` | Read: authenticated | Download sizes are shown before download (FR-059). |
| `ai_calls` | `request_id`, `task`, `provider`, `model`, `prompt_id`, `prompt_version`, `cost_usd`, `latency_ms`, `env`, `at`, `actor` | Admin | Cost logging (A14). Contains no learner audio or text. |
| `ai_budgets` | `env`, `task`, `period`, `limit_usd` | Admin | Enforced by the gateway. |
| `usage_events` | `id`, `identity_id`, `name`, `props jsonb`, `client_at`, `received_at` | Insert through the ingest function. Read: admin. | `props` has an allow-list schema per event name. Rows for 13–17s without opt-in are rejected. Deleted after 13 months, or with the identity (FR-056). |
| `support_recovery_requests` | `id`, `claimed_email`, `status`, `verified_by`, `resolved_identity_id`, `notes`, `at` | Admin | Account recovery through support (FR-043). Uses the same function surface as the future admin app. |
| `deletion_requests` | `id`, `identity_id`, `source` (`app`\|`web`), `requested_at`, `completed_at` | Function only | Deletion happens in one transaction plus Storage cleanup. The row is kept, with the identity anonymised, as evidence of deletion. |

**Deleting an identity** (FR-048, FR-049, FR-056): one SQL function, `delete_identity(id)`. It runs
in a transaction and:

1. Deletes `learner_identities`, which cascades to progress, settings and usage events.
2. Deletes the `auth.users` row through the admin API in the Edge Function.
3. Records completion in `deletion_requests`.

If any step fails, the whole deletion rolls back and nothing is partly deleted.

---

## 3. Device data (SQLite plus files)

| Table or location | Fields | Notes |
|---|---|---|
| `identity` | `identity_id`, `is_anonymous`, `age_band`, `reinstall_safe`, `device_id` | One row. The credential itself is in secure storage, not SQLite. |
| `age_screen` | `admitted`, `band`, `policy_version`, `country`, `at` | Kept even when the learner is blocked (Assumptions). |
| `completions`, `unlocks` | `lesson_id`, `hlc` | Local copies of the server's grow-only sets. |
| `attempts` | `lesson_id`, `state` (JSON: queue, answered, skipped modalities, position), `hlc` | Written after every answer (FR-036). |
| `settings` | `key`, `value`, `hlc` | Includes `micConsent`, which is never synced, and `wifiOnly`. |
| `sync_outbox` | `op_id`, `op` (JSON), `created_hlc`, `sent_at?` | Retried until the server acknowledges. Never lost. |
| `event_outbox` | `id`, `name`, `props`, `client_at` | Purged when learning events are turned off (FR-055). |
| `packs` | `pack_id`, `pack_version`, `path`, `bytes`, `installed_at` | Deleting a download removes the row and the directory, but not progress (FR-039). |
| `withdrawn_items` | `item_id`, `revision` | Applied from the revision feed. |
| `content_cursor` | `last_revision` | |
| Files `packs/<packId>/` | manifest, sig, lesson.json, media | Installed only after verification. |
| Files `packs/.staging/` | partial downloads | Resumable, and never read by the lesson runner. |

### Answer attempt (in memory, then saved inside `attempts.state`)

The shape is:

```text
{exerciseId, input: {kind: typed|tiles|selected|spoken, value?}, outcome: correct|acceptedWithDifferences|incorrect|skipped,
 differences: [{dimensionId, wordIndex, positions[], expected, actual}],
 words?: [{index, expected, status: recognised|notRecognised}], recognisedShare?}
```

Spoken audio is never saved. Only the outcome is kept (FR-026).

### Lesson attempt state machine (FR-021, FR-027, FR-029)

```text
notStarted → inProgress(queue)
inProgress: answer correct|acceptedWithDifferences → remove from queue
            answer incorrect → re-append to queue end
            skip modality / withdrawn / media failure → remove (skipped)
            queue empty → completed  (appends to completions + unlocks next)
```

A lesson always completes eventually, because skipped exercises leave the queue and the queue
only shrinks or repeats exercises the learner answered incorrectly.
