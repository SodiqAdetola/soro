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
| `/c/:course/u/:unit/text` | Text review (pass 1) | R |
| `/c/:course/u/:unit/audio` | Audio review (pass 2) | R |
| `/c/:course/u/:unit/spot-check` | Spot check | R |
| `/reports` | Problem reports | R (+O for accept, correct, withdraw) |
| `/c/:course/preview[/:lesson]` | Course preview | R |
| `/owner/c/:course/u/:unit/draft` | Draft and synthesize, with estimate and confirm | O |
| `/owner/design` | Spine, plan sections, names list | O |
| `/owner/c/:course/release` | Build, release plan, publish | O |
| `/owner/c/:course/outliers` | Error-rate outliers | O |

`/owner/*` routes and their modules are absent from a hosted build (research D3). Where they are
present, the maintainer reaches them from links (added 2026-12-27): Design approvals in the main
navigation, Release beside each course on the dashboard, and Draft on each unit row, including a
plan unit not generated yet. Reviewers, and a hosted build, get none of these links.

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
| `p` | – | Play all / stop | – |
| `Mod+Enter` | Save and confirm in a dialog | Confirm in a dialog | Confirm |
| `Esc` | Close dialog, cancel edit | Stop playback, close dialog | Close |
| `g d` | Go to dashboard | | |
| `?` | Keyboard help | | |

After a decision is recorded, focus moves to the next undecided entry.

## Required states on every data screen

- **Loading**, **empty** ("Nothing waiting for review in this unit"), **error** (plain words and
  what to do; FR-038), **signed out** (session expired: says whether the last action was recorded,
  then returns to the same place after sign-in).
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
