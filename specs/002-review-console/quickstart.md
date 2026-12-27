# Quickstart: Soro Review Console

How to run the console and check, end to end, that it does what the spec says. Contracts:
[local-api.md](./contracts/local-api.md), [tools-cli-additions.md](./contracts/tools-cli-additions.md),
[console-ui.md](./contracts/console-ui.md).

## Prerequisites

- Node 24, pnpm 9 (see the shell PATH note in the maintainer's setup).
- The private repository checked out beside this one (`../soro-content`), and
  `SORO_COURSES_ROOT` pointing at its `content/courses`.
- `SORO_BACKEND_URL` and `SORO_BACKEND_PUBLISHABLE_KEY` (public values).
- A Soro account listed in `content_reviewers` (the maintainer: `rev-yo-01`, admin role).
- For drafting and synthesis only: the Gemini key in the Keychain
  (docs/dev/gemini-api-key.md). Review works without it.

## Run

```sh
pnpm --filter @soro/console build          # static export into console/dist
pnpm soro console --courses "$SORO_COURSES_ROOT"
# → Review console: http://127.0.0.1:4317/#console-token=<random, new each start>
```

Open the printed URL (the token is new each time the server starts and is never stored), enter
your email, then the code you receive. Opening `http://127.0.0.1:4317/` without the token shows
the app but every API call is refused (`CONSOLE_TOKEN`).

## Automated checks (CI, no credentials)

```sh
pnpm test                                    # Vitest: bridge, new commands, parity; Jest: console UI
pnpm --filter @soro/console e2e              # Playwright + axe on fixtures (zz-synthetic, dev course)
pnpm lint && pnpm typecheck
```

Expected: all pass. The e2e suite runs the bridge against a fake backend and the fixture course,
so it needs no account and makes no provider call.

## Manual validation scenarios

Use a dev or fixture course first; then a real unit.

1. **Access (FR-001, FR-002)**: from another computer on the network, `http://<mac-ip>:4317/`
   does not connect. `curl -H 'Host: evil.example' http://127.0.0.1:4317/local/v1/session` gets
   `421 WRONG_HOST`; without the console token, `401 CONSOLE_TOKEN`; a POST with another
   `Origin`, `403 WRONG_ORIGIN`. Restart the server: the old tab's calls are refused until the new
   URL is opened. Signing in with an account not in `content_reviewers` shows "not a
   reviewer". A reviewer limited to another language sees none of this course.
2. **No keys in the browser (FR-004, SC-004)**: in the browser's developer tools, search the
   loaded scripts, storage and every network response for the Gemini key prefix and
   `service_role`: none found. Start a draft estimate: still none.
3. **Text review (US1)**: open a unit with sentences in review. Using only the keyboard, approve
   one (`a`), reject one (`r`, reason), correct an accepted answer (`e`, edit, `Mod+Enter`; new
   check results appear; then `a`). Compare with `pnpm soro review queue --json`: the same
   decisions are recorded, one per part.
4. **Audio review (US2)**: press `Space`, `→`, `p` (play all) and `Esc`. On a clip with takes,
   play `1`–`3`, approve take 2: take 2 approved, the others "changes requested". On a trimmed word
   clip, the waveform shows the cut. Request a new take (`r`).
5. **Dashboard and spend (US3)**: counts match `pnpm soro status --course <id> --json`; spend
   matches `pnpm soro budget status --json`.
6. **Draft with cost first (US4)**: choose "Draft sentences": the estimate shows calls, cost,
   cap and left; cancel → no new line in `~/.soro/ai-calls.jsonl`. Confirm → drafts appear in the
   unit's text review; the dashboard spend rises by the actual cost. Try a unit in an unapproved
   section: refused before any call.
7. **Spot check (US5)**: open a checked unit after adding a sentence: it is listed as added since
   the last check. Record a check: `spot-checks.json` gains the same record
   `soro review spot-check record` would write, with `sameAsApprover` worked out.
8. **Problem reports (US6)**: with a report on a dev course, "accept answer": checks run and
   show on screen; approve → the reports close. With an answer that fails a check: no Approve
   button; the item is in the text review queue; the reports stay open.
9. **Design (US7)**: change a plan section; it shows "changed since approval"; approve it; the
   plan file gains the approval `soro plan approve` would write. Approve the names list.
10. **Preview (US8)**: play a lesson; answers are accepted and rejected as in the app; afterwards
    no progress, events or reports exist for the account.
11. **Publish (US9)**: build: the release plan lists packs and refuses a unit whose spot check is
    out of date; publish the rest; the dashboard shows them released.
12. **Outliers (US10)**: choose an ended month with no data: "none available".
