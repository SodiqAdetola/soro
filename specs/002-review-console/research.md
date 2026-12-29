# Research: Soro Review Console

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-12-27

Each decision lists what was chosen, why, and what else was considered. Facts about the existing
system are taken from feature 001 (contracts/tools-cli.md, contracts/backend-api.md,
data-model.md) and the code as of `1e2dbb2`.

## What the existing system already gives us

| Need | Already there | Where |
|---|---|---|
| Every review action | A `soro` command whose `run(values, ctx) → Outcome` holds all the logic | `tools/src/commands/*`, `tools/src/lib/command.ts` |
| Reviewer identity and languages | `content_reviewers`, `content_reviewer_languages()`, RLS on `content_items` | `backend/supabase/migrations/0007_review.sql` |
| Decisions with a reviewer's own session | `content_review_decision`, `content_audit_decision`, `problem_reports_list`, `problem_reports_resolve` | contracts/backend-api.md |
| Admin-only operations | `content_submit_drafts`, `content_record_checks`, `content_assign_review`, `content_correct`, `content_withdraw`, `content_item_error_rates` | contracts/backend-api.md |
| Spend and caps | `ai/config/budgets.json`, cost log `~/.soro/ai-calls.jsonl`, `createBudgetGuard` | `tools/src/lib/ai.ts` |
| Provider key | macOS Keychain item `soro-gemini-api-key` | docs/dev/gemini-api-key.md |
| Takes and cut positions | Takes are successive versions of an audio item; `provenance.settings.take` and `provenance.trim.cutSec` | 001 data-model.md `provenance` |
| Spot checks | `spot-checks.json` in the private repository, `spotCheckCoverage`, `unitScope` | `tools/src/lib/spot-check.ts` |
| Learner exercise UI | React Native components that depend on `react-native`, the engine, the theme and i18n only | `frontend/src/exercises`, `frontend/src/ui` |

What is **not** on the backend today, and is read from the reviewer's disk: the grouping of
content items into learning items and sentences (`sentences.json`, `learning-items.json`,
drafts run files), spot checks (`spot-checks.json`), audio clips (local clip cache until
001 T248), generated lessons and exercises, plans and the spine.

## D1. Architecture: a static browser app plus a local command bridge

**Decision**: The console is two parts.

1. **The browser app** (`console/`): a static single-page app. It signs the reviewer in to Soro
   directly (publishable key only) and holds only that session.
2. **The local bridge** (`soro console`, in `tools/`): a small HTTP server started from the
   terminal. It serves the built app and a JSON API under `/local/v1/`. Each API operation calls
   one existing `soro` command's `run(values, ctx)` in-process, with the caller's own access
   token as the session (`SORO_ADMIN_ACCESS_TOKEN` in `ctx.env`, as the CLI uses today).

**Rationale**: Calling `command.run` with the same `values` is the only way to guarantee FR-007
(same records, same refusals) without duplicating logic. The browser never holds a key: the
bridge reads the provider key from the Keychain only for a confirmed run (D7). The app is static,
so it can later be hosted (D3).

**Alternatives considered**:
- *Browser calls the backend directly for everything*: would re-implement `review decide`
  (policy lookup from the bundle, per-part loop, `--except`, pass rules), `spot-check record`,
  `pack build` and more in the browser. Duplicates logic, breaks FR-007.
- *Shell out to `pnpm soro … --json`*: same logic, but slower (a process per keypress),
  harder to test, and argument quoting becomes an injection surface. In-process `run` is simpler.
- *Electron/Tauri desktop app*: a new runtime and packaging for no gain; the browser is enough.

## D2. Console app stack: Expo (web only), reusing the learner app's components

**Decision**: `console/` is an Expo Router app built for the web only (`expo export -p web`,
static output), on the same SDK and TypeScript as `frontend/`. It imports the learner app's
exercise components, UI primitives, generated theme and i18n setup from `@soro/frontend` through
explicit subpath exports. It adds `react-dom` and `react-native-web` (free, open source).

**Rationale**:
- FR-031 asks for a preview **exactly** as a learner would see it. Rendering the real exercise
  components with the real engine is the only way to get that without a second implementation.
- The design system is already a generated typed theme (`theme.generated.ts`); reusing it keeps
  FR-036 automatic.
- One toolchain (Metro, jest-expo, react-intl) for the maintainer to know.
- Static export fits D3.

**Alternatives considered**:
- *Vite + React DOM*: lighter for a desktop app, but the preview would need its own exercise
  components (not "exactly as a learner would") or a fragile react-native-web alias setup
  around Expo modules. Rejected.
- *Run the learner app itself on Expo web in a preview mode*: drags SQLite, secure store, sync
  and identity into a web build. The console needs only the exercise and lesson runner layer.

**Consequence**: the lesson runner in `frontend/` must be separated from its storage
(`../db`, `../packs/installed`) behind injected ports, so the console can drive it with an
in-memory, record-nothing store (FR-032). This is a refactor of the app, covered by its existing
tests plus new ones (plan Complexity Tracking).

## D3. Future hosting of the review-only features (FR-005a, FR-005b)

**Decision**: Every review-only screen (text review, audio review, spot checks, problem reports,
preview) talks to a single typed port, `ReviewGateway`, and to nothing else. Owner-only screens
talk to a separate `OwnerGateway`. Today both are implemented by the local bridge. The owner-only
screens and `OwnerGateway` live in their own route group and module, and a build flag
(`SORO_CONSOLE_MODE=local|hosted`) leaves them out of a hosted build entirely; a test checks the
hosted build contains no owner-only route or module.

`ReviewGateway` operations are each one of: a reviewer-role backend function, a read the
reviewer's RLS allows, or a read of content that would need to come from the backend in a hosted
build. The hosted adapter is future work.

**Known gaps a hosted adapter would need to close** (recorded, not built now):
1. Grouping of items into learning items and sentences, generated lessons and exercises: on disk
   today; would need to come from the backend (for example the private content uploaded with the
   drafts, or private Storage) through RLS.
2. Spot checks: a file in the private repository today; would need a backend table and function.
3. Clips: local cache today; private Storage arrives with 001 T248, readable by signed URL.
4. Corrections, accept-answer drafts and withdrawals: the backend functions are admin-only
   today, and automatic checks (some Python validators) run on the maintainer's Mac. A reviewer
   on a hosted site could approve, request changes and dismiss reports, but not correct, until a
   backend function and a server-side check path exist.
5. CORS on the Edge Functions the gateway calls.

**Rationale**: A port boundary costs little now and makes the later step a new adapter, not a
rewrite. Closing the gaps now would add backend tables, functions and Storage work the spec puts
out of scope.

**Alternatives considered**: build the hosted adapter now (out of scope, and blocked by gaps 1–4);
no boundary (the later step becomes a rewrite).

## D4. Sign-in and authorisation

**Decision**:
- The browser signs in with Supabase Auth email code (`signInWithOtp` / `verifyOtp`), the same
  method the learner app uses for accounts. Anonymous sign-in is never offered. The session is
  kept in `sessionStorage` (closing the browser ends it), refreshed by supabase-js.
- Every bridge request carries `Authorization: Bearer <access token>`. The bridge verifies it by
  calling Supabase `GET /auth/v1/user` (cached for 60 s per token), and reads the caller's
  reviewer ID and languages from `content_reviewers` with that same token (RLS `select_self`).
  A caller not in `content_reviewers` gets `403 NOT_A_REVIEWER`.
- Owner-only operations additionally require `app_metadata.role = admin`. The backend checks the
  same roles again on every function call; the bridge check is for a clear message and to avoid
  starting a paid run that the backend would then refuse.
- Language scope (FR-002) is applied by the bridge to every list it returns, and enforced again
  by RLS and the reviewer functions.

**Rationale**: Uses the reviewer's own session end to end (FR-005), no new auth system, no
service-role key anywhere.

**Alternatives considered**: a local password or per-launch token only (no identity, decisions
could not be attributed); OAuth providers (email code already works and is free).

## D5. Keeping the bridge local and safe

**Decision**:
- Bind to `127.0.0.1` only (never `0.0.0.0`), port 4317 by default (`--port`).
- Refuse any request whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>` (stops DNS
  rebinding), any request whose `Origin` is present and not the console's own, and any non-GET
  API request without `Origin`.
- A random **per-session console token**, generated by each start of `soro console`, held in
  memory only and passed to the browser in the startup URL's fragment, is required on every API
  call (`X-Soro-Console-Token`). A page or process that did not get the startup URL cannot call
  the API even from the same machine (decided 2026-12-27; contracts/local-api.md "Local server
  security").
- Every action that spends money or publishes needs its own confirmation in the UI, every time,
  bound to a single-use estimate or build ID (decided 2026-12-27).
- Tokens travel in a header, never a cookie, so a cross-site page cannot ride on the session.
- Strict `Content-Security-Policy`: scripts and styles from self only; `connect-src` self and the
  Soro backend URL; `media-src` self and `blob:`.
- Request bodies validated with zod before any command runs (Principle IX). Values are passed to
  `run` as a typed object; nothing is ever passed to a shell.
- File reads are confined to the courses root, drafts directory and clip cache, resolved and
  checked against those roots (no `..`).

**Rationale**: FR-001 and the "not reachable from another computer" edge case; standard
localhost-server hygiene.

## D6. Long runs (drafting, synthesis, build) as jobs

**Decision**: An operation that can take more than a few seconds runs as a **job**: the bridge
starts it, returns a `jobId`, and the browser polls `GET /local/v1/jobs/<id>` every second for
progress and the final `Outcome`. One paid job (draft or synthesize) runs at a time; a second is
refused with `JOB_RUNNING`. Jobs live in memory only; spend is already recorded per provider call
by the budget guard, so an interrupted job loses nothing that was paid for.

Access tokens expire (1 hour). Each poll carries the browser's current token, and the bridge
hands the newest token from the same user to the running job's context, so a long job keeps a
valid session. A job is not started if the token expires within 5 minutes and cannot be
refreshed.

**Alternatives considered**: server-sent events (more moving parts for a one-user tool);
a persistent job store (YAGNI: one reviewer, one machine).

## D7. Cost confirmation and the provider key (FR-012 to FR-014, SC-006)

**Decision**: Paid runs are two steps.
1. `POST …/estimate` runs the command in a new **estimate mode** (no provider call) that
   returns: what will be produced, how many calls, the upper-bound cost (the same per-call
   estimate the budget guard already uses), clips already in the generation cache (cost 0), the
   cap in force, spent this month and left. The bridge stores the estimate for 10 minutes under
   an `estimateId` with a hash of its inputs.
2. `POST …/run {estimateId}` starts the job only if the estimate exists, is unexpired, its inputs
   are unchanged, and it still fits under the cap. Only then does the bridge read the key from
   the Keychain (`security find-generic-password -a $USER -s soro-gemini-api-key -w`, via
   `execFile` with fixed arguments) and put it, with `AI_LIVE=1`, into that job's `ctx.env` copy.
   The key is never logged, never returned, never written, and dropped when the job ends.

The budget guard still checks every call during the run (fail closed), so even a bad estimate
cannot exceed a cap.

**New command flags** (so the CLI and the console share them): `soro draft … --estimate` and
`soro content synthesize … --estimate`. See contracts/tools-cli-additions.md.

**Rationale**: Re-uses the guard and its per-call estimates; the key exists only while it is
needed, as in docs/dev/gemini-api-key.md.

## D8. Text review corrections (FR-016)

**Decision**: "Correct" on a part that is in review submits a **new version** of that content
item with the edited text, as a human edit: `provenance.origin = humanAuthored`, `author` = the
reviewer ID, and a new optional `editedFrom: {version}` naming the version edited. The
`humanAuthored` provenance schema is a strict object with only `author` and `createdAt` today, so
content-schema gains `editedFrom` (optional); the backend's `content_provenance_ok` checks only
`author` for this origin and needs no change.
The old version gets `changes_requested` with the note "corrected in review". The new version is
checked (`soro check --items`) and assigned to the same reviewer, and the console shows the new
results; the reviewer then approves it as a normal decision. New command:
`soro review correct --item <id> --text <text>` (admin, like `content_submit_drafts`).

For an item already approved and released, "correct" uses the existing `soro content correct`.

**Alternatives considered**: editing the drafts run file and resubmitting (what the CLI flow
implies today; clumsy, no audit of who edited); approving the edit without re-checking (breaks
Principle IV evidence).

## D9. Takes and new takes (FR-022, FR-023)

**Decision**:
- Takes are successive versions of one audio item (001 T300). Picking take *n* records
  `approve` on version *n* and `changes_requested` on the other takes still in review, with the
  note "another take chosen". This uses `content_review_decision` per version, unchanged.
- The clip a text stands on (added 2026-12-29) is its newest version still to decide, else the
  approved one of the takes voiced last, else its newest. Status, the review queue and voicing share this rule
  (tools/src/lib/clip-takes.ts): with take 1 approved and take 2 passed over, the clip is done, and
  is never voiced again as if it had been sent back.
- "Request a new take" says none of the takes will do: it records `changes_requested` with the
  reviewer's reason on every take still in review. A new option
  `soro content synthesize --course <id> --unit <id> --redo-requested` voices the unit's clips
  that stand on a version with `changes_requested`, as a new version, through the usual estimate and
  confirmation. The console offers it on the unit's audio screen and dashboard.
- Cut position (FR-024): the browser fetches the untrimmed master and the trimmed clip from the
  bridge, decodes them with the Web Audio API and draws both waveforms with the cut at
  `provenance.trim.cutSec` and the pause span. No server-side audio processing.

**Alternatives considered**: a `take` concept on the backend (unneeded; versions already are
takes); waveform images rendered by the bridge (more code, no benefit).

## D10. Accept answer from a problem report (FR-028a)

**Decision**: New command `soro review reports accept-answer --exercise <id> --answer <text>`
(admin today):
1. Finds the exercise's source sentence or learning item and direction from the course's
   generated exercises.
2. Submits the answer (NFC, as edited by the reviewer; the console pre-fills the typed answer and
   lets the reviewer add marks, Principle III) as a new accepted-answer content item,
   `origin: humanAuthored`, `author` = reviewer ID, with `provenance.problemReport =
   {exerciseId, reportIds}`.
3. Runs the automatic checks on it and assigns it to the reviewer.
4. Returns the validation result.

If no check failed or errored, the console offers **Approve** on the same screen, which is a
normal `soro review decide --item` call. If any check failed, the item stays in the review queue.
Either way, when `review decide` approves an item whose provenance has `problemReport`, it then
resolves those reports (`problem_reports_resolve`, resolution `corrected`, note "answer
accepted"), so the reports close exactly when the answer is approved, whichever screen
approved it.

**Schema change**: optional `problemReport: {exerciseId, reportIds[]}` on the `humanAuthored`
provenance in content-schema. The backend's `content_provenance_ok` ignores extra keys, so no
migration.

**Alternatives considered**: a local file linking pending answers to reports (lost on another
machine, not auditable); resolving the reports at once (closes them before the answer is
approved, against FR-028a).

## D11. Dashboard and spend (FR-010, FR-011)

**Decision**: Two new read-only commands, used by both the CLI and the console:
- `soro status --course <id>`: per unit, counts of items, sentences and clips by state
  (drafted, in review, changes requested, approved, voiced, spot-checked, released), from
  `content_items` (reviewer RLS), the drafts run files, `spot-checks.json` and
  `pack-versions.json`.
- `soro budget status`: each cap in force this month with spent, cap and left, from
  `budgets.json` and the cost log, using the guard's own period logic.

**Rationale**: Logic lives in tools, so the dashboard and the terminal always agree (SC-008).

## D12. Spot check view (FR-025, FR-026)

**Decision**: New read-only `soro review spot-check status --course <id> --unit <id>` returns the
unit's scope (`unitScope`), the last check, what was added since (new IDs in scope) and what was
corrected since (covered IDs with a newer approved version), using the same rules as the build
(`spotCheckCoverage`). Recording uses the existing `spot-check record`.

## D13. Design approvals (FR-030)

**Decision**: Reuse `soro spine check|approve` and `soro plan check|approve`. Add
`soro plan approve --course <id> --names --by <id>`, which appends a `DesignApproval` with the
current content hash to the plan's `personalNames.approvals` (today written by hand), with the
same hash rules as the other approvals. Views show "approved as it stands" or "changed since
approval" by comparing hashes, using the existing `isSectionApproved` helpers.

## D14. Publish (FR-033, FR-034)

**Decision**: Reuse `soro course generate --check`, `soro pack build --env prod`,
`soro content verify` and `soro pack publish` in that order as one job, stopping at the first
failure. The "what will be released" view comes from the build's output compared with
`pack-versions.json` (packs, versions, units, counts, changes). Publish needs a separate
confirmation after the view is shown. Ready units = every part approved, spot check covers the
current scope (D12), as the build itself decides.

## D15. Error-rate outliers (FR-029)

**Decision**: Reuse `soro report error-rates --course --month --outliers` (admin). The console
offers only ended months, and shows "none available" for an empty result. Results are shown and
never stored by the console (001 FR-099).

## D16. Testing approach (Principle VII, SC-003 to SC-005, SC-009)

**Decision**:
- **Bridge and new commands** (Vitest, fake fetch, temp dirs): written test-first for
  authorisation (role, language scope, Host/Origin), estimate/run confirmation, Keychain read
  only on run, accept-answer and the report resolution on approval, since these touch the AI
  safety gate.
- **Parity (SC-005)**: for every bridge operation, a test runs the CLI `main([...])` and the
  bridge with the same inputs against the same fake backend and asserts identical backend
  requests and outcomes.
- **No secrets in the browser (SC-004)**: a test scans the static export and every bridge
  response in the test suite for the Keychain key, the service-role pattern and provider-key
  patterns; gitleaks already runs in CI.
- **Console UI** (jest-expo web preset, React Testing Library): screens, keyboard shortcuts,
  state handling.
- **End to end and accessibility (SC-003)**: Playwright with `@axe-core/playwright` against the
  static export and a bridge running on fixtures (the `zz-synthetic` language and dev course), in
  CI. Every screen is tested keyboard-only. Both free and open source.
- **Language-agnostic**: e2e fixtures use the synthetic language, including a right-to-left
  variant of its display settings if the synthetic bundle has one (else a test profile).

## D17. Cost

Everything is free and open source (Expo, react-native-web, react-dom, Playwright, axe-core) and
runs on the reviewer's Mac. No hosting, no new service, no new paid API. (Since 2026-12-29 one optional paid step exists, the
language check of D18, with its own cap of $2 a month.) Provider spend stays
under the existing caps (D7). CI time grows by one Playwright job on the existing free runners.

## D18. Quality checks that can judge the language (added 2026-12-29)

**Goal**: automation. Under `auto_with_audit` a check may approve content only once its own record
against a reviewer's decisions is good enough (001 language-bundle contract; at least 300
decisions, 98% agreement, at most 1% wrongly approved). The checks that run today compare marks
with the profile and look words up in a list. They cannot tell that a correctly spelled word has
the wrong tone for its meaning, or that nobody would say the sentence. So reviewers had nothing to
agree or disagree with.

**Decision**: `soro check language --course <id> --unit <id>` asks a model for its opinion on every
word, phrase and sentence of a unit: marks, spelling, naturalness, levels of respect, and whether
the meaning fits. It uses the existing AI layer (task `check.toneDiacritics`, prompt version 2) and
all language knowledge comes from the bundle's profile, so it works for any language with a profile
and a route in `ai-routing.json`. Yoruba is routed to `gemini-3.8-flash`: a quarter of the drafting
model's price until the end of 2026 and half of it from January, and a different model, so it does not simply agree with its own work.

- **Shadow Mode only**: verdicts go to `content_shadow_checks` (`content_record_shadow`). They
  change no status, are not among the checks the reviewer sees, and approve nothing. The agreement
  report lists the check on its own row, per kind of content and language.
- **Independent judgements**: the model is never told what a reviewer decided, and the console does
  not show the model's verdict before the decision. Otherwise agreement would measure influence.
- **What is judged**: the unit's texts in review or approved, and every version a reviewer has
  decided, including those sent back. The ones sent back matter most: a check that never saw a
  mistake has not shown that it finds them.
- **A suspect text is recorded as `fail`**, since the report counts `flag` as one the policy would
  approve.
- **Cost**: ten texts a call, its own cap of $2 a month, refused without one. Nothing calls it
  automatically. `--estimate` prints the calls, the upper bound and the cap, and needs no key.
- A version already judged with the same prompt and model is not sent again, so an interrupted run
  continues where it stopped.

**Later, not decided**: making it a validator of the bundle, which is what `auto_with_audit` needs.
That is the maintainer's decision, after the agreement report shows enough decisions at the bar,
including enough texts that were sent back. The deterministic checks alone cannot justify it.

**Alternatives considered**: the drafting model as checker (two to four times the price, and it marks its
own work); one call for each text (ten times the calls); showing the verdict during review (faster
review, but it ruins the measurement).

## D19. An AI listening check for audio (research task; nothing built, no calls made)

**Question**: can a machine tell that a clip says its text, with the right tones, well enough to be
measured beside the reviewer? The audio checks today only find silence, distortion and impossible
lengths (`tools/src/validators/clip.ts`).

**Idea**: transcribe each clip without showing the transcriber the text, then compare the
transcript with the text twice: letters only (is it the right word, whole and not cut off?), and
with every mark (are the tones right?). The two are separate checks, `transcript` and
`transcript-tones`, because the first may prove reliable long before the second.

**What to find out, in this order**:

1. Which transcribers support the language at all, and which write tone marks and underdots. One
   that writes none can only serve `transcript`. Candidates: open models run on the Mac (free;
   preferred by the budget rule), then the audio input of the Gemini models already in use (paid).
   Record licence, price and data retention for each. No learner audio is involved.
2. Whether it hears or guesses. A transcriber with a strong language model writes the likely word,
   not the one spoken. Test it on pairs of clips that differ only in tone, and on clips
   deliberately paired with the wrong text. If it "corrects" the wrong ones, it cannot check tones.
3. Whether single words are long enough. Most clips are one word; try the clip alone and repeated.

**How agreement would be measured**: like D18. Each verdict is recorded with
`content_record_shadow` against the clip version the reviewer decided, under its own check ID, so
the agreement report shows it for audio, per language. Clips not chosen among several takes, and
decisions distorted by a system fault, are already excluded. The figures that matter are the share
of the reviewer's rejections it also rejects and the share of approvals it would wrongly block;
overall agreement alone means little while nearly every clip is approved. Because rejections are
rare, the test set of step 2 is reported beside it, never mixed into it.

**Bar**: the policy's own (300 decisions, 98% agreement, at most 1% wrongly approved), for
`transcript` and `transcript-tones` separately.

**Stop rule**: if no candidate passes step 2 for tones, keep tones as a human check and use only
`transcript`. Any paid candidate gets a cost estimate and its own cap, and the maintainer is asked,
before the first call.

## D20. Integrity checks and quality checks (added 2026-12-29)

**Decision**: every check is one of two kinds (`checkKindOf` in content-schema;
`content_check_kind` in the database).

- **Integrity** (`nfc`, `schema`, `media`, `sentence-tiles`): is the record sound and its file
  there? A failure is a fault of the system. The item is held back (`content_item_faults`),
  reported by `soro faults list` and `soro doctor` with a fix, never offered for review, and never
  counted for or against a reviewer.
- **Quality** (all others): is the content good? These are what a reviewer agrees or disagrees
  with, and the only ones in agreement figures and in any future automatic approval.

**Why**: on 2026-12-28 a missing schema field failed all 12 decided clips, and the report showed
12 disagreements that were none. Decisions are append-only, so the 12 were annotated
(`content_event_annotations`), not changed; the report leaves them out and says why.

**Record formats**: a field is required only if something uses it, and a changed format upgrades
the existing records with a recorded migration (docs/dev/record-formats.md).

## D21. Trying one unit on a phone (added 2026-12-29)

**Decision**: `soro pack test --unit <id>` builds the unit and those before it in the plan, and
`pnpm --filter @soro/frontend start:unit <id>` bundles those packs as the dev seed (001 T065) and
starts Expo Go. The release rule is untouched: `course generate --check` and `pack build` still
refuse a course while a unit of its plan is not ready.

- The section's review (and jump-ahead test) need every unit of their section, so a course with one
  finished unit cannot be packed as it is. The command works on a temporary copy cut down to the
  units being tried, with section pools over just those. The units' own lessons are the course's,
  and are refused if they are not what the approved content makes today.
- Packs are signed with the dev key, which only a dev build of the app trusts.
- Pack versions are kept in `~/.soro/test-builds/`, never in the course's `pack-versions.json`:
  that file says what was released, and `soro status` reads it.
- A test build's seed is marked `only`, so the app removes packs left by earlier dev runs and shows
  one course. Progress is kept.
- The generated seed holds private content inside this repository's folder. It is gitignored, as the
  fixture seed is, and the next `start:dev` replaces it.

**Alternatives considered**: a "draft" release channel (needs hosting, and a second set of release
rules); marking later units as optional in the plan (weakens the release rule); the console's preview
alone (it runs the lesson runner in a browser, not the app on a phone).

## Open items for tasks (not blockers)

- **O1** (resolved 2026-12-27, T048): `content_review_decision` itself decides any version that
  is in review and assigned to the caller, but `content_assign_review` (0007) assigned only each
  item's **latest** version, so takes 1 and 2 of 3 never reached the reviewer and could not be
  chosen. Migration `0013_assign_takes.sql` makes assignment also take every other version of
  the item that is a take (`provenance.take`) and waiting for review (auto_checked or in review);
  items without takes are unchanged. Covered by `backend/tests/pgtap/takes.test.sql` (approve
  version 1 while 2 and 3 are in review, then "another take chosen" on the others; an item
  without takes still assigns only its latest version), run by the CI backend job.
- **O2** (resolved 2026-12-27, T089): `react-native-web` renders every exercise type the fixture
  course uses (wordBankBuild, typeTranslation, typeMissingWord, selectMissingWord,
  chooseTranslation, matchPicture, matchPairs, chooseWhatYouHear, typeWhatYouHear,
  buildWhatYouHear, listenRepeat) on the learner app's own runner in the console
  (`console/tests/preview-exercises.test.tsx`): none is skipped as unrenderable. Speaking exercises
  are previewed with speaking off, as a learner with speaking turned off meets them (replaced or
  left out without penalty); the microphone is never used. No component needed a fix.
- ~~O3~~: resolved. `content_provenance_ok` (0007) checks only `author` and `createdAt` for
  `humanAuthored`, so `editedFrom` and `problemReport` need content-schema changes only.
