# Contract: language bundles, approval policies and validators

**Producers**: `soro language add` (scaffold), humans by pull request, `soro policy set` and
`soro policy sync` (policy files only). **Consumers**: `tools/` (pack build, content verify,
check, draft, review), `backend/` (through a generated export), and the app (through the signed
`course-config.json` in each pack).

Spec: FR-061 to FR-068. Constitution: Principles I, II and IV (v2.0.0).

## Layout

```text
content/languages/<languageCode>/
├── profile.json             # LanguageProfile (data-model.md). Required for a course's target language.
├── approval-policy.json     # ApprovalPolicy. Required for every language that has content items.
├── policy-changelog.json    # PolicyChange[]. Append-only. Required with approval-policy.json.
├── validators.json          # optional. Default: { "validators": [] }
├── resources.json           # optional. Default: { "resources": [] }
├── speech.json              # optional. Default: { "source": "none" }
├── tts.json                 # optional. Default: { "provider": "none" } (no audio; T234, T244)
├── ai-routing.json          # optional. Default: no overrides (ai/config/routing.json applies)
└── README.md                # optional notes for maintainers
```

- The directory name MUST equal `languageCode` in every file in it.
- A **base-language bundle** (for example `en`, for the base-language copy inside exercises) needs
  `profile.json`, `approval-policy.json` and `policy-changelog.json` (amended 2026-11-28). Typed
  base-language answers are graded through the same engine path as target-language answers, and
  future base languages (for example French) have marks that typed answers must handle. A base
  profile may declare no dimensions, as `en` does.
- `zz-*` codes are reserved for synthetic test languages. Their bundles are never packed with
  `--env prod`.
- Every part is validated by a zod schema in `content-schema/src/bundle.ts`. The loader
  (`tools/src/lib/bundle.ts`, `loadBundle(contentRoot, languageCode)`) fails closed: an invalid
  required part is an error, and an absent optional part takes the default above (FR-066).
- **No code path names a language** (Principle I). Code receives a `languageCode` and loads its
  bundle. The lint test that enforces this covers `engine/src`, `content-schema/src`,
  `tools/src`, `ai/src`, `frontend/src` and `backend/supabase/functions`.

## `approval-policy.json`

```json
{
  "languageCode": "yo",
  "policyId": "yo.approval",
  "version": 1,
  "contentTypes": {
    "text":  { "mode": "shadow", "bar": { "minAgreement": 0.98, "minSample": 300, "maxFalseApprove": 0.01, "auditWindow": 100 } },
    "audio": { "mode": "shadow", "bar": { "minAgreement": 0.98, "minSample": 300, "maxFalseApprove": 0.01, "auditWindow": 100 } },
    "image": { "mode": "shadow", "bar": { "minAgreement": 0.98, "minSample": 100, "maxFalseApprove": 0.01, "auditWindow": 50 } }
  }
}
```

- **Content types are data.** Each key in `contentTypes` is a content type: a bare item kind
  (`text`, `audio` or `image`), or a finer type under a kind, written with dots (`text.word`,
  `text.sentence`, `audio.word`). The pattern is `^(text|audio|image)(\.[a-z][a-zA-Z0-9]*)*$`.
  The schema has no list of finer types, so adding one is a data change with no code change (see
  "Adding a finer content type").
- **Every item declares its content type** (data-model.md `ContentItem.contentType`). If it
  declares none, its content type is its `kind`. The first segment MUST equal the item's `kind`.
- **Exact match, with no inheritance**: an item is governed by the entry whose key equals its
  content type. There is no fallback to a parent such as `text`. An item whose content type has
  no entry is an error at `soro check`, review, pack build and `content verify`
  (`UNDECLARED_CONTENT_TYPE`). Inheritance is ruled out on purpose: a typo such as `text.sentnce`
  must fail closed, not inherit a looser `text` policy.
- **`mode`** is `human`, `shadow` or `auto_with_audit`. There is no fully automatic mode
  (constitution v2.0.0).
- **`threshold`** is the minimum overall validation score (0–1) for an automated `approve`
  verdict. It defaults to 0.9. Under `shadow` it is the rule whose agreement with human decisions
  is measured, so the evidence is about the exact rule that `auto_with_audit` would enable. A
  change to `threshold` is a new policy version, and evidence gathered under a different threshold
  does not count towards the bar.
- **`auto_with_audit` entries** also need `auditRate`: the share of auto-approved items queued
  for human audit, greater than 0 and at most 1.
- **`bar`** is the evidence bar:
  - to enable `auto_with_audit`, Shadow Mode agreement over at least `minSample` decisions must be
    at least `minAgreement`, and the false-approve rate (automation would approve, the human
    rejected) must be at most `maxFalseApprove`;
  - the policy reverts when agreement over the last `auditWindow` audits falls below
    `minAgreement`, or the false-approve rate rises above `maxFalseApprove`.
- **`version`** increases on every change, including automatic reversions once they have been
  synced into the file. Every past version stays reconstructible from the change log, so the
  policy in force at any moment can be determined.
- **Rule**: `auto_with_audit` is a load error when no non-informational validator in
  `validators.json` applies to that content type (FR-066).
- **The launch value** for `yo` and `en` is `shadow` for every content type. The values in `bar`
  above are placeholders. The real bar is set, with a rationale, before the first move to
  `auto_with_audit`.

### Adding a finer content type

Example: auto-approve single words, and keep sentences on human review. Every step is a data
change.

1. **Declare the types.** Add new policy entries, for example `text.word: shadow` and
   `text.sentence: human`. Entries that add oversight need only a rationale in the change log.
   Keep the `text` entry for as long as any items still use the plain `text` type.
2. **Tag the items.** Tag new drafts with the finer type. The drafting task's prompt frontmatter
   declares the content type it produces (`outputContentType`). To retag an existing item,
   create a new item version: the content type is part of the version, so changing it means
   validation and approval run again under the new type's policy. An approved version is never
   relabelled in place, so relabelling can't move it under a looser policy.
3. **Gather evidence.** Agreement reports group decisions by exact content type, so evidence for
   `text.word` builds up under `shadow`.
4. **Enable automation.** Once the `text.word` evidence meets its bar, move only `text.word` to
   `auto_with_audit`. `text.sentence` stays `human`.

Items approved under the old `text` entry stay approved (FR-064). Their approval record names the
content type and policy version they were approved under.

## `policy-changelog.json`

An append-only array. The first entry records the policy's creation.

```json
[{
  "at": "2026-11-28T12:00:00Z",
  "policyVersion": 1,
  "contentType": "text",
  "from": null,
  "to": "shadow",
  "entry": { "mode": "shadow", "threshold": 0.9, "bar": { "minAgreement": 0.98, "minSample": 300, "maxFalseApprove": 0.01, "auditWindow": 100 } },
  "reason": "created",
  "rationale": "Launch policy (constitution v2.0.0).",
  "evidence": null,
  "actor": "maintainer"
}]
```

- `reason` is one of `created`, `manual` or `autoRevert`. An `autoRevert` always moves to `shadow`.
- `entry` is the content type's full policy entry after the change (`mode`, `threshold`,
  `auditRate`, `bar`; decided 2026-11-29), so every past version, including its threshold and bar,
  can be rebuilt from the log alone. `entry.mode` equals `to`. A change to `threshold` or `bar`
  with the mode unchanged is an ordinary entry (`from` and `to` equal). `from` is null when the
  content type is first declared.
- A move to `auto_with_audit` MUST carry `evidence`:
  `{ "reportId", "window": {from, to}, "threshold", "sampleSize", "agreement", "falseApproveRate", "perCheck": {...} }`,
  taken from the backend's agreement report. `threshold` is the rule the agreement was measured
  under (decided 2026-11-29); it must equal the entry's `threshold`.
- Every entry has a stable `changeId`. For entries that come from the backend, it is the
  `approval_policy_changes` row ID.
- `soro policy sync` runs on the maintainer's machine, signed in with their own admin account. It
  appends the `autoRevert` entries recorded by the backend and bumps `version`; the change merges
  through a pull request. Until it merges, the backend's effective state already applies (see
  "Effective policy"). The drift job below raises an alert until it does.

### Effective policy

The bundle file holds the **declared** policy. The backend table `approval_policy_state` holds the
**effective** mode for each (`languageCode`, `contentType`), which is:

- the declared mode, unless an automatic reversion has happened since the declared version was
  published, in which case it is `shadow`;
- automatic reversion therefore takes effect at once, without waiting for a commit.

Re-enabling `auto_with_audit` after a reversion needs a new declared version with fresh evidence,
gathered after the reversion.

### Publishing and drift detection (CI holds no backend credentials)

**CI never connects to the production backend.** It holds no database credentials, no
service-role key and no admin session. So CI checks only what the repository alone can show, and
every comparison with the live backend runs inside the backend.

**In CI: `soro policy lint`** (repository only, every pull request). It checks that:

- every bundle part is valid against its schema;
- the change log is append-only: compared with the merge base, no entry is edited or removed;
- `version` matches the latest change-log entry, and every past version can be rebuilt from the
  log;
- every `auto_with_audit` entry has a change-log entry whose recorded evidence meets that
  version's bar numerically, uses the same `threshold`, and post-dates the most recent
  `autoRevert` for that content type;
- the validator and resource rules hold, with no `testOnly` adapter and no uncleared resource for
  `auto_with_audit`;
- every item in the repository's fixtures uses a declared content type. Drafts are not in this
  repository (they are private, T290); `soro check` applies the same rule to them.

CI cannot check that recorded evidence is real, or that the backend matches the repository.
Those are the backend's job:

- **Publishing**: the maintainer runs `soro policy publish` after the pull request merges, signed
  in with their own admin account (a normal Supabase Auth session, not the service-role key).
  `policy_publish` re-checks the cited `reportId` against `content_review_events`. Evidence
  numbers that are forged or stale can therefore merge, but can never take effect. A change
  towards more human oversight can be published immediately by `soro policy set`, before the
  pull request merges, so a tightening is never delayed.
- **The drift job**: `policy-drift` is an Edge Function. `pg_cron` runs it daily, and the
  reversion transaction also triggers it at once (through `pg_net`). It reads the bundles from
  this public repository's `main` branch over HTTPS, with no credentials, and compares them with
  `approval_policy_state` and `approval_policy_changes`. It finds:
  1. an `autoRevert` that `main`'s change log does not record yet (looked up by `changeId`);
  2. a declared version on `main` that has not been published, or a published version that is
     not on `main`;
  3. an effective mode that differs from `main`'s declared mode with no unsynced reversion to
     explain it. This is the highest severity.

  For each finding, it opens or updates one GitHub issue (label `policy-drift`, one issue per
  finding). It closes the issue once the finding is resolved, and sets
  `approval_policy_changes.synced_to_bundle` when it sees the entry on `main`.
- **The drift job's credentials**:
  - it uses a fine-grained GitHub token limited to this repository with Issues read and write
    only, stored as a Supabase secret, never in CI;
  - failed fetches are retried on the next run, and three failures in a row open an issue;
  - if the repository ever becomes private, the job also needs a read-only Contents permission on
    the same token.

## `validators.json`

```json
{
  "validators": [
    { "id": "orthography", "adapter": "yotext-orthography", "contentTypes": ["text"], "weight": 1, "options": {}, "resources": ["yotext"] },
    { "id": "restoration", "adapter": "diacritic-restoration-crosscheck", "contentTypes": ["text"], "weight": 1, "options": {}, "resources": ["restoration-model"] },
    { "id": "pronunciation", "adapter": "g2p-pronunciation", "contentTypes": ["text"], "weight": 0, "informational": true, "resources": ["yoruba-g2p"] }
  ]
}
```

- `contentTypes[]` lists the content types a validator applies to. It matches by prefix, so a
  validator for `text` also runs on `text.word`. Prefix matching only ever adds checks, so it
  can't loosen anything.
- `adapter` is a name in the validator registry (`tools/src/validators/registry.ts`). An unknown
  name is a load error.
- `resources[]` are IDs in `resources.json`. A validator may reference only resources whose licence
  audit is `cleared` for the `validation` use (FR-068).
- `informational: true` checks are recorded as evidence and have `weight: 0`. They never affect the
  score or the verdict.
- **Two kinds of check** (added 2026-12-29; 002 research D20). An *integrity* check asks whether the
  record is sound and its file is there (NFC, schema, media, sentence tiles). A failure is a system
  fault: the item is held back and never reviewed, approved or counted. A *quality* check asks
  whether the content is good. Only quality checks make up the score, the agreement figures and any
  automatic approval. A bundle validator is always a quality check.
- Core checks always run for every language and are not listed: NFC, schema, profile-declared marks
  and a lexicon cross-check against approved items. They do not count as validators for the
  `auto_with_audit` rule above.
- Adapters marked `testOnly` (for example `stub`) are refused by `pack build --env prod` and by
  `soro policy set --mode auto_with_audit`.

## `resources.json`

```json
{
  "resources": [{
    "id": "yankari",
    "kind": "corpus",
    "name": "Yankari corpus",
    "source": "<URL or citation>",
    "licence": { "id": "<SPDX or name>", "commercialUse": "unknown", "shareAlike": "unknown", "attribution": "unknown" },
    "audit": { "status": "pending", "auditedAt": null, "auditor": null, "notes": "R-19" },
    "allowedUses": []
  }]
}
```

- `kind` is one of `corpus`, `dictionary`, `model`, `tool` or `reference` (a source consulted for
  facts only, such as a locale standard or an orthography description; added 2026-12-04, T159).
- `audit.status` is one of `pending`, `cleared` or `excluded`. `allowedUses[]` is a subset of
  `validation`, `draftingContext`, `lexiconEvidence` and `lookup`, set by the audit (R-19).
- **Rules** (FR-068), all enforced by the schema:
  - when `status` is not `cleared`, `allowedUses` MUST be empty;
  - when `commercialUse` is `no`, or `shareAlike` is `yes`, `allowedUses` MUST NOT include
    `draftingContext`, so the resource is never used to generate content;
  - `unknown` licence terms block the status `cleared`.

## `speech.json`

```json
{ "languageCode": "yo", "source": "none", "locale": null, "onDeviceOnly": true }
```

- `source` is `platform`, `gatewayTranscribe`, `gatewayVerify` or `none` (research A11).
- The speech thresholds (`defaultAcceptThreshold`, `maxWordEditRatio`) stay in the bundle's
  `profile.json` under `speech`, because the engine's scorer reads them from the profile
  (contracts/engine-api.md). R-05 calibrates them per language.
- `pack build` copies the resolved speech setting into the signed `course-config.json`.

## `tts.json`

Text-to-speech provider and voices, all as data (decided 2026-11-29; T244; several voices decided
2026-12-05, FR-106). Switching provider or voice is a change to this file only; the next
`soro audio regenerate` makes new clips, which are approved like any other version.

```json
{
  "languageCode": "yo",
  "provider": "google",
  "model": "gemini-3.8-flash-tts",
  "voices": [
    {
      "key": "tola",
      "character": "Tola",
      "role": "London cousin",
      "voiceId": "voice_hnw6tcazuaqa",
      "design": "docs/audio/voice-characters.md#tola",
      "style": null
    }
  ],
  "sampleRateHz": 24000,
  "phoneticInput": { "supported": false, "formats": [] },
  "pronunciation": {
    "carrierPhrase": "Ọ̀rọ̀ náà ni… {word}.",
    "temperature": 1,
    "takes": 1
  },
  "g2p": null
}
```

- `provider` names an adapter registered in `ai/` (`google`, `elevenlabs`), or is `"none"`, in
  which case every other field is absent and the language has no audio (T234). The exercise
  generator is then given `audio: false` and makes no `listenAndType` exercise
  (contracts/engine-api.md "Exercise generation").
- `voices` lists one or more voice characters (FR-106). Each has:
  - `key`: a stable lower-case name (`[a-z0-9-]`), used to assign items to voices. It is never
    reused for another character, and it does not change when the provider's voice is recreated.
  - `character` and `role`: who the voice is (for reviewers and docs; never sent to the provider).
  - `voiceId`: the provider's voice ID (for Google, a designed voice such as `voice_hnw6tcazuaqa`).
    It may hold the placeholder `TO_CONFIRM`; synthesis refuses it (`VOICE_NOT_CONFIRMED`) before
    any provider call.
  - `design`: where the voice's design description is recorded (docs/audio/voice-characters.md),
    so the voice can be recreated if the provider deletes it.
  - `style`: a natural-language style for providers that take one, or null. **Null for Yoruba**
    (decided 2026-12-05: the designed voices carry their accents, and a style prompt gave Tola and
    Kemi a Yoruba accent in English). The field stays for future use; the Google adapter refuses a
    non-null style rather than send it.
  Keys and voice IDs are unique within the list.
- `selfIntroductions` (optional; added 2026-12-27): target-language lines in which a character
  introduces themselves, each with one `{name}` (NFC), e.g. `"Orúkọ mi ni {name}"`. A sentence
  that contains one with a character's name (the profile's `properNames`, either form) is voiced
  by that character's voice (`voiceKey`), instead of the assignment below. Each `properNames`
  `voiceKey` must be a key in `voices`.
- **Proper names** (added 2026-12-27): before synthesis, each character's name in its `display`
  form is replaced by its marked `spoken` form; the provider is given that text, the clip's
  fingerprint covers it, and `speechInput.text` records it. The displayed text never changes.
- **Voice assignment** (FR-106; T298): each spoken text item (a learning-item form or a sentence)
  gets the voice whose key scores highest in a SHA-256 hash of the item ID and the key
  (rendezvous hashing): deterministic, balanced, and stable when voices are added or removed. Once
  an item has a clip, its next versions keep that clip's voice (`provenance.voiceKey`) for as long
  as the key is listed. There is one clip per item, whatever the number of voices.
- `speakingRate` and `pitch` are optional, for providers that have them. The Google adapter refuses
  them (Gemini TTS has no such controls).
- Provider-specific settings that have no field here go in an optional `providerSettings` object
  (for ElevenLabs: `stability`, `similarityBoost`, `style`; for Google: none), validated by the
  adapter's own schema.
- `pronunciation` (optional; decided 2026-12-26; T300) holds how target-language **lesson clips**
  are made. It is language-agnostic; the Yoruba values above (variant A, the default for every
  language since T301) are the example. Add other settings only if a language fails the
  listening test (docs/languages/adding-a-language.md).
  - `carrierPhrase`: a short target-language lead-in with a pause and exactly one `{word}` slot,
    NFC. Each learning-item form is spoken inside it, and everything before the word is trimmed
    at the pause (with a short fade); the cut positions go into the clip's provenance (`trim`).
    A clip with no clear pause is not trimmed and is reported for review; the fix is a new take,
    which the reviewer picks. Sentence clips are spoken whole. Absent: forms are spoken alone.
    Any clip longer than 2 s plus 0.2 s a letter of what was spoken is flagged `CLIP_TOO_LONG`.
  - `lessonStyle`: an optional pronunciation-only instruction sent **only** with target-language
    lesson clips (forms and sentences), never with base-language lines (for example the reference
    script), and never in the spoken text: the Google adapter sends it as `speech_metadata.style`
    on the Interactions API (inline style text is read aloud; T301). Each voice's own `style`
    stays null. Not set for Yoruba.
  - `languageCode`: an optional speech language code for the provider, set only when the provider
    is shown to accept it and it helps (Gemini accepted `yo-NG` in T301; Yoruba does not use it).
  - `temperature`: 0 to 2, default 1.
  - `takes`: how many takes to make of each clip, default 1 (at most 5). Takes are drafted as
    successive versions of the audio item; the reviewer approves the best.
  The per-item `speechInput` override (FR-084) stays the last resort for a word a voice keeps
  getting wrong.
- **Text gate** (T300): before any provider call, the text must be the approved version's text of
  the item, NFC, with only the combining marks the profile lists; anything else is refused
  (`TEXT_NOT_APPROVED_FORM`).
- `phoneticInput.formats` lists the phoneme formats the provider accepts for these voices (for
  example `"ipa"`), as R-13 found. `--input phonemes` (T243) is refused when it is empty.
- `g2p` is `{ "adapter": "<registered name>", "format": "ipa" }` or null (FR-084, T243).
- **Fingerprint** (T247): a clip's fingerprint covers the language, the provider, model, the
  item's **assigned voice** (`voiceId` and `style`) and every shared setting sent to the provider
  (`sampleRateHz`, `phoneticInput`, `speakingRate`, `pitch`, `providerSettings`, and from
  `pronunciation` the temperature and language code), with the text, speech input and how the clip
  was rendered (the carrier phrase and lesson style used, and the take number). Changing any of them means new clips for the items they affect; adding a voice,
  or editing a character's name, role or design reference, changes no other item's clip.
- This file is read by `tools/` only. It is not copied into packs or the backend export: neither
  the app nor the backend ever calls a text-to-speech provider (research A12).

## `ai-routing.json`

`{ "languageCode": "yo", "tasks": { "draft.sentence": { "provider": "…", "model": "…" } } }`. The
router merges these over the defaults in `ai/config/routing.json`. Per-language overrides may only
name providers registered in `ai/`.

## Delivery to the app and backend

- **App**: `pack build` writes `course-config.json` =
  `{ courseId, language: { profile, speech } }` from the target language's bundle. The app loads
  profile and speech settings only from this signed file, so it ships no language files of its own.
- **Backend**: `soro language export` generates
  `backend/supabase/functions/_shared/languages.generated.json` (speech routing and AI routing
  overrides only). It is never hand-edited, and CI fails if it is out of date.

## Validator interface (`tools/src/validators/interface.ts`)

```ts
interface Validator {
  readonly adapter: string;            // registry name, never a language name
  readonly version: string;            // recorded with every result
  readonly testOnly?: boolean;
  validate(req: {
    item: ContentItem;                 // NFC text or media reference
    profile: LanguageProfile;          // base-language bundles have one too (amended 2026-11-28)
    resources: ResolvedResource[];     // only cleared resources the config references
    options: Record<string, unknown>;
  }): Promise<CheckResult>;
}

type CheckResult = {
  checkId: string; adapter: string; adapterVersion: string;
  kind?: 'integrity' | 'quality';     // content-schema `checkKindOf` when absent
  verdict: 'pass' | 'flag' | 'fail' | 'error';
  score: number;                       // 0–1
  details?: { wordIndex?: number; message: string; expected?: string; actual?: string }[];
};

type ValidationResult = {
  runId: string; itemId: string; itemVersion: number; at: string;
  score: number;                       // weighted mean of non-informational checks
  verdict: 'approve' | 'review';       // 'approve' only if no check is 'fail' or 'error' and score ≥ threshold
  checks: CheckResult[];
};
```

- `error` (crash, timeout or malformed output) counts as a failure, so the item goes to a human.
- **Subprocess adapter** (`tools/src/validators/subprocess.ts`): it runs a pinned tool from
  `tools/python/` as `python -I -m <module>`, with JSON on stdin and stdout and a timeout. It has
  no network access in tests, and Python never ships in the app. CI tests use recorded outputs
  (fixtures), so CI needs no Python.
- **The `stub` adapter** (`testOnly`) is deterministic and driven by `options` (for example, flag
  items containing a configured substring). The synthetic bundle uses it.
- The automated verdict is computed in the same way under every mode, using the policy's
  `threshold`. Only `auto_with_audit` acts on it.
