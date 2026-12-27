# The review console

A private, local web app for the review work that used to need the `soro` command line: text and
audio review, the dashboard, drafting and voicing with the cost shown first, spot checks, problem
reports, design approvals, the course preview and releases (spec
[002](../../specs/002-review-console/spec.md)). It runs on the maintainer's Mac only. Nothing is
hosted, nothing new is paid for, and no key ever reaches the browser.

## Start it

```sh
export PATH="/opt/homebrew/opt/node@24/bin:/opt/homebrew/bin:$PATH"
export SORO_BACKEND_URL=https://<project>.supabase.co          # public value
export SORO_BACKEND_PUBLISHABLE_KEY=sb_publishable_…           # public value
export SORO_COURSES_ROOT=/path/to/soro-content/content/courses

pnpm --filter @soro/console build        # once, and after each change to console/
pnpm soro console                        # --port, --courses, --drafts, --cache as needed
```

It prints one line:

```
Soro Review Console: http://127.0.0.1:4317/#console-token=<random>
```

Open **that** link. The token after `#` is new every time `soro console` starts. It is never
written anywhere, and the page removes it from the address bar at once. Opening the console
without it, or with an old one, shows "Open the link printed by soro console". Stop the console
with Ctrl-C; its token stops working with it.

The drafts root defaults to `../drafts` beside the courses root, and the clip cache to
`~/.soro/audio-cache`. Both stay outside this repository.

## Sign in

Enter the email of your Soro account, then the code it receives. The account must be in
`content_reviewers` (anyone else sees "This account isn't a Soro reviewer"). The session lasts
until the browser closes. When it ends during an action, the console says the action was not
recorded and signs you in again in place.

Reviewers see only their own languages. The reviewer of a course also needs its **base**
language, because the meanings, translations and base-language answers are reviewed too.

## What it does, and who can

| Screen          | Who                                                                        | What                                                                                                                 |
| --------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Dashboard       | reviewers                                                                  | Per unit: items, sentences and clips by state, spot check, ready. Spend against each cap is shown to the maintainer. |
| Text review     | reviewers                                                                  | `j`/`k` to move, `a` to approve, `r` to reject with a reason, `e` to correct (maintainer).                           |
| Audio review    | reviewers                                                                  | `Space`, `←`/`→`, `1`–`9` to play a take, `p` to play all, `a` to approve the take, `r` to request a new one.        |
| Spot check      | reviewers                                                                  | The unit's content, with what was added or corrected since the last check marked; recorded as you.                   |
| Problem reports | reviewers dismiss; the maintainer accepts an answer, corrects or withdraws | Accepting an answer checks it on the spot; Approve closes its reports.                                               |
| Preview         | reviewers                                                                  | Any lesson exactly as a learner plays it, recording nothing.                                                         |
| Draft and voice | **maintainer only**                                                        | An estimate first, then an explicit "Spend up to $… and start", every time.                                          |
| Design          | **maintainer only**                                                        | Spine and plan sections and the names list: approved, changed since (and what), or never approved.                   |
| Release         | **maintainer only**                                                        | Build and check, see the release plan and refused units, then publish after its own confirmation.                    |

`?` lists every shortcut. Shortcuts pause while you type in a field, except `Esc` and
`Cmd+Enter`. Every decision goes through the same `soro` command as the terminal, with your own
session, so records and refusals are identical.

## Drafting and voicing, and the provider key

The Gemini key stays in the macOS Keychain under `soro-gemini-api-key`
([gemini-api-key.md](gemini-api-key.md)). The console reads it only after you confirm a run, for
that one run, and never sends it to the browser. An estimate never reads it.

Without a key in the Keychain, starting a run says "No provider key in this Mac's Keychain". All
review still works.

## Safety, in short

- The server listens on `127.0.0.1` only. It refuses any other Host (stops DNS rebinding) and any
  other site's requests (Origin). Every API call needs the token from the startup link.
- The browser holds only your Supabase session, in `sessionStorage`.
- Every spend and every publish needs a fresh confirmation, tied to a single-use estimate or build.

## For developers

- Code: `console/` (Expo web app), `tools/src/console-server/` (the bridge),
  `tools/src/commands/console.ts`.
- Tests: `pnpm test` (bridge, parity with the CLI, console screens), and
  `pnpm --filter @soro/console build && pnpm --filter @soro/console e2e` (Playwright and axe
  against a fake backend and the `zz-synthetic` fixture course; no account, no key).
- A hosted, review-only build (`SORO_CONSOLE_MODE=hosted pnpm --filter @soro/console build`)
  leaves out every owner screen and module. Hosting it is not built yet (research D3).
