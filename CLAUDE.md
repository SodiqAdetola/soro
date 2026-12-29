## Git

- Always run `git status` and `git branch` before stating anything about the repository's state or creating branches.
- Never commit directly to main. Feature work happens on its spec's branch (e.g. 001-core-learning-loop) and merges via pull request.

## Budget

- Minimum budget. Prefer free tiers and open-source tools.
- Never adopt a paid service, paid plan upgrade or paid API without flagging the cost and asking me first.
- Prefer approaches whose costs don't grow with usage, where they meet the spec (e.g. platform speech recognisers before paid AI speech).

## Project context

- Constitution: .specify/memory/constitution.md (binding)
- Current feature: specs/002-review-console/ (spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md; tasks.md next), on branch 002-review-console.
- 001-core-learning-loop (specs/001-core-learning-loop/) still has open tasks in its tasks.md; they will be continued on a new branch, not on 002-review-console.
- Work through tasks.md one phase at a time; mark tasks complete as you go.

## Devices
- My only physical test device is an iPhone 15. Launch is iOS first. Android is tested only via CI emulators until the pre-release check (T158).

## Before handing back a pipeline or console change

Any change to the content pipeline or the console (tools/, console/, content-schema/, ai/, backend/, validators, record formats, migrations) is handed back only after both of these have run on the finished code, and the reply reports both results, failures included:

1. The full unit journey: `pnpm --filter @soro/console build`, then `pnpm --filter @soro/console journey`.
2. `soro doctor` on a copy of my real data: `node scripts/doctor-on-copy.mjs --email <my email>`. It only reads my local database and private repository.

Run them one after the other: both empty the test stack. Never run either against my own local backend, and never reset that backend. If one cannot run, say so and why; do not hand the change back as done.
