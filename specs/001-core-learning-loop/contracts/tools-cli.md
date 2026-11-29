# Contract: `tools/` command line

Run as `pnpm soro <command>`. Every command that changes server state calls a
[backend function](./backend-api.md), never the database directly. That way spec 002 can replace
the command line with an admin web app, without changing the backend.

| Command | Effect | Calls |
|---|---|---|
| `soro language add <code> [--synthetic]` | Scaffolds `content/languages/<code>/` with safe defaults: a profile template that fails validation until it is filled in, the `shadow` policy for every content type with a `created` change-log entry, and no validators, resources, speech or routing overrides (FR-067). Refuses an existing code or an invalid BCP 47 tag. `zz-*` needs `--synthetic`. | – |
| `soro language export` | Writes `backend/supabase/functions/_shared/languages.generated.json` from all bundles. `--check` fails if it is out of date (run in CI). | – |
| `soro draft --unit <id> --task <task>` | AI-drafts items, validates them against content-schema, and writes them to `content/drafts/` with provenance. It may add retrieved examples from resources cleared for `draftingContext` to the prompt input, and records their IDs in provenance. | `ai/`, `content_submit_drafts` |
| `soro check [--items …]` | Runs the core checks and the bundle's validators on every draft (contracts/language-bundle.md). It records each item's validation result. When the **effective** policy for the item's language and content type is `auto_with_audit` and the verdict is `approve`, it requests automatic approval; the backend decides, and may sample the item for audit. | `content_record_checks`, `content_auto_approve` |
| `soro policy show [--language <code>]` | Shows the declared and effective policy for each content type, with the latest agreement figures. | `content_policy_state` |
| `soro policy set --language <code> --type <kind> --mode <mode> --rationale …` | Writes a new policy version and change-log entry. A move to `auto_with_audit` is refused unless the latest agreement report meets the bar, the bundle has validators for that kind, no validator is `testOnly`, and every referenced resource is `cleared` (FR-063). The report is attached as evidence. A move to more human oversight needs only a rationale. | `content_agreement_report` |
| `soro policy publish --language <code>` | Publishes the declared policy version to the backend. The maintainer runs it with their own admin session after the pull request merges; CI never runs it. `soro policy set` towards more oversight publishes immediately. | `policy_publish` |
| `soro policy sync` | Maintainer only. Appends backend `autoRevert` changes to the bundle change log (by `changeId`) and bumps the version, ready for a pull request. | `approval_policy_changes` |
| `soro policy lint` | **Repository only; runs in CI.** Checks schema validity, an append-only change log against the merge base, version consistency, that recorded evidence meets each `auto_with_audit` bar, the validator and resource rules, and that every content type in use is declared (contracts/language-bundle.md "Publishing and drift detection"). It needs no backend credentials. | – |
| `soro report agreement [--language …] [--type …] [--rollup] [--check …] [--since …]` | Agreement rate, false-approve rate, confusion matrix and sample size per language, exact content type and check (FR-062). `--rollup` also aggregates by prefix (for example all `text.*`) for information; evidence for a policy entry always uses the exact type. | `content_agreement_report` |
| `soro review audit list` / `soro review audit decide --item <id> --confirm\|--reject --note …` | Lists and decides sampled automated approvals. A rejection is followed by `content correct` or `content withdraw`. | `content_audit_decision` |
| `soro review assign --items … --reviewer <id>` | Puts items in a reviewer's queue. | `content_assign_review` |
| `soro review decide --item <id> --approve\|--request-changes --note …` | Records a reviewer's decision (needs the reviewer role), with the policy in force. The backend records agreement with the automated verdict. | `content_review_decision` |
| `soro content correct --item <id>` / `withdraw --item <id> --reason …` | Corrects or withdraws an item after release. | `content_correct`, `content_withdraw` |
| `soro content synthesize --items … [--input text\|phonemes]` | Generates audio clips for approved text items with the language's `tts.json`, through the generation cache: a provider is called only for a new fingerprint (T233, T247). Stores the master in private Storage and queues each new clip for approval. `--input phonemes` uses the bundle's g2p adapter and is refused if the voice accepts no phoneme format (T243). Never run at runtime. | `ai/`, Storage, `content_submit_drafts` |
| `soro audio regenerate --language <code> --where provider=<old>\|model=…\|voice=… [--dry-run]` | Generates new versions of matching clips with the current `tts.json`, queued for approval; old versions stay in packs until the new ones are approved. `--dry-run` lists clips and estimated cost (T249). | `ai/`, Storage, `content_submit_drafts` |
| `soro audio encode [--language <code>]` | Re-encodes pack versions from the stored masters. Never calls a provider (T248). | Storage |
| `soro report audio-cost [--language <code>]` | Provider calls, characters and cost per provider; cache reuses count as zero (T250). | `ai_calls` |
| `soro pack build --course <id>` | Builds signed packs from approved items only. Applies the build rules in [lesson-pack.md](./lesson-pack.md), including the curriculum and teach-before-test check (`checkCurriculum`, FR-071). | – |
| `soro content verify` | Re-checks every pack: signature, hashes, approval status and approval-record validity under the policy history (from the bundles in the repository), and size. It runs offline. CI runs this and blocks the release on failure. | – |
| `soro pack publish` | Uploads packs and updates `packs`. Requires `content verify` to pass. | Storage, RPC |
| `soro support open --email <claimed> [--notes …]` | Records a learner's recovery request and prints its ID (added 2026-11-29, T100: a request must exist before `recover`). | `support_recovery_open` |
| `soro support recover --request <id> --identity <account id> --email <new>` | Support-led account recovery. Uses the admin's own session (`SORO_ADMIN_ACCESS_TOKEN`). | `support_recover_account` |
| `soro eval run <suite> [--provider …]` | Runs an evaluation suite in `evals/`, on demand only. | `ai/` |

Every command exits non-zero on failure and writes machine-readable output with `--json`.
