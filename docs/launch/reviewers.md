# Native-speaker reviewers (Standard Yoruba)

**Launch-critical.** Soro needs 2–3 Standard Yoruba native-speaker reviewers before any content can
reach learners (constitution Principle IV, plan.md Phasing). They are on the critical path for:

- **R-12**: verifying the ~300-item eval set for AI text providers;
- **R-13**: blind rating of ~100 AI text-to-speech clips per candidate provider, for tone accuracy,
  naturalness and slow-speed clarity (at least 2 reviewers). Soro does not use native-speaker
  recordings, so reviewers rate and approve audio; they are never asked to record it;
- **R-05**: labelling the speech-checking test set per word;
- **approval of all launch content**: text, whether AI-drafted or human-authored, and every
  AI-generated audio clip.

> **This repository is public.** Record only the pseudonymous reviewer IDs and status here. Keep
> names, contact details, rates and signed contracts outside the repository.

## Selection criteria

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
- Conflict of interest: a reviewer does not approve items they authored themselves.
- Notice period and handover of any items in their review queue.

## Reviewer IDs

Each reviewer gets a Supabase account with the `reviewer` role (data-model.md). The account's user
ID is what `content_review_events.actor_id` records, so every approval is traceable to one
reviewer. The label below is the human-readable pseudonym used in this file and in review notes.

| Label                | `actor_id` (Supabase user ID) | Roles in launch work | Status        |
| -------------------- | ----------------------------- | -------------------- | ------------- |
| rev-yo-01            | _not created_                 | —                    | Not recruited |
| rev-yo-02            | _not created_                 | —                    | Not recruited |
| rev-yo-03 (optional) | _not created_                 | —                    | Not recruited |

## Onboarding checklist (per reviewer)

1. Selection test passed.
2. Contract signed (stored outside the repository).
3. Supabase account created with the `reviewer` role; `actor_id` recorded above.
4. Briefed on the review baseline, the strict-teaching rule (Principle III), and how to request
   changes versus approve.
5. Completed a trial batch of 20 items, double-checked by a second reviewer.

## Pending reviews

| Task       | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Status                                                         | Blocks                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------ |
| T159       | Review `content/languages/yo/profile.json`: the tone inventory (high acute, low grave, mid unmarked), tone-bearing vowels and syllabic nasals, the underdot letters ọ ẹ ṣ, the keyboard input equivalences (o→ọ, e→ẹ, s→ṣ), the tone value names used in screen-reader feedback (acute = high, grave = low, unmarked = mid; `valueLabelKeys`, added 2026-11-28) and the review baseline (Standard Yoruba).                                                          | Waiting for a reviewer                                         | Approving any real content item; any non-dev pack build or publish |
| —          | Review `content/languages/en/profile.json`, the **base-language** profile (decided 2026-11-28): Latin script, left to right, space segmentation, no dimensions, review baseline "Standard written English". **Reviewer: the project owner** (a fluent English speaker), not a recruited native-speaker reviewer.                                                                                                                                                    | **Approved** by the project owner, 2026-11-28 (profile v1.0.0) | Nothing (it blocked non-dev pack builds until approved)            |
| T191, T192 | Review `content/languages/en/profile.json` **v1.1.0** additions (2026-11-29): the `spellingVariants` list (79 British/American groups, such as colour/color, organise/organize, centre/center, practise/practice, licence/license) and the `typoTolerance` allowance for typed English answers (one letter edit, in words of at least five letters). Check for missing common pairs and for pairs that are really different words. **Reviewer: the project owner.** | Waiting for the project owner                                  | Nothing in dev; the release of v1.1.0 in a non-dev pack            |

## Status log

| Date       | Update                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-28 | Tracker created. Recruitment not started.                                                                                                                                       |
| 2026-11-28 | `yo.json` drafted (T021); its native-speaker review is T159.                                                                                                                    |
| 2026-11-28 | `en.json` (base-language profile) added for grading typed English answers; the project owner reviews it.                                                                        |
| 2026-11-28 | `en.json` v1.0.0 **approved by the project owner** after a plain-English review. Follow-ups: British/American spelling variants (T191) and base-language typo tolerance (T192). |
