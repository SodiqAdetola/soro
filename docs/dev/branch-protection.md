# Branch protection for `main`

Constitution v1.1.0 (Development Workflow & Quality Gates) requires every change to merge via a
pull request that passes automated CI. `main` is protected with these settings (tasks T008).

| Setting                                  | Value                                                                                           | Why                                                                                                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Pull request required                    | Yes, 0 approvals                                                                                | Every change goes through a PR. A solo maintainer cannot approve their own PR, so no approval count is required. |
| Required status checks                   | `typecheck, lint, test, a11y` and `secret scan (gitleaks)` (jobs in `.github/workflows/ci.yml`) | All CI checks must pass.                                                                                         |
| Branch must be up to date before merging | Yes (`strict`)                                                                                  | Checks run against the code that will actually land.                                                             |
| Apply to administrators                  | Yes (`enforce_admins`)                                                                          | No direct pushes to `main`, including by the owner.                                                              |
| Force pushes                             | Blocked                                                                                         | History on `main` is never rewritten.                                                                            |
| Deletion                                 | Blocked                                                                                         | `main` cannot be deleted.                                                                                        |

When T034 adds the `content verify` step, it runs inside the existing `typecheck, lint, test,
a11y` job, so no change is needed here. If a new CI job is added, add its name to `contexts`.

The `engine tests in Hermes` job (`.github/workflows/hermes.yml`) is deliberately **not** a required
check. It runs only when `engine/` changes, and a required check that never runs would block
every other pull request.

Branch protection on a private repository needs GitHub Pro. The repository was made public on
2026-11-28 so that protection could be applied.

## Apply or re-apply

The settings live in [`branch-protection.json`](./branch-protection.json):

```sh
gh api -X PUT repos/SodiqAdetola/soro/branches/main/protection \
  -H "Accept: application/vnd.github+json" \
  --input docs/dev/branch-protection.json
```

## Check

```sh
gh api repos/SodiqAdetola/soro/branches/main/protection
```
