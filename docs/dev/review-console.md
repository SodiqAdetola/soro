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

## A local backend, the first time

To run the console against a local backend (`supabase start` in `backend/`, which applies every
migration; `supabase migration up` applies new ones to a stack you already have), publish the
approval policy of **every language you review**, the course's target and base languages, before
the first decision. A fresh database has no policy state, and the backend refuses every review
decision until it has one: the console says "Not recorded … POLICY_MISMATCH".

Publish them the intended way, from your own maintainer session, so the change log records you.
On a local stack, `scripts/local-admin.mjs` signs you in with a code from the local mail catcher
and runs one `soro` command with that session. It asks `supabase status` for the address and key
unless you set them, and refuses any backend that is not on this Mac:

```sh
node scripts/local-admin.mjs --email you@example.com policy publish --language yo
node scripts/local-admin.mjs --email you@example.com policy publish --language en
node scripts/local-admin.mjs --email you@example.com policy show --language yo
```

Each publishes the bundle's declared policy (`content/languages/<code>/approval-policy.json`, today
`shadow` for every content type) with its change-log entries, recorded as published by your
reviewer ID. `policy show` should list `effectiveMode: shadow`. The backend never accepts
`auto_with_audit` without a qualifying agreement report ([adding a
language](../languages/adding-a-language.md)). On the hosted project, run `pnpm soro policy publish`
yourself with your own session; never point the script at it.

## Sign in

Enter the email of your Soro account, then the code it receives. The account must be in
`content_reviewers` (anyone else sees "This account isn't a Soro reviewer"). The session lasts
until the browser closes. When it ends during an action, the console says the action was not
recorded and signs you in again in place.

Reviewers see only their own languages. The reviewer of a course also needs its **base**
language, because the meanings, translations and base-language answers are reviewed too.

If no code can be sent, the console says why: too many emails and how long to wait, no account for
that address, or no answer from the backend. On a local backend the codes arrive in Mailpit,
http://127.0.0.1:54324. The sign-in limits in `backend/supabase/config.jsonc` are raised for local
use only; that file is never pushed to the hosted project.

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

## Where a unit is

Open a unit from its row on the dashboard. Its page lists the whole journey and has one button: the
next thing to do. The same steps are at the top of every screen of the unit, with "you are here".
Nothing on that page spends money by itself: drafting and voicing always show their cost first.

## Is everything in order?

The dashboard's **System check** shows what `soro doctor` finds, in plain words, with the command
that fixes each problem. From the terminal, on a local backend:

```sh
node scripts/local-admin.mjs --email you@example.com doctor
```

It changes nothing. A **fault** means something will not work; **attention** means something waits
for someone; a **note** needs nothing. An item with a system fault is held back from review until it
is repaired, and never counts for or against you.

After each decision and run the console brings approved content into the course, commits the
`content/courses` and `content/drafts` folders of the private repository and pushes its branch. It
never commits to that repository's `main` and never forces a push. If saving fails, the dashboard
says why; `pnpm soro content save` does it by hand.

## Before changing the pipeline or the console

Two checks run before any such change is handed back (`CLAUDE.md`). They use a second local backend
with its own ports and data (`scripts/test-stack.mjs`; Docker and the Supabase CLI), never yours, and
make no paid call:

```sh
pnpm --filter @soro/console build
pnpm --filter @soro/console journey                             # about 3 minutes
node scripts/doctor-on-copy.mjs
node scripts/test-stack.mjs stop                                # when you are finished
```

The **unit journey** (`console/e2e/journey/`) takes a made-up unit from its plan to built packs in
the real console, through runs killed half way, cut-off answers, redrafts, takes and a damaged file.
CI runs it on every pull request. The second command runs `soro doctor` with the code you have now on
a copy of your real database and content, then deletes the copy.

## Try a finished unit on your phone

Before the rest of the plan is ready: [test-on-iphone.md](test-on-iphone.md).

## Checks on their way to approving content

`soro report agreement --language <code>` compares each quality check with your decisions. Only a
check that has agreed often enough may ever approve content by itself (`auto_with_audit`).

The checks that run on every draft cannot judge tones or naturalness, so there is one more, which
asks a cheap model ([research D18](../../specs/002-review-console/research.md)). It is paid, runs
only when you start it, has its own cap of $2 a month, and only records its opinion; you are not
shown it during review, so that you judge independently. See what it would cost, free:

```sh
node scripts/local-admin.mjs --email you@example.com \
  check language --course <course> --unit <unit> --estimate
```

To run it, give it the key for that one command:

```sh
GEMINI_API_KEY="$(security find-generic-password -a "$USER" -s soro-gemini-api-key -w)" \
AI_LIVE=1 node scripts/local-admin.mjs --email you@example.com \
  check language --course <course> --unit <unit>
```

Run it again after each review round: a text it has judged is not sent, or paid for, twice.

## A unit's steps

Each unit goes: draft words and phrases, review them, draft sentences, review them, voice the
approved text, listen to the clips, spot-check, release. The dashboard says where each unit is
and what comes next, and **Next up** links to that step. A unit's **Draft** page lists its steps
in order, says which are done, in review, waiting or next, and starts on the next one with its
cost under it. While a unit has fewer
sentences than its plan wants, **Draft sentences** adds more and replaces nothing.
A finished step can be drafted again only through **Draft again** and its
confirmation, which says what it replaces. Before drafting sentences or voicing, the page brings
the approved words into the course (`soro content pull`), so you no longer run that by hand.
When a queue empties or a run, spot check or release finishes, the screen says what was done and
offers the next step.

## Drafting and voicing, and the provider key

The Gemini key stays in the macOS Keychain under `soro-gemini-api-key`
([gemini-api-key.md](gemini-api-key.md)). The console reads it only after you confirm a run, for
that one run, and never sends it to the browser. An estimate never reads it.

Without a key in the Keychain, starting a run says "No provider key in this Mac's Keychain". All
review still works.

### If a run is saved but not in review

"The run is saved, but it couldn't be put in review" means the paid call worked and its result is in
the drafts folder. Don't run it again. Open the unit's **Draft** page: it says how many items are
saved but not in review, and **Put them in my review queue (free)** submits, checks and assigns them,
with no provider call.

From the terminal, with your own session, `draft pending` names the runs; then submit, check and
assign each:

```sh
pnpm soro draft pending --course <course> --unit <unit>
pnpm soro draft submit --course <course> --run <runId>
pnpm soro check --language <code> --items <ids from toReview>      # once per language
pnpm soro review assign --reviewer <your reviewer ID> --items <ids from toReview>
```

### If the checks were wrong about something in review

After fixing an item's record or a check, run the checks again on what is still in review. Its place
in your queue doesn't change, and both results stay in its history. For clips submitted before
2026-12-29, whose record in the backend is missing the file's fingerprint and size, submit the run
again first: it adds nothing twice and fills them in, with no provider call.

```sh
pnpm soro draft submit --course <course> --run <runId>
pnpm soro check --language <code> --recheck --items <ids>
```

### If a run stopped and saved nothing

Every paid text answer is kept as it came in `~/.soro/ai-answers/`, beside the cost log, even when it
can't be used. An answer cut off at the model's output limit is not asked for again; the complete
sentences in it are kept. Clips are kept in the audio cache, so voicing again never pays twice for
one.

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

### Screenshots

The console's screenshot tests (`console/e2e/screens.spec.ts`) compare each screen against a
baseline per platform: `*-darwin.png` for your Mac, `*-linux.png` for CI. When a UI change alters
what a screen looks like:

1. Update the macOS baselines locally, look at them, and commit them:

   ```sh
   pnpm --filter @soro/console build
   pnpm --filter @soro/console exec playwright test -c e2e/playwright.config.ts --project=screens --update-snapshots=all
   ```

2. Push the branch, then run the **Update Linux screenshots** workflow on it (GitHub → Actions →
   Update Linux screenshots → Run workflow, or `gh workflow run linux-screenshots.yml --ref
<branch>`). It runs the same tests on Linux exactly as CI's `console` job does, commits any
   changed `*-linux.png` to the branch, and uploads them as the `linux-screenshots` artifact. Pull
   afterwards. Its commit is pushed with the workflow's token, so it does not start CI by itself:
   push again or re-run CI to check it. (GitHub offers the manual run only once the workflow is
   on `main`; until then it runs when a push changes the workflow file.)

Don't make Linux baselines in Docker on the Mac: the Playwright image runs under emulation on
Apple silicon and takes 20 to 40 minutes.

The e2e setup starts the fake backend and `soro console` each in its own process group and stops
both groups when the run ends; the run fails if any of their processes is still alive
(`console/e2e/processes.ts`).
