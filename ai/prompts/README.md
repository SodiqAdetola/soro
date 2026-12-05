# Prompt templates

Every AI drafting or checking call uses a prompt from this folder
(contracts/ai-interface.md "Prompts"; research A14).

## Layout

`ai/prompts/<task>/<version>.md`, where `<task>` is a task ID in `ai/src/tasks.ts` and
`<version>` is a positive integer. Each file is frontmatter, then the prompt body:

```markdown
---
task: draft.sentence
version: 1
outputSchema: draftSentenceOutput
languageCodes: ['*']
changelog: First version.
---

The prompt body, with {{placeholders}} filled from the request input.
```

| Field           | Meaning                                                                                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`          | The task ID. Must equal the folder name.                                                                                                                                   |
| `version`       | Must equal the file name.                                                                                                                                                  |
| `outputSchema`  | A name in `AI_OUTPUT_SCHEMAS` (`content-schema/src/ai-output.ts`). The response is validated against it and retried at most twice.                                         |
| `languageCodes` | The languages the prompt was written and evaluated for, or `['*']` for a language-neutral prompt whose language details come from the bundle through the input. Data only. |
| `changelog`     | What changed from the previous version, and why.                                                                                                                           |

Placeholders are `{{name}}`. A string input is inserted as is; anything else as JSON. A missing
input is an error, never an empty string.

## Versions are immutable once used

A prompt version that has been used is never edited: a change is a new version (`2.md`), with a
changelog line. `versions.lock.json` holds the SHA-256 of every version:

- `ai/tests/prompts.test.ts` fails if a locked version's file changes or disappears, or if a
  prompt file has no lock entry.
- `soro draft` and `soro check` refuse a prompt version that is not in the lock, so nothing
  unlocked is ever used.

To add a version, write the file and add its hash in the same pull request:

```sh
shasum -a 256 ai/prompts/<task>/<version>.md
```

A retired task (`RETIRED_TASKS` in `ai/src/tasks.ts`, for example `draft.distractors`) keeps its
locked files but is no longer in the task registry, so it cannot be called. `soro draft` also
refuses a version that drafted per exercise (`PROMPT_RETIRED`: `draft.sentence` 1 and
`draft.alternatives` 1).

Provenance records `promptId` (the task folder) and `promptVersion` on every drafted item.
