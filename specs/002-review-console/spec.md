# Feature Specification: Soro Review Console

**Feature Branch**: `002-review-console`

**Created**: 2026-12-27

**Status**: Draft

**Input**: User description: "Soro Review Console: a private admin web app that runs only on my Mac (localhost), for reviewing and approving course content, replacing day-to-day use of the soro CLI for review work. [Full description: reviewers sign in with their own Soro account, checked against content_reviewers; no privileged or AI keys in the browser; dashboard, drafting and synthesis with cost confirmation, text review, audio review, spot checks, problem reports, error-rate outliers, design approvals, course preview, publish; no hosting cost, reuse existing backend functions and tool logic, private content stays private, follows the constitution and design system.]"

## Overview

Today every content-review step (drafting, two-pass review, spot checks, problem reports, design
approvals, building and publishing packs) is done with `soro` commands in a terminal. That works,
but it is slow for the work that dominates launch: listening to hundreds of clips, reading
hundreds of items and sentences, and keeping track of where each unit stands.

The Review Console is a private web app that runs on the reviewer's own computer and is opened in
a browser at a local address. It does the same work as the commands, with the same rules and the
same records, in a screen built for fast, keyboard-driven review. It adds no new approval path: a
decision made in the console is recorded exactly as the same decision made with the command line
(feature 001, FR-061 to FR-064, FR-090, FR-097, FR-098). It is language-agnostic: nothing in it
names or special-cases a language.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Review a unit's text quickly (Priority: P1)

The reviewer opens the console, signs in with their own Soro account, picks a unit and works
through its drafted items and sentences (pass 1). For each one they see, side by side, the target
text, its meaning or translation, the accepted answers in each direction, the tiles, and the
automatic check results (score, verdict and each check). They approve it, correct it (edit, see
the checks re-run, then approve), or reject it with a reason, using the keyboard, and move
straight on to the next one.

**Why this priority**: Text review is the largest share of review work and blocks everything
after it (audio, spot checks, packs). Doing it faster is the main reason for the console.

**Independent Test**: With a unit's drafts in review, the reviewer can decide every item and
sentence in pass 1 using only the keyboard, and the recorded decisions are identical in form to
those made with `soro review decide`.

**Acceptance Scenarios**:

1. **Given** a signed-in reviewer for a language and a unit with sentences in review, **When**
   they open the unit's text review, **Then** each sentence is shown with all its text parts
   (sentence, translation, accepted answers both ways, tiles) and its check results together, and
   only content in the reviewer's languages is listed.
2. **Given** a sentence in review, **When** the reviewer presses the approve shortcut, **Then** a
   decision is recorded for every text part still in review, under the policy in force for its
   language and content type, with the reviewer's ID, and the next sentence opens.
3. **Given** a sentence whose accepted answer is wrong, **When** the reviewer edits that answer
   and confirms, **Then** the corrected version is saved as a new version, the automatic checks
   run on it and their results are shown, and only after that can the reviewer approve it.
4. **Given** an item in review, **When** the reviewer rejects it, **Then** they must give a
   reason, the item moves to "changes requested" with that reason, and it no longer appears in
   the review list.
5. **Given** a sentence one of whose parts fails to record (for example the backend refuses it),
   **When** the reviewer approves, **Then** the console shows which parts were decided and which
   were not, and nothing is shown as approved that was not.
6. **Given** a reviewer whose languages do not include a course's target language, **When** they
   sign in, **Then** that course and its content are not shown and cannot be decided.

---

### User Story 2 - Review audio quickly (Priority: P1)

Once a unit's text is approved and its clips are generated, the reviewer works through pass 2:
each clip is shown beside its approved text with the voice that made it. Space plays the clip,
arrow keys move between clips, and "play all" plays a unit's clips in order. Where a clip has
several takes, the reviewer compares them and picks one. They approve a clip or request a new
take. For a word clip cut out of a carrier phrase, the console shows where it was cut, so a bad
cut can be heard and seen.

**Why this priority**: Every form and sentence has a clip (001 FR-082), so audio review is as
large as text review, and listening in a terminal is the slowest step today.

**Independent Test**: With a unit's clips generated, the reviewer can decide every clip using
only the keyboard, including picking between takes, and each decision is recorded as with
`soro review decide --pass audio`.

**Acceptance Scenarios**:

1. **Given** a unit whose text is approved and clips are generated, **When** the reviewer opens
   audio review, **Then** each clip is listed beside its approved text with its voice and any
   automatic flags (for example "too long" or "no clear pause").
2. **Given** the audio review list, **When** the reviewer presses space, **Then** the current clip
   plays; arrow keys move to the previous or next clip; "play all" plays every clip in the unit in
   order and can be stopped.
3. **Given** a clip with three takes, **When** the reviewer picks take 2 and approves, **Then**
   take 2 is approved and the other takes are not, and this is recorded.
4. **Given** a word clip trimmed from a carrier phrase, **When** it is selected, **Then** the
   console shows the untrimmed recording with the cut position marked, and the trimmed clip.
5. **Given** a poor clip, **When** the reviewer requests a new take, **Then** the clip is marked
   as needing a new take with the reviewer's reason, and it appears in the next synthesis run for
   that unit.
6. **Given** an item whose text parts are not all approved, **When** the reviewer opens audio
   review, **Then** its clips are not offered for decision.

---

### User Story 3 - See where every unit stands (Priority: P2)

The dashboard shows, per course and unit, how much is drafted, waiting for review, approved,
voiced, spot-checked and released, and this month's spend against each AI and text-to-speech
budget cap. From it the reviewer goes straight to the next piece of work.

**Why this priority**: It replaces piecing status together from several commands, and it is the
console's home screen, but review (P1) delivers value without it.

**Independent Test**: For a course with units in different states, the dashboard counts match
what the existing commands report, and the spend matches the tools' own spending record.

**Acceptance Scenarios**:

1. **Given** a course with several units, **When** the reviewer opens the dashboard, **Then**
   each unit shows counts for drafted, in review, approved, voiced, spot-checked and released, for
   items, sentences and clips.
2. **Given** spend recorded this month, **When** the dashboard is shown, **Then** each budget cap
   in force this month is shown with the amount spent and the amount left, and a cap that is
   reached is clearly marked.
3. **Given** a unit with content waiting for review, **When** the reviewer selects it, **Then**
   they go to that unit's review in the right pass.

---

### User Story 4 - Draft and voice a unit with cost shown first (Priority: P2)

For a unit of an approved plan section, the maintainer starts drafting items, then sentences,
then accepted-answer alternatives. Before anything is sent to a provider, the console shows the
estimated cost and what is left of the cap, and asks for confirmation. Once text is approved, the
maintainer starts audio synthesis for it in the same way.

**Why this priority**: Drafting is less frequent than review and works today from the command
line, but bringing it into the console completes the loop and makes the cost visible before
spending.

**Independent Test**: Starting a draft for a unit shows an estimate and spends nothing until
confirmed; after confirmation the drafts appear in the unit's review list and the spend appears on
the dashboard.

**Acceptance Scenarios**:

1. **Given** a unit in an approved plan section, **When** the maintainer chooses "draft
   sentences", **Then** the console shows the estimated cost, the cap and the amount left, and no
   provider is called until they confirm.
2. **Given** a unit whose plan section is not approved, **When** drafting is requested, **Then**
   it is refused with the reason, before any provider call.
3. **Given** an estimate that would go past the cap, **When** the maintainer views it, **Then** the
   console says the run would exceed the cap and does not offer to start it.
4. **Given** approved text without clips, **When** the maintainer chooses "synthesize audio",
   **Then** the console lists what will be voiced, how many are already cached (free), and the
   estimated cost, and waits for confirmation.
5. **Given** a running draft or synthesis, **When** it finishes or fails, **Then** the console
   shows what was produced, what failed and why, and the actual cost.

---

### User Story 5 - Record a unit's spot check (Priority: P2)

A fluent speaker records a unit's spot check in the console. The console shows what the check
covers (the unit's introduced items, all its sentences and every clip they use), and, if the unit
was checked before, what has been added or changed since that check. They record the result
(passed, or problems found and fixed) with an optional note.

**Why this priority**: A recorded spot check is a release gate for every unit (001 FR-097).

**Independent Test**: Recording a spot check in the console produces a record identical in form
to `soro review spot-check record`, and the publish screen then treats the unit as checked.

**Acceptance Scenarios**:

1. **Given** a unit with approved content, **When** the checker opens its spot check, **Then** the
   items, sentences and clips covered are listed, each playable or readable.
2. **Given** a unit checked before that has since gained a sentence and had one corrected,
   **When** the checker opens its spot check, **Then** the new sentence and the corrected one are
   marked as changed since the last check.
3. **Given** the checker is also the person who approved the content, **When** the check is
   recorded, **Then** the record shows that the checker and approver are the same person, worked
   out from the approval records, never typed.

---

### User Story 6 - Resolve learners' problem reports (Priority: P2)

The reviewer sees learners' problem reports for their languages, grouped by exercise, with the
reason and, where there is one, the answer as typed. They resolve each group by accepting the
typed answer as a new accepted answer, correcting the content, withdrawing it, or dismissing the
report.

**Why this priority**: Reports are how released mistakes come back; they must be handled, but
volume is low before launch.

**Independent Test**: With reports in the queue, each resolution in the console has the same
effect as the matching command (`review reports resolve`, `content correct`, `content withdraw`).

**Acceptance Scenarios**:

1. **Given** several reports on one exercise, **When** the reviewer opens the queue, **Then**
   they appear as one group with the count, the reasons and each typed answer.
2. **Given** a "correct answer rejected" report, **When** the reviewer chooses "accept answer",
   **Then** the typed answer is added as a new accepted-answer draft, the automatic checks run on
   it at once and their results are shown on the same screen, and the reviewer can approve it
   there; the approval is a normal recorded review decision with its check evidence, and the
   reports are resolved.
3. **Given** "accept answer" where an automatic check fails on the new draft, **When** the results
   are shown, **Then** it cannot be approved on that screen, it stays in the review queue as usual,
   and the reports stay open until it is decided.
4. **Given** a group, **When** the reviewer withdraws the item, **Then** they must give a reason,
   the withdrawal reaches downloaded lessons as for any withdrawal, and the reports are resolved.
5. **Given** reports, **When** shown, **Then** nothing in them identifies a learner or device.

---

### User Story 7 - Approve the course design (Priority: P3)

The maintainer views the spine, each course plan section and the approved personal-names list,
sees whether each is approved as it stands, and approves or re-approves it, instead of running
the approval commands or editing approval records by hand.

**Why this priority**: Design approvals are infrequent, but hand-written approvals are error-prone
and drafting is blocked without them.

**Independent Test**: Approving a plan section in the console produces the same approval record
as `soro plan approve`, and the same refusals.

**Acceptance Scenarios**:

1. **Given** a plan section edited since its approval, **When** the maintainer views it, **Then**
   it is shown as "changed since approval", with what changed.
2. **Given** a plan section whose spine section is not approved, **When** the maintainer approves
   it, **Then** the approval is refused with the same reason the command gives.
3. **Given** the names list, **When** the maintainer approves it, **Then** an approval with its
   current content hash is recorded.

---

### User Story 8 - Preview the course as a learner (Priority: P3)

Before release, the reviewer plays a lesson or a review node exactly as a learner would, with the
same exercises, answer checking, feedback and audio, to catch problems that only show in use.

**Why this priority**: Valuable as a final check, but the spot check already covers correctness.

**Independent Test**: Playing a lesson in the preview gives the same exercises in the same order
and the same verdicts for the same answers as the app.

**Acceptance Scenarios**:

1. **Given** a unit whose lessons are generated, **When** the reviewer starts a lesson preview,
   **Then** it presents the same exercises, accepts and rejects answers in the same way, and shows
   the same feedback as the app.
2. **Given** a preview, **When** it ends, **Then** no learner progress, events or reports are
   recorded anywhere.

---

### User Story 9 - Publish ready units (Priority: P3)

The maintainer sees which units are ready (all content approved, spot-checked and not changed
since), builds their lesson packs, sees exactly what will be released, and publishes. Anything the
build rules reject is refused, with the reasons.

**Why this priority**: Publishing is rare, and the commands already do it; the console makes the
release contents visible before publishing.

**Independent Test**: Publishing from the console releases exactly what `soro pack build`,
`soro content verify` and `soro pack publish` would, and refuses what they refuse.

**Acceptance Scenarios**:

1. **Given** a unit with a spot check older than a newly added sentence, **When** the maintainer
   builds, **Then** the unit is refused with the reason, and other ready units still build.
2. **Given** a successful build, **When** the maintainer views the release, **Then** they see each
   pack, its version, the units and the number of items, sentences and clips, and what changed
   since the last release.
3. **Given** the build passes verification, **When** the maintainer confirms publish, **Then** the
   packs are published and the dashboard shows the units as released.

---

### User Story 10 - Recheck error-rate outliers (Priority: P3)

When aggregated error rates are available for an ended month, the maintainer sees the outlier
items to recheck and can go from each to its content to correct or withdraw it.

**Why this priority**: Only useful once learners exist; it depends on data that does not yet
exist.

**Independent Test**: The outliers shown for a month match `soro report error-rates --outliers`
for that month.

**Acceptance Scenarios**:

1. **Given** a month with no data or fewer than 10 learners per item, **When** the maintainer opens
   outliers, **Then** the console says none are available, without error.
2. **Given** outliers for a month, **When** the maintainer opens one, **Then** they see its item,
   error rate and unit median, and can open the item to correct or withdraw it.
3. **Given** a reviewer who is not the maintainer, **When** they sign in, **Then** error rates are
   not shown to them.

### Edge Cases

- The reviewer's session expires mid-review: the current decision is not lost silently; they are
  asked to sign in again and the console says whether the last decision was recorded.
- The backend is unreachable: the console says so and records nothing locally as decided.
- An item is decided elsewhere (by the command line or another reviewer) while it is on screen:
  the second decision is refused and the console shows the current state.
- A signed-in account is no longer in `content_reviewers`, or has lost a language: access ends at
  the next request.
- A clip file is missing or will not play: the clip is shown as unplayable and cannot be approved.
- The private content repository is missing or not at the expected place: the console says so and
  offers nothing that needs it.
- The key needed for drafting or synthesis is not available on the machine: drafting and synthesis
  are shown as unavailable, with the reason; review still works.
- A draft or synthesis run is interrupted (console closed, machine asleep): what was finished is
  kept, and the spend recorded for finished calls is correct.
- Two console windows are open: decisions in one are reflected in the other on refresh, and no
  decision is recorded twice.
- A language with no audio (text-to-speech provider "none"): audio review and synthesis are not
  shown for it, and readiness does not wait for clips.
- Right-to-left or non-Latin target scripts are shown correctly in every screen.
- The console is opened from another computer on the same network: it is not reachable.

## Requirements *(mandatory)*

### Functional Requirements

**Access and security**

- **FR-001**: The console MUST run on the reviewer's own computer and MUST be reachable only from
  that computer. It MUST NOT be hosted online.
- **FR-002**: A reviewer MUST sign in with their own Soro account. Access MUST be granted only to
  accounts listed as content reviewers, and each reviewer MUST see and decide only content in the
  languages they are listed for.
- **FR-003**: Actions that spend money, publish, approve course design or show error rates
  (drafting, synthesis, design approvals, publish, error-rate outliers) MUST be available only to
  the maintainer. Correcting content, accepting a learner's answer and withdrawing content are
  also maintainer-only until the backend allows the reviewer role to do them (research D3, gap
  4). Other reviewers get review (approve and reject), spot checks, problem reports (view and
  dismiss) and preview for their languages.
- **FR-004**: No privileged backend key and no AI or text-to-speech provider key MUST ever reach
  the browser. Provider calls MUST be made by the local tools, using the key held in the
  computer's secure key store, never from the browser.
- **FR-005**: Every decision MUST be made with the signed-in reviewer's own identity, so the
  backend's existing role checks apply, and MUST be recorded with that reviewer's pseudonymous ID.
- **FR-005a**: The review-only features (text review, audio review, spot checks, problem reports
  and course preview) MUST be designed so they could later be served as a free, static hosted
  site that works using only the reviewer's own sign-in: they MUST depend on nothing but the
  reviewer's own session and the existing backend, with no keys and no server run by the project.
  Hosting them is future work and out of scope now (see Out of Scope).
- **FR-005b**: The maintainer-only features (drafting, synthesis, design approvals, publishing and
  error-rate outliers) MUST stay available only in the local console, and MUST NOT be part of
  anything that could be hosted.
- **FR-006**: Private course content (drafts, clips, corpora, plans) MUST stay in the private
  content repository and local clip cache. The console MUST NOT write any of it to the public
  repository.

**Same rules, same records**

- **FR-007**: Every action MUST use the existing backend functions and the existing tool logic,
  and MUST produce the same records, with the same refusals, as the matching `soro` command
  (feature 001 contracts/tools-cli.md). The console MUST NOT add an approval path, change a rule,
  or approve anything the commands would refuse.
- **FR-008**: The console MUST be language-agnostic: no screen, rule or behaviour may name or
  special-case a language. Everything language-specific MUST come from the language bundle.
- **FR-009**: The commands MUST keep working; the console replaces them for daily review work but
  does not remove them.

**Dashboard**

- **FR-010**: The dashboard MUST show, per course and unit, counts of items, sentences and clips
  that are drafted, in review, changes requested, approved, voiced and released, and, per unit,
  whether it is spot-checked: a recorded check that covers the unit's current items, sentences
  and clips (a per-unit flag, matching feature 001 FR-097, not a count).
- **FR-011** (maintainer): The dashboard MUST show, for each AI and text-to-speech budget cap in force this
  month, the amount spent, the cap and the amount left, from the tools' own spending record.

**Drafting and synthesis**

- **FR-010a** (added 2026-12-29): Each unit MUST have an overview page, opened from its dashboard
  row, that shows its whole journey (words and phrases, sentences, audio, lessons, spot check,
  preview, release), each step done, waiting for the reviewer (with counts), next, or not yet, and
  one main button for the next action. The same steps MUST head every screen of the unit, with the
  current one marked. Doing approved work again MUST stay possible and MUST first say what it does
  and what is already done.
- **FR-012**: The maintainer MUST be able to start, for one unit of an approved plan section,
  drafting of items, sentences or accepted-answer alternatives, and audio synthesis for approved
  text.
- **FR-013**: Before any provider call, the console MUST show what will be produced, the
  estimated cost, the cap and the amount left, and MUST start only after explicit confirmation. A
  run whose estimate would exceed the cap MUST NOT be offered. Clips that the generation cache
  already holds MUST be shown as free.
- **FR-014**: The console MUST show the progress and outcome of a run: what was produced, what
  failed and why, and the actual cost.

**Text review (pass 1)**

- **FR-015**: For each item or sentence in review, the console MUST show all its text parts
  together (target text, meaning or translation, accepted answers in each direction, tiles) with
  the automatic check results (score, verdict and each check).
- **FR-015a** (added 2026-12-29): Quality checks MUST be summed up once for each entry, with
  failures standing out and the rest behind an expander. Internal IDs MUST be shown only on request.
- **FR-016**: The reviewer MUST be able to approve, correct (edit, then approve after the checks
  re-run on the new version), or reject with a required reason. Reject records "changes
  requested" with the reason.
- **FR-017**: Approving or rejecting an item or sentence MUST record one decision per text part
  still in review, so each part keeps its own approval record and agreement figure. If any part
  fails, the console MUST show which parts were and were not decided.
- **FR-018**: All text review actions, including moving between items, MUST be possible from the
  keyboard, with shortcuts shown on screen.
- **FR-019**: Target-language text MUST be shown exactly as stored, fully marked, never simplified.

**Audio review (pass 2)**

- **FR-020**: A clip MUST be offered for decision only once every text part of its item or
  sentence is approved and the clip is generated.
- **FR-021**: Each clip MUST be shown beside its approved text with the voice that produced it and
  any automatic flags. Space MUST play or pause, arrow keys MUST move between clips, and "play all"
  MUST play a unit's clips in order and be stoppable.
- **FR-022**: Where a clip has several takes, the reviewer MUST be able to play each, pick one and
  approve it; only the picked take is approved.
- **FR-023**: The reviewer MUST be able to request a new take with a reason; the clip is then
  queued for the next synthesis of its unit.
- **FR-024**: For a word clip trimmed from a carrier phrase, the console MUST show the untrimmed
  recording with the cut position, and the trimmed clip.

**Spot checks**

- **FR-025**: The console MUST record a unit's spot check with the checker's pseudonymous ID, the
  date, the items, sentences and clips covered and the result (passed, or problems found and
  fixed), as feature 001 FR-097 requires.
- **FR-026**: It MUST show what the check covers and, for a unit checked before, what was added or
  corrected since the last check. Whether the checker is also the approver MUST be worked out from
  the approval records.

**Problem reports**

- **FR-027**: The console MUST show learners' problem reports for the reviewer's languages,
  grouped by exercise, with the reasons, the count and each typed answer, and nothing that
  identifies a learner or device.
- **FR-028**: The reviewer MUST be able to resolve a group by accepting the typed answer,
  correcting the content, withdrawing it (with a required reason) or dismissing the reports (with
  a note).
- **FR-028a**: "Accept answer" MUST create the typed answer as a new accepted-answer draft, run the
  automatic checks on it immediately, show the results on the same screen and let the reviewer
  approve it there. The approval MUST be a normal recorded review decision, under the policy in
  force, with its check evidence (feature 001 FR-064); it is not a separate approval path. If any
  automatic check fails, the draft MUST NOT be approvable on that screen and MUST stay in the
  review queue as usual; the reports are resolved only once it is approved.

**Error-rate outliers**

- **FR-029**: When aggregated error rates exist for an ended month, the maintainer MUST be able to
  see the outlier items to recheck, with each item's error rate and its unit's median, and open
  each item to correct or withdraw it. When none exist, the console MUST say so.

**Design approvals**

- **FR-030**: The maintainer MUST be able to view the spine, each course plan section and the
  approved personal-names list, see whether each is approved as it stands or changed since
  approval, and approve or re-approve it, with the same checks and refusals as the commands.
  Approval records MUST NOT need to be written by hand.

**Course preview**

- **FR-031**: The reviewer MUST be able to play any generated lesson or review node as a learner
  would, with the same exercises, answer checking, feedback and audio as the app. The preview
  runs as a new learner with no history, so review nodes use their no-history fallback (their
  own pool). Seeding a preview with a learning history is future work.
- **FR-032**: A preview MUST NOT record learner progress, learning events or problem reports.

**Publish**

- **FR-033**: The maintainer MUST be able to see which units are ready for release, build their
  packs, see what will be released (packs, versions, units, counts and changes since the last
  release), and publish after confirmation.
- **FR-034**: Build and publish MUST apply every existing build and verification rule. Anything
  they reject MUST be refused with its reasons, and other units MUST still build where the rules
  allow.

**Quality**

- **FR-035**: The console MUST meet WCAG 2.2 AA: every action usable by keyboard, visible focus,
  screen-reader labels, sufficient contrast, and audio never the only way to know a state.
- **FR-036**: The console MUST be built from the project design system (`docs/design/`); a
  desktop layout is expected. Any token or component it needs that does not yet exist MUST be
  added to the design system first.
- **FR-037**: All console copy MUST come from locale files, and layouts MUST work with
  right-to-left and non-Latin target scripts.
- **FR-038**: Every error MUST be shown in plain words with what to do next, and the console MUST
  never show an action as done unless the backend or tool confirmed it.

**System health and automation** (added 2026-12-29)

- **FR-039**: Every automatic check MUST be an integrity check (is the record sound, is its file
  there) or a quality check (is the content good). A failed integrity check is a system fault: its
  item is held back and reported with a fix, and MUST NOT be offered as a review decision, recorded
  as agreement or disagreement, or counted in agreement figures.
- **FR-040**: Agreement MUST be reported for each quality check, kind of content (text, audio) and
  language, with what was left out and why. A past decision distorted by a fault MUST be annotated,
  never edited.
- **FR-041**: A record field MUST be required only if something uses it. When a record's format
  changes, existing records MUST be upgraded automatically, with the upgrade recorded.
- **FR-042**: The maintainer MUST be able to run one read-only check across the private content
  repository, drafts, backend, language bundles and the running console. It MUST say each problem in
  plain words, with a safe fix where one exists, and the dashboard MUST show its summary.
- **FR-043**: After an approval or run that changes the private content repository, the change MUST
  be brought into the course, committed and pushed without being asked, never to its main branch
  and never by force. The dashboard MUST say when that failed.
- **FR-044**: A check that is still being measured MUST run in Shadow Mode: it approves nothing, and
  its verdict MUST NOT be shown to a reviewer before they decide. A paid check MUST have its own
  spending cap and MUST NOT run unless asked for.
- **FR-045**: An automated test MUST take a unit through every step in the real console against the
  real migrations and policies, with a messy history and faked providers, on every pull request.
- **FR-046**: The maintainer MUST be able to play one finished unit (with any units before it) on
  their own phone, from their own computer, while the rest of the plan is not ready. Such a test
  build is not a release: it MUST be signed with the local development key only, MUST be refused by
  the release checks and by production builds of the app, and MUST leave the course's files, its
  released versions and the release rules unchanged. It MUST refuse a unit whose lessons are not
  made or are out of date.

### Key Entities

- **Reviewer**: a Soro account listed as a content reviewer, with a pseudonymous reviewer ID and
  the languages they may review; the maintainer is a reviewer with the admin role.
- **Content item**: a text or audio part of a learning item or sentence, with its version,
  provenance, automatic check results and approval state (from feature 001).
- **Learning item / Sentence**: the review units of pass 1 and pass 2, each made of content items.
- **Take**: one of several generated versions of a clip, with its voice and, for a trimmed word
  clip, its cut position.
- **Review decision**: approve, changes requested (with reason) or a correction, by a reviewer,
  under the policy in force.
- **System fault**: an item held back because its record or file is unsound, open until repaired.
- **Spot check**: a fluent speaker's recorded check of a unit, covering its items, sentences and
  clips.
- **Problem report group**: learners' reports on one exercise, with reasons and typed answers,
  and its resolution.
- **Design approval**: an approval of a spine section, the spine settings, a plan section or the
  personal-names list, tied to its content hash.
- **Budget cap and spend**: a monthly spending limit for a group of AI or text-to-speech tasks,
  and the spend recorded against it.
- **Draft or synthesis run**: one confirmed provider run for a unit, with its estimate, outcome
  and actual cost.
- **Lesson pack release**: the packs built from ready units, their versions and contents.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A reviewer can complete pass-1 text review of a unit of 40 items and sentences in
  under half the time the same review takes with the command line, timed on the same unit.
- **SC-002**: A reviewer can complete pass-2 audio review of a unit, listening to every clip once,
  in no more than the total playing time of its clips plus 5 seconds per clip.
- **SC-003**: 100% of review, spot-check, report, design-approval and publish actions can be done
  with the keyboard alone, and every screen passes an automated
  WCAG 2.2 AA check.
- **SC-004**: 0 privileged backend keys and 0 provider keys are present in anything the browser
  receives or stores, checked by an automated test.
- **SC-005**: 0 records made through the console differ in form from those the matching command
  makes, checked by tests that compare both for every action.
- **SC-006**: 0 provider calls are made without a cost estimate shown and confirmed first, and 0
  runs exceed a budget cap.
- **SC-007**: The console adds $0 a month in hosting or service costs.
- **SC-008**: The dashboard's counts and spend match the command-line reports and spending record
  exactly for every course and unit.
- **SC-009**: 0 private content files are written to the public repository by the console.
- **SC-010**: After one week of launch review, the maintainer uses the command line for review
  work only by choice, not because the console lacks a needed action.

## Assumptions

- Each reviewer runs the console on their own computer; there is no shared server. Today the only
  reviewer is the maintainer (`rev-yo-01`). A future reviewer would run their own copy with their
  own account, and would not have the maintainer's provider keys, which is why drafting and
  synthesis are maintainer-only. The review-only features are kept free of keys and of any server
  of ours so that they could later be offered to reviewers as a free static hosted site (FR-005a,
  decided 2026-12-27); that hosting is future work.
- Spot checks and preview read content from the private content repository today. Serving them
  from a hosted site later would need that content to reach the reviewer through their own
  sign-in; how is decided when hosting is specified, not now.
- "Reject" maps to the existing "changes requested" state (001 data-model approval state
  machine); a rejected draft is redrafted or edited, not deleted.
- "Correct" during review creates a new version of the draft that is re-checked before approval,
  so every approval keeps its evidence (Principle IV).
- The maintainer's provider keys are already kept in the computer's secure key store, as the
  tools use them today.
- The spending record is the one the tools already keep on the maintainer's computer; the console
  does not add a new one.
- The course preview uses generated lessons built from approved content, so it shows what would be
  released; it does not preview unapproved drafts as lessons.
- Error-rate outliers stay maintainer-only, as feature 001 FR-099 requires.
- Usage: one or a few reviewers, a few thousand content items per course; no need for scale
  beyond that.
- English is the only console interface language at first; copy still lives in locale files.

## Dependencies

- Feature 001 backend functions for review, reports, spot checks, policies, packs and error rates,
  and the reviewer roles in `content_reviewers`.
- The `soro` tools' logic for drafting, checks, synthesis, design approvals, pack build, verify and
  publish.
- The private content repository and local clip cache on the reviewer's computer.
- The design system in `docs/design/`.

## Out of Scope

- Hosting the console online or making it reachable from other computers. Future work: serving
  the review-only features as a free static hosted site using only the reviewer's own sign-in
  (FR-005a). The maintainer-only features are never hosted (FR-005b).
- A mobile or tablet version.
- Learner analytics beyond the existing aggregated error rates.
- New approval policies, new content types or any change to the approval rules.
- Managing reviewer accounts or their languages (still done by the maintainer as today).
