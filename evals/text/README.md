# Text evals (R-12)

Compares AI text providers for drafting and pre-review checks, per language (research R-12;
tasks T134). Code: `tools/src/eval-harness/text.ts`; command: `soro eval run <suiteId>` (T136).

## Files per language: `evals/text/<code>/`

| File            | Contents                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `suite.json`    | `{suiteId, kind: "text", languageCode, baseLanguage, evalSet, candidates: [{id, provider, model}], budgetUsdPerTask}` |
| `eval-set.json` | `{languageCode, verifiedBy: [reviewer IDs], items: [{evalId, task, input, reference?}]}`                              |

- `check.toneDiacritics` items carry `input.text` (unmarked or partly marked) and `input.meaning`,
  and `reference`: the fully marked text, verified by a native-speaker reviewer. The candidate's
  suggestions are applied and the result is graded by the engine against the reference, with
  every profile dimension strict: **mark accuracy per dimension** (for Yoruba, tone and underdot)
  is 1 − words wrong in that dimension ÷ words.
- `draft.*` items carry the prompt input (without `languageName`, `baseLanguageName` and
  `profileRules`, which come from the bundle). Their output is scored for **structured-output
  validity**, and written to a rating sheet for **grammaticality** ratings (1–5) by a native
  speaker; pass the filled sheet back with `--ratings`.
- **Cost** per call comes from provenance; the report gives the total and the cost per 100 items.

## Running

```sh
# Dry run on recorded responses: no network, no cost.
pnpm soro eval run synthetic-text-drafting --fixtures evals/text/zz-synthetic/recordings.json

# Live: calls paid providers. Only after the maintainer approves the cost (CLAUDE.md "Budget").
AI_LIVE=1 pnpm soro eval run yoruba-text-drafting [--candidate <id>] [--ratings <csv>]
```

A live run needs an adapter in `ai/src/providers/<name>/text.ts` for every candidate, its API key
in the environment, and stays within `budgetUsdPerTask` per task per day (the budget guard fails
closed). Reports go to `build/evals/<suiteId>/`. Record the outcome and the chosen provider per
task in research.md R-12, then route it in the bundle's `ai-routing.json` (or
`ai/config/routing.json` if it is the default for every language).

## Status

| Language       | Eval set                                                                                                            | Candidates | R-12                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------- |
| `zz-synthetic` | 3 synthetic items (harness proof)                                                                                   | `fixture`  | n/a                                                   |
| `yo`           | empty: ~300 items, built from the approved syllabus after Phase 8c (decided 2026-11-30) and verified by `rev-yo-01` | not chosen | deferred until after Phase 8c; drafting stays blocked |
