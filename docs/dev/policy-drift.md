# The policy-drift job: setup

`policy-drift` (backend/supabase/functions/policy-drift/) compares each language's approval policy
on this repository's `main` branch with the server's effective policy, and keeps one GitHub issue
(label `policy-drift`) per finding: an unrecorded automatic reversion, an unpublished or missing
policy version, or an effective mode that main does not explain (contracts/language-bundle.md
"Publishing and drift detection"). It runs daily through `pg_cron`, and at once when the server
reverts a content type to `shadow` (through `pg_net`). Both are set up by migration 0009.

Everything here is free: fine-grained GitHub tokens, Supabase Edge Functions within the free
quota, `pg_cron`, `pg_net` and Vault.

## One-time setup (maintainer)

1. **Create the GitHub label** `policy-drift` in this repository (Issues → Labels → New label).
2. **Create a fine-grained personal access token** (GitHub → Settings → Developer settings →
   Fine-grained tokens → Generate new token):
   - Resource owner: you; **Repository access: Only select repositories → this repository**.
   - **Permissions → Repository permissions → Issues: Read and write.** Nothing else. (Metadata:
     read-only is added automatically.) If the repository is ever made private, also add
     **Contents: Read-only**, so the job can read `main`.
   - Expiration: the longest you are comfortable with; put a reminder to rotate it.
3. **Store the secrets for the function** (never in CI, never in this repository):

   ```sh
   supabase secrets set POLICY_DRIFT_GITHUB_TOKEN=<the token> POLICY_DRIFT_REPO=<owner>/<repo>
   ```

4. **Deploy the function**: `supabase functions deploy policy-drift`.
5. **Store the invocation details in Vault**, so `pg_cron` and the reversion trigger can call the
   function (Dashboard → Project Settings → Vault, or SQL as the project owner):

   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/policy-drift', 'policy_drift_url');
   select vault.create_secret('<a key that may call the function>', 'policy_drift_key');
   ```

   The key must pass the function's JWT check: use the project's service-role key or a dedicated
   secret key. Without these two secrets `policy_drift_invoke()` does nothing (the local stack).

6. **Check it**: run `select public.policy_drift_invoke();` in the SQL editor, then look at the
   function's logs. With no drift, no issue is opened.

## What it never does

- It never writes repository contents: its token has Issues permission only.
- It never changes the policy: fixing drift is the maintainer's job (`soro policy sync`, then
  `soro policy publish`, contracts/tools-cli.md).
- CI never runs it and never holds its token.

## Reading an issue

| Title                                       | Meaning and fix                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `[policy-drift] mismatch:<lang>:<type>`     | **Critical.** The effective mode differs from `main` with no reversion to explain it. Investigate. |
| `[policy-drift] autoRevert:<changeId>`      | The server reverted a type to `shadow`. Run `soro policy sync --language <lang>` and merge.        |
| `[policy-drift] unpublished:<lang>@<v>`     | Version `v` is on `main` but not published. Run `soro policy publish --language <lang>`.           |
| `[policy-drift] missing-on-main:<lang>@<v>` | A published version is not on `main`. Find and merge the missing change.                           |
| `[policy-drift] fetch-failures`             | Reading `main` failed three times in a row. Check the repository is public and the URL is right.   |

Issues close themselves on the next run once the finding is resolved.
