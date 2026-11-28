# Contract: `tools/` command line

Run as `pnpm soro <command>`. Every command that changes server state calls a
[backend function](./backend-api.md), never the database directly. That way spec 002 can replace
the command line with an admin web app, without changing the backend.

| Command | Effect | Calls |
|---|---|---|
| `soro draft --unit <id> --task <task>` | AI-drafts items, validates them against content-schema, and writes them to `content/drafts/` with provenance. | `ai/`, `content_submit_drafts` |
| `soro check [--items …]` | Runs the automated checks (tone and diacritic AI check, NFC, lexicon, schema) and records flags. | `ai/`, `content_record_checks` |
| `soro review assign --items … --reviewer <id>` | Puts items in a reviewer's queue. | `content_assign_review` |
| `soro review decide --item <id> --approve\|--request-changes --note …` | Records a reviewer's decision (needs the reviewer role). | `content_review_decision` |
| `soro content correct --item <id>` / `withdraw --item <id> --reason …` | Corrects or withdraws an item after release. | `content_correct`, `content_withdraw` |
| `soro pack build --course <id>` | Builds signed packs from approved items only. Applies the build rules in [lesson-pack.md](./lesson-pack.md). | – |
| `soro content verify` | Re-checks every pack: signature, hashes, approval status, size. CI runs this and blocks the release on failure. | `content_audit` |
| `soro pack publish` | Uploads packs and updates `packs`. Requires `content verify` to pass. | Storage, RPC |
| `soro support recover --request <id> …` | Support-led account recovery. | `support_recover_account` |
| `soro eval run <suite> [--provider …]` | Runs an evaluation suite in `evals/`, on demand only. | `ai/` |

Every command exits non-zero on failure and writes machine-readable output with `--json`.
