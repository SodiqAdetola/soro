# Contract: console screens and keyboard

Screens are a non-binding layout reference (constitution X); the keyboard map and the states
below are binding, because tests and SC-001 to SC-003 depend on them. All copy comes from
`console/locales/en.json`. The layout is the approved redesign in `docs/design/console/`
(2026-12-27): a desktop tool that also works in a narrow window (the sidebar moves above the page,
and the queue below the entry), checked by screenshot tests at 1440 and 420 px wide.

## Routes

| Route | Screen | Gateway |
|---|---|---|
| `/sign-in` | Email, then code | – |
| `/` | Dashboard: courses → units table; budget panel (maintainer) | R (+O for budget) |
| `/c/:course/u/:unit` | Unit overview: the whole journey and one next action (added 2026-12-29) | R |
| `/c/:course/u/:unit/text` | Text review (pass 1) | R |
| `/c/:course/u/:unit/audio` | Audio review (pass 2) | R |
| `/c/:course/u/:unit/spot-check` | Spot check | R |
| `/reports` | Problem reports | R (+O for accept, correct, withdraw) |
| `/c/:course/preview[/:lesson]` | Course preview | R |
| `/owner/c/:course/u/:unit/draft[?step=items\|sentences\|voice\|redo]` | The unit's steps: draft and voice, each with its estimate and Start | O |
| `/owner/design` | Spine, plan sections, names list | O |
| `/owner/c/:course/release` | Build, release plan, publish | O |
| `/owner/c/:course/outliers` | Error-rate outliers | O |

`/owner/*` routes and their modules are absent from a hosted build (research D3). Where they are
present, the maintainer reaches them from links (added 2026-12-27): Design approvals in the main
navigation, Release beside each course on the dashboard, and Draft on each unit row, including a
plan unit not generated yet. Reviewers, and a hosted build, get none of these links.

## Guided workflow (added 2026-12-27)

Binding. Every screen shows where the unit is and what comes next; no finished screen is left
idle or silent.

- **Unit overview** (added 2026-12-29): opened from the unit's row. A checklist of words and phrases,
  sentences, audio, lessons, spot check, preview and release, each "done", "waiting for you" with a
  count, "next", "not yet" or "held back by a system fault", and one main button for the next action
  (`console/src/unit/checklist.ts`, by the dashboard's own rules, so they never disagree). Lessons
  are made here, free.
- **You are here** (added 2026-12-29): the same steps head every screen of the unit, with the step
  of that screen marked `aria-current="step"`.
- **System check** (added 2026-12-29): the dashboard shows the maintainer what `soro doctor` finds,
  faults first, each with its fix, and whether the last changes are saved.
- **Unit rows** say the unit's current step in words, with the next one below it ("13 words and
  phrases approved", "Next: draft sentences"; `console.where.*`, `console.whereNext.*`), worked
  out from `soro status` only (`console/src/dashboard/steps.ts`).
- **Next up** and every next-step button point at the real next step. A draft step links to the
  draft page with `?step=` naming it ("Draft Unit 1's sentences" opens it with sentences
  selected).
- **The draft page** lists the unit's steps in order: 1 Draft words and phrases, 2 Draft
  sentences, 3 Voice approved text, 4 Redo requested takes (audio steps only for a language with
  a voice; accepted answers are drafted with each word and sentence, so they are no step). Each
  says its state in words: "Done · 13 approved", "Next step", "In review · 4 waiting" with a link
  to that review, "N sent back for changes · draft again to replace", "Waiting for: approve the
  sentences first" or "Nothing to do". Waiting and finished steps cannot be chosen. The next step
  (or the one `?step=` names, when it can start) is pre-selected and highlighted, and its estimate
  and Start appear directly under it. A finished or reviewed text step opens only behind "Draft
  again", which warns what it replaces ("These 13 items are already approved; drafting again
  creates replacements for review") and needs "Yes, draft again"; the bridge refuses such a run
  without that confirmation (`APPROVED_DRAFT`, `UNREVIEWED_DRAFT`). Drafting sentences and voicing
  first bring approved records into the course (`POST /content/pull`).
- **Adding sentences** (added 2026-12-28): while a unit has fewer sentences than its plan wants, the
  sentence step says "5 of about 24 sentences · add more" and can start, also while others are in
  review; its estimate says the new ones are added and nothing is replaced. "Replace all sentences
  instead" is a separate link, behind the "Draft again" dialog. Voicing what is approved stays
  possible.
- **Completion state**: when a step finishes (a review queue emptied, also when opened empty; a
  draft or voicing run done; a spot check recorded; a release published) the screen shows a
  completion card with what was finished in plain words ("All 13 words and phrases approved",
  "Words and phrases reviewed: 12 approved, 1 sent back for changes"), a primary button for the
  unit's next step (else the course's next unit with something to do), or, when the next step is
  the maintainer's, says so ("Next, the maintainer releases Unit 2."), and a link back to the
  dashboard. It takes focus and its words are said once through the live region. The words come
  from the unit's status read again at that moment.

## Keyboard map

Shown in a help overlay (`?`) and as hints on the buttons. `c` and `n` (added 2026-12-27 with the
redesign, whose buttons read "Correct" and "Make a new take") do the same as `e` and `r`. Shortcuts are inactive while a
text field has focus, except `Esc` and `Mod+Enter`.

| Key | Text review | Audio review | Elsewhere |
|---|---|---|---|
| `j` / `↓` | Next entry | Next clip | Next row |
| `k` / `↑` | Previous entry | Previous clip | Previous row |
| `Space` | – | Play / pause current | – |
| `→` / `←` | – | Next / previous clip | – |
| `1`…`9` | – | Play take *n* | – |
| `a` | Approve | Approve current take | – |
| `e`, `c` | Edit (correct) | – | – |
| `r` | Reject (asks for reason) | Request new take (asks for reason) | – |
| `n` | – | Request new take (asks for reason) | – |
| `u` | Undo the last decision, before it is recorded | Same | – |
| `p` | – | Play all / stop | – |
| `Mod+Enter` | Save and confirm in a dialog | Confirm in a dialog | Confirm |
| `Esc` | Close dialog, cancel edit | Stop playback, close dialog | Close |
| `g d` | Go to dashboard | | |
| `?` | Keyboard help | | |

After a decision is recorded, focus moves to the next undecided entry.

## Undo (added 2026-12-27)

A review decision (approve, request changes, approve a take, request a new take) is held for 4
seconds before it is sent to the bridge, with an Undo bar ("Approving li.wA… Undo", `u`). The next
entry is shown at once. Undo in that time sends nothing, so approval records never show a decision
reversed; the entry comes back as it was. A new decision, leaving the screen or the time running out
sends the held one; closing the tab while one is held asks first. Once sent, a decision is shown
only after the bridge returns `ok: true`; one that is refused brings its entry back with the reason.
A decision already recorded is changed only the usual way (a correction, or changes requested).

## Interaction (added 2026-12-27)

- **Scrolling**: the page scrolls with the wheel, keyboard and scrollbar at every window size;
  nothing has a fixed height or hides overflow that stops it. Beside an entry in a wide window, the
  review queue stays in view and scrolls on its own; stacked under it, it scrolls with the page.
  Dialogs are fixed to the window and scroll inside when taller than it.
- **States** on every control, from the design tokens: hover (a subtle colour change, pointer
  cursor), pressed (the tactile edge compresses), disabled (dimmed, `not-allowed`, not pressable),
  selected (`primary-subtle` or the raised segment), and a 2px `focus` ring for keyboard users.
  A whole unit row opens its next step, with hover feedback; its own action link and menu keep
  theirs, and keyboard users reach the same step through the link. Icon-only buttons have tooltips
  on hover and focus.
- **Theme**: Light, Dark or System (the default, following the operating system), in the sidebar,
  kept in this browser's localStorage; without storage the console follows the system.
- **Feedback**: a running action says so on its button ("Recording…", "Estimating…",
  "Publishing…") and cannot be pressed again; results stay at the bottom end of the window until
  dismissed or replaced, and are said once to screen readers.
- **Motion**: short transitions on hover and progress (`motion.press`), dialogs that fade and rise
  in (`motion.sheet`); none under Reduce Motion.
- **Keyboard**: a "Skip to content" link is the first stop; Tab order follows the page (sidebar,
  then content); shortcuts never fire while typing in a field (except `Esc` and `Mod+Enter`); `Esc`
  closes every dialog.
- **Safety**: every paid run needs its own estimate and its own Start, which names the amount,
  every time (on the draft page, directly under the step); every publish asks for confirmation in
  a dialog, every time. Drafting a step again opens a dialog that names the step and what is
  replaced, with keeping it as the main button; replacing approved work also needs a tick, and the
  estimate and its Start say so again (changed 2026-12-28).

## Required states on every data screen

- **Loading**, **empty** (a review queue with nothing waiting shows the completion state above),
  **error** (plain words and
  what to do; FR-038), **signed out** (session expired: says whether the last action was recorded,
  then returns to the same place after sign-in).
- When sign-in is refused, the form says the real reason (too many emails and how long to wait, no
  account, wrong or expired code, backend not reachable); an unknown reason is named by its code.
- An action shows as done only after the bridge returns `ok: true`. Partial results (FR-017) list
  decided and undecided parts.
- A clip that fails to load shows "Can't play this clip" and disables Approve for it.

## Accessibility (FR-035)

- WCAG 2.2 AA. Every control reachable and operable by keyboard with a visible focus ring from
  the design tokens. Pointer targets at least 24 × 24 CSS px (WCAG 2.5.8).
- Each review entry is a labelled region; decisions are announced through a polite live region.
- Playback state is shown as text and icon, never by sound alone; "play all" shows which clip is
  playing.
- Target-language text carries its `lang` attribute and the profile's writing direction.
- Waveforms have a text equivalent: clip length, pause span and cut position in seconds.

## Design system (FR-036)

Uses the generated theme and existing components from `@soro/frontend`. New components the
console needs are added to `docs/design/` (README, tokens if needed, `bundle.css` reference)
**before** code uses them: data table, split pane, keyboard hint (`kbd`), waveform, status chip
for review states, dialog with reason field, toast/live-region message.
