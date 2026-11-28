## Git

- Always run `git status` and `git branch` before stating anything about the repository's state or creating branches.
- Never commit directly to main. Feature work happens on its spec's branch (e.g. 001-core-learning-loop) and merges via pull request.

## Budget

- Minimum budget. Prefer free tiers and open-source tools.
- Never adopt a paid service, paid plan upgrade or paid API without flagging the cost and asking me first.
- Prefer approaches whose costs don't grow with usage, where they meet the spec (e.g. platform speech recognisers before paid AI speech).

## Project context

- Constitution: .specify/memory/constitution.md (binding)
- Current feature: specs/001-core-learning-loop/ (spec.md, plan.md, research.md, data-model.md, contracts/, tasks.md)
- Work through tasks.md one phase at a time; mark tasks complete as you go.

## Devices
- My only physical test device is an iPhone 15. Launch is iOS first. Android is tested only via CI emulators until the pre-release check (T158).

Then open a draft PR from 001-core-learning-loop to main so CI runs, keeping it a draft for the whole feature. Report the CI results and fix any workflow failures.

On T036: the dev fixtures stay in this repo, provided they use made-up or test sentences rather than real launch content. State that in the fixture README.