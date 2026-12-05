# Native-speaker reviewers (Standard Yoruba)

**Launch-critical.** Every Yoruba content item needs a Standard Yoruba native-speaker reviewer
before it can reach learners (constitution Principle IV, plan.md Phasing).

**Decided 2026-11-29**: the project owner is the **primary native-speaker reviewer for Yoruba**,
recorded below as `rev-yo-01`. A separately recruited reviewer is no longer required for launch.
`rev-yo-01` covers:

- **T159**: the native-speaker review of the Yoruba profile;
- **approval of all launch content**: text, whether AI-drafted or human-authored, and every
  AI-generated audio clip;
- **R-13**: the text-to-speech ratings, including the formal blind check of sampled clips (T135).
  Soro does not use native-speaker recordings, so reviewers rate and approve audio; they are never
  asked to record it;
- **R-05**: labelling the speech-checking test set per word;
- **R-12**: verifying the eval set for AI text providers.

A **spot check** of every unit is required before its release (FR-097; see below). Until a second
fluent speaker is found (T291), `rev-yo-01` may record it, and the build then warns.

> **This repository is public.** Record only the pseudonymous reviewer IDs and status here. Keep
> names, contact details, rates and signed contracts outside the repository.

## Selection criteria

These apply to any reviewer recruited later, including a second reviewer for the spot check.
`rev-yo-01` (the project owner) is exempt from the paid selection test and the contract.

- Native speaker of Yoruba, fluent and literate in **Standard Yoruba** (the review baseline that
  `content/languages/yo/profile.json` declares as `reviewBaseline`).
- Writes tone marks and underdots correctly and consistently, checked with a short paid test:
  mark up 30 unmarked sentences and correct 20 seeded errors.
- Comfortable judging naturalness and register for adult beginners learning from English.
- Can work in English for review notes.
- Able to listen critically to audio for tone correctness (needed for R-13 and audio approval).
- Available for at least 5 hours a week during content production.
- At least one reviewer with teaching or editing experience, if possible.
- Diversity of regional background is useful for spotting variety drift, as long as every
  reviewer reviews **against Standard Yoruba**.

## Contract (terms to cover)

- Scope: review and approval of text and audio items, eval-set verification, and blind ratings.
- Payment: per item or per hour, with the rate agreed for each task type.
- Confidentiality of unreleased content and eval sets.
- Rights: Soro owns review notes and corrections. Reviewers agree that their pseudonymous ID is
  stored in the audit trail (`content_review_events`) permanently.
- Data protection: what personal data Soro holds about the reviewer (a contact email and their
  account), where it is held (UK/EU), and for how long.
- Conflict of interest: a reviewer does not approve items they authored themselves. `rev-yo-01`
  approves AI-drafted items; any item the project owner writes or substantially rewrites by hand
  is marked `humanAuthored` with the owner as author, and is always included in the second-reviewer
  spot check when one runs.
- Notice period and handover of any items in their review queue.

## Reviewer IDs

Each reviewer gets a Supabase account with the `reviewer` role (data-model.md). The account's user
ID is what `content_review_events.actor_id` records, so every approval is traceable to one
reviewer. The label below is the human-readable pseudonym used in this file and in review notes.

| Label     | `actor_id` (Supabase user ID) | Roles in launch work                                                                         | Status                                   |
| --------- | ----------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------- |
| rev-yo-01 | _not created_                 | Primary reviewer: T159, approval of all text and audio, R-13 and R-05 ratings, R-12 set      | Confirmed 2026-11-29 (the project owner) |
| rev-yo-02 | _not created_                 | Spot checks per unit (required before release; `rev-yo-01` until then), second R-13 listener | Not recruited (T291)                     |

## Onboarding checklist (per reviewer)

For `rev-yo-01`, steps 1, 2 and 5 do not apply.

1. Selection test passed.
2. Contract signed (stored outside the repository).
3. Supabase account created with the `reviewer` role; `actor_id` recorded above.
4. Briefed on the review baseline, the strict-teaching rule (Principle III), and how to request
   changes versus approve.
5. Completed a trial batch of 20 items, double-checked by `rev-yo-01`.

## Spot check per unit (required before release; decided 2026-11-30, amended 2026-12-05)

Every unit has a spot check before its packs are released (FR-097). A check covers **every item the
unit introduces, every sentence of the unit and every clip they use**, not a sample. It is recorded
with `soro review spot-check record --course <id> --unit <id> --reviewer <rev-xx-NN> --result
passed|problemsFixed`, which appends to the course's `spot-checks.json` and works out from the
approval records whether the checker also approved the content (`sameAsApprover`, never typed).

- `soro pack build --env prod` fails with `SPOT_CHECK_MISSING` for a unit with no check, and with
  `SPOT_CHECK_STALE` once the unit has gained an item, sentence or clip since its latest check.
  IDs, not versions, are compared, so a correction needs no new check.
- Until a second fluent reader of Standard Yoruba is found (`rev-yo-02`, T291), `rev-yo-01` may
  record the check; the build then warns `SPOT_CHECK_SAME_APPROVER`.
- A problem found is fixed with `soro content correct` (or withdrawn) before the check is recorded
  as `problemsFixed`. Results feed the agreement figures for Shadow Mode only as an extra human
  signal; they are not the automated verdict.
- The second speaker, when found, also reviews the Yoruba profile once.

## Shadow Mode (T187; FR-061 to FR-063)

Every language starts in `shadow` for every content type. In Shadow Mode:

- **You see the validation results** for each item in `soro review queue`: each check's verdict,
  its details and the overall automated verdict (`approve` or `review`).
- **You decide independently.** The automated verdict is evidence to measure, not advice to
  follow. Read the item as if no check had run; if a check flags something, look at it, but approve
  or request changes on your own judgement. Never approve an item because the checks passed.
- **Your decision is the only approval.** Nothing is approved automatically under `shadow` or
  `human`. Each decision is recorded with the automated verdict beside it, so the agreement between
  you and the checks can be measured (`soro report agreement`).
- **Audit duties begin only if a content type moves to `auto_with_audit`.** That move needs
  evidence that meets the type's bar and is published by the maintainer (`policy_publish`). From
  then on, a sample of the automatic approvals for that type appears in `soro review audit list`:
  confirm or reject each one (`soro review audit decide --item … --version … --confirm|--reject
--note …`). A rejection is followed by `soro content correct` or `soro content withdraw`. If
  agreement over the audit window falls below the bar, the server moves the type back to `shadow`
  by itself, and everything returns to human review.

## Pending reviews

| Task       | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Status                                                                                   | Blocks                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| T159       | Review `content/languages/yo/profile.json`: the tone inventory (high acute, low grave, mid unmarked), tone-bearing vowels and syllabic nasals, the underdot letters ọ ẹ ṣ, the keyboard input equivalences (o→ọ, e→ẹ, s→ṣ), the tone value names used in screen-reader feedback (acute = high, grave = low, unmarked = mid; `valueLabelKeys`, added 2026-11-28) and the review baseline (Standard Yoruba).                                                          | **Done** 2026-12-04 by `rev-yo-01` (profile v1.1.0; docs/languages/yo/profile-review.md) | Approving any real content item; any non-dev pack build or publish |
| T135       | R-13 formal blind check of sampled text-to-speech clips from the primary candidate (Google Gemini-TTS) and the fallback (ElevenLabs Eleven v3), provider and voice hidden, including tone minimal pairs and underdot pairs (a voice that fails them fails). Rater: `rev-yo-01`, plus a second listener if available.                                                                                                                                                | Informal pass done 2026-11-29; formal check waiting                                      | Approving any launch audio clip                                    |
| —          | Spot check of every unit (items, sentences, clips) before release, by `rev-yo-02` when found (T291), else `rev-yo-01` with a build warning. Required (FR-097).                                                                                                                                                                                                                                                                                                      | Per unit, before its release                                                             | Release of that unit                                               |
| —          | Review `content/languages/en/profile.json`, the **base-language** profile (decided 2026-11-28): Latin script, left to right, space segmentation, no dimensions, review baseline "Standard written English". **Reviewer: the project owner** (a fluent English speaker), not a recruited native-speaker reviewer.                                                                                                                                                    | **Approved** by the project owner, 2026-11-28 (profile v1.0.0)                           | Nothing (it blocked non-dev pack builds until approved)            |
| T191, T192 | Review `content/languages/en/profile.json` **v1.1.0** additions (2026-11-29): the `spellingVariants` list (79 British/American groups, such as colour/color, organise/organize, centre/center, practise/practice, licence/license) and the `typoTolerance` allowance for typed English answers (one letter edit, in words of at least five letters). Check for missing common pairs and for pairs that are really different words. **Reviewer: the project owner.** | Waiting for the project owner                                                            | Nothing in dev; the release of v1.1.0 in a non-dev pack            |

## Status log

| Date       | Update                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-11-28 | Tracker created. Recruitment not started.                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-11-28 | `yo.json` drafted (T021); its native-speaker review is T159.                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-11-28 | `en.json` (base-language profile) added for grading typed English answers; the project owner reviews it.                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-28 | `en.json` v1.0.0 **approved by the project owner** after a plain-English review. Follow-ups: British/American spelling variants (T191) and base-language typo tolerance (T192).                                                                                                                                                                                                                                                                        |
| 2026-11-29 | The project owner confirmed as the primary Yoruba reviewer (`rev-yo-01`): T159, content and audio approval, R-05 and R-13 ratings. A second-reviewer spot check (profile plus about 10% of each unit) is recommended, non-blocking.                                                                                                                                                                                                                    |
| 2026-11-29 | R-13 informal pass by `rev-yo-01`: Google text-to-speech (an English voice given fully marked Yoruba text, with a Yoruba-accent style instruction) produced correct tones and vowels, including ọkọ / ọkọ̀ / ọkọ́, e/ẹ and o/ọ. A formal blind check of sampled clips is still required (T135).                                                                                                                                                          |
| 2026-12-04 | **T159 done.** `rev-yo-01` reviewed the Yoruba profile, researched first (docs/languages/yo/profile-review.md). Corrected: the macron for mid tone on syllabic nasals. Accepted in typed answers: `sh` for `ṣ` and the vertical line below. Baseline now "Standard Yoruba (Nigerian standard orthography)". Typed answers never require marks (constitution v3.0.0). No item left for a second speaker; the optional profile spot check still applies. |
| 2026-12-05 | **Spot checks are required per unit before release (T278).** A check covers every item the unit introduces, every sentence and every clip, not about 10%; `rev-yo-01` may record it until a second fluent speaker is found, with a build warning. Replaces the 2026-11-29 "recommended, non-blocking" spot check.                                                                                                                                      |
