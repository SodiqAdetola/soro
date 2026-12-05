# Text-to-speech evals (R-13)

The formal blind check of AI text-to-speech candidates (research R-13; tasks T135). Soro uses no
native-speaker recordings: these are AI voices only. Code: `tools/src/eval-harness/tts-blind.ts`.

## Files per language: `evals/tts/<code>/`

| File              | Contents                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `candidates.json` | Each candidate's full settings, in the `tts.json` shape (T244), so either can be made the bundle's provider by copying it.                                                      |
| `test-set.json`   | `{languageCode, verifiedBy, items: [{itemId, text, kind: word\|sentence, group?}]}`. Items sharing a `group` are a minimal-pair group (tone, or underdot). Words and sentences. |
| `bar.json`        | The pass bar, **fixed before rating starts** (`status: "fixed"`, `fixedAt`, `fixedBy`). Scoring refuses an unfixed bar.                                                         |

## Steps

1. Generate clips for every test item with each candidate (`soro content synthesize`, through
   the budget guard; paid, so only after the maintainer approves) into
   `<clips>/<candidateId>/<itemId>.wav`. For candidates that accept phonemes (FR-084), add
   `<itemId>.phonemes.wav`.
2. Hide provider and voice: `pnpm soro eval run tts-blind --language <code> --clips <clips>
--out <rater folder> --key <key file outside the rater folder>`. Clips are renamed to random
   IDs and shuffled; the rater gets only the clips and `ratings.csv`.
3. The rater (`rev-yo-01`, plus a second listener when available) fills `ratings.csv`: tone and
   vowel right (1) or wrong (0), naturalness and clarity at slow speed (0.7×) 1–5.
4. Score: `pnpm soro eval score tts-blind --language <code> --key <key> --ratings <csv>`.
   **Hard gate**: a candidate with any tone or vowel wrong in a minimal-pair group fails,
   however natural it sounds. Otherwise it must meet every bar.
5. Record the ratings and the selection (the cheapest passing candidate) in research.md R-13,
   and copy the selected candidate's settings to `content/languages/<code>/tts.json`. If none
   passes, set `provider: "none"` (T234).

Clips and keys are not committed (they hold provider output); keep them outside the repository.
