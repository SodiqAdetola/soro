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
├── ai-routing.json          # optional. Default: no overrides (ai/config/routing.json applies)
└── README.md                # optional notes for maintainers
```

- The directory name MUST equal `languageCode` in every file in it.
- A **base-language bundle** (for example `en`, for the base-language copy inside exercises) needs
  only `approval-policy.json` and `policy-changelog.json`. It has no profile unless the language is
  also used as a course's target language.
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

- **Content type** is the content item's `kind` (`text`, `audio` or `image`). Every kind that the
  language has items for MUST have an entry. There is no fallback entry, so a missing entry is a
  load error (fail closed).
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
- **Rule**: `auto_with_audit` is a load error when `validators.json` lists no validators for that
  content type (FR-066).
- **The launch value** for `yo` and `en` is `shadow` for every content type. The values in `bar`
  above are placeholders. The real bar is set, with a rationale, before the first move to
  `auto_with_audit`.

## `policy-changelog.json`

An append-only array. The first entry records the policy's creation.

```json
[{
  "at": "2026-11-28T12:00:00Z",
  "policyVersion": 1,
  "contentType": "text",
  "from": null,
  "to": "shadow",
  "reason": "created",
  "rationale": "Launch policy (constitution v2.0.0).",
  "evidence": null,
  "actor": "maintainer"
}]
```

- `reason` is one of `created`, `manual` or `autoRevert`.
- A move to `auto_with_audit` MUST carry `evidence`:
  `{ "reportId", "window": {from, to}, "sampleSize", "agreement", "falseApproveRate", "perCheck": {...} }`,
  taken from the backend's agreement report.
- `soro policy sync` appends `autoRevert` entries recorded by the backend
  (`approval_policy_changes`), and bumps `version`. CI fails if the backend has a reversion that
  the file does not record yet. Until the file catches up, the backend's effective state already
  applies (see "Effective policy").

### Effective policy

The bundle file holds the **declared** policy. The backend table `approval_policy_state` holds the
**effective** mode for each (`languageCode`, `contentType`), which is:

- the declared mode, unless an automatic reversion has happened since the declared version was
  published, in which case it is `shadow`;
- automatic reversion therefore takes effect at once, without waiting for a commit.

Re-enabling `auto_with_audit` after a reversion needs a new declared version with fresh evidence,
gathered after the reversion.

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

- `adapter` is a name in the validator registry (`tools/src/validators/registry.ts`). An unknown
  name is a load error.
- `resources[]` are IDs in `resources.json`. A validator may reference only resources whose licence
  audit is `cleared` for the `validation` use (FR-068).
- `informational: true` checks are recorded as evidence and have `weight: 0`. They never affect the
  score or the verdict.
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

- `kind` is one of `corpus`, `dictionary`, `model` or `tool`.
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
    profile: LanguageProfile | null;   // null for base-language bundles
    resources: ResolvedResource[];     // only cleared resources the config references
    options: Record<string, unknown>;
  }): Promise<CheckResult>;
}

type CheckResult = {
  checkId: string; adapter: string; adapterVersion: string;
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
